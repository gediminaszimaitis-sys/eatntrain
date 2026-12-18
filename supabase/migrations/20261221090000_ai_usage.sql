-- 1.6a: bookkeeping for AI calls (photo recognition): who asked, how much it cost, and the saved answer.
-- A NEW table and new functions only: nothing existing is changed or removed.
--
-- Rules:
--  * A signed-in person can only READ their own rows. They cannot create, change or delete them (no grant, no policy).
--  * Only the server (the Edge Function, with the service_role key) writes, and only through the four functions below.
--    The functions are not callable by the app (revoked from anon / authenticated / public).
--  * The place in the daily and monthly limits is reserved INSIDE ONE TRANSACTION before the AI is called, behind a
--    per-person lock, so many requests at the same moment cannot get past the limit.
--  * The same request_id never makes a second AI call: while the first is running the answer is "running", after it the
--    saved structured answer is returned. Only the structured answer is kept (and only 24 hours); never the photo or the note.
--  * Days and months are counted in Europe/Vilnius time.

create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  kind text not null default 'photo' check (kind in ('photo')),
  status text not null default 'reserved' check (status in ('reserved', 'done', 'failed')),
  local_date date not null,
  month_start date not null,
  model text check (model is null or char_length(btrim(model)) between 1 and 100),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  cost_usd numeric(10, 6) check (cost_usd is null or cost_usd >= 0),
  error_kind text check (error_kind is null or char_length(btrim(error_kind)) between 1 and 60),
  response jsonb,
  response_expires_at timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (user_id, request_id)
);
create index ai_usage_user_day on public.ai_usage (user_id, local_date);
create index ai_usage_user_month on public.ai_usage (user_id, month_start);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;
create policy ai_usage_select_own on public.ai_usage for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------------------------
-- ai_reserve: one call, one transaction. Returns { state, response?, used_day, used_month }.
--   go           the place is reserved: the caller may now call the AI (and must finish or fail it afterwards)
--   done         this request_id already has an answer: return it, do NOT call the AI
--   running      this request_id is being processed right now: do NOT call the AI
--   day_limit / month_limit   no place left (nothing reserved)
-- A "failed" request_id, or a "reserved" one older than 150 s (the function has surely ended), may be tried again.
-- ---------------------------------------------------------------------------------------------
create function public.ai_reserve(p_user uuid, p_request_id uuid, p_day_limit integer, p_month_limit integer, p_model text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'Europe/Vilnius')::date;
  v_month date := date_trunc('month', now() at time zone 'Europe/Vilnius')::date;
  v_old public.ai_usage%rowtype;
  v_exists boolean;
  v_used_day integer;
  v_used_month integer;
begin
  if p_user is null or p_request_id is null then
    raise exception 'user_and_request_required' using errcode = 'PT400';
  end if;
  if p_day_limit is null or p_day_limit < 0 or p_month_limit is null or p_month_limit < 0 then
    raise exception 'limits_required' using errcode = 'PT400';
  end if;

  -- one person at a time: the count and the insert below cannot interleave with another request of the same person
  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_user::text, 0));

  -- saved answers are kept for a short time only
  update public.ai_usage set response = null, response_expires_at = null
    where user_id = p_user and response is not null and response_expires_at < now();

  select * into v_old from public.ai_usage where user_id = p_user and request_id = p_request_id;
  v_exists := found;
  if v_exists then
    if v_old.status = 'done' then
      if v_old.response is not null and v_old.response_expires_at >= now() then
        return jsonb_build_object('state', 'done', 'response', v_old.response);
      end if;
      -- the answer has expired: it is not made again under the same id (a new photo needs a new request id)
      return jsonb_build_object('state', 'expired');
    end if;
    if v_old.status = 'reserved' and v_old.created_at > now() - interval '150 seconds' then
      return jsonb_build_object('state', 'running');
    end if;
  end if;

  select count(*) into v_used_day from public.ai_usage
    where user_id = p_user and local_date = v_day and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null)) and request_id <> p_request_id;
  select count(*) into v_used_month from public.ai_usage
    where user_id = p_user and month_start = v_month and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null)) and request_id <> p_request_id;
  if v_used_day >= p_day_limit then
    return jsonb_build_object('state', 'day_limit', 'used_day', v_used_day, 'used_month', v_used_month);
  end if;
  if v_used_month >= p_month_limit then
    return jsonb_build_object('state', 'month_limit', 'used_day', v_used_day, 'used_month', v_used_month);
  end if;

  if v_exists then
    update public.ai_usage
      set status = 'reserved', local_date = v_day, month_start = v_month, model = p_model, error_kind = null,
          input_tokens = null, output_tokens = null, cost_usd = null, response = null, response_expires_at = null,
          created_at = now(), finished_at = null
      where id = v_old.id;
  else
    insert into public.ai_usage (user_id, request_id, local_date, month_start, model)
      values (p_user, p_request_id, v_day, v_month, p_model);
  end if;
  return jsonb_build_object('state', 'go', 'used_day', v_used_day + 1, 'used_month', v_used_month + 1);
end $$;

-- ai_finish: the AI answered. Saves the structured answer (never the photo or the note) and the tokens and cost.
create function public.ai_finish(p_user uuid, p_request_id uuid, p_input_tokens integer, p_output_tokens integer, p_cost_usd numeric,
  p_response jsonb, p_keep_hours integer)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.ai_usage
    set status = 'done', input_tokens = p_input_tokens, output_tokens = p_output_tokens, cost_usd = p_cost_usd,
        response = p_response, response_expires_at = now() + make_interval(hours => greatest(coalesce(p_keep_hours, 24), 1)),
        finished_at = now(), error_kind = null
    where user_id = p_user and request_id = p_request_id and status = 'reserved';
  if not found then
    raise exception 'no_reserved_request' using errcode = 'PT404';
  end if;
end $$;

-- ai_fail: the call did not work (no key, no credit, time out, unreadable answer ...). The place is given back
-- (a failed row is not counted unless the AI had already been called and used tokens), the same request_id may be tried again.
create function public.ai_fail(p_user uuid, p_request_id uuid, p_error_kind text, p_input_tokens integer, p_output_tokens integer, p_cost_usd numeric)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.ai_usage
    set status = 'failed', error_kind = left(coalesce(nullif(btrim(p_error_kind), ''), 'failed'), 60),
        input_tokens = p_input_tokens, output_tokens = p_output_tokens, cost_usd = p_cost_usd, finished_at = now()
    where user_id = p_user and request_id = p_request_id and status = 'reserved';
end $$;

-- ai_spent: how much has been used (for the screens and the server's own checks).
create function public.ai_spent(p_user uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'today', (select count(*) from public.ai_usage where user_id = p_user and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null))
              and local_date = (now() at time zone 'Europe/Vilnius')::date),
    'month', (select count(*) from public.ai_usage where user_id = p_user and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null))
              and month_start = date_trunc('month', now() at time zone 'Europe/Vilnius')::date),
    'month_cost_usd', (select coalesce(sum(cost_usd), 0) from public.ai_usage where user_id = p_user and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null))
              and month_start = date_trunc('month', now() at time zone 'Europe/Vilnius')::date));
$$;

revoke execute on function public.ai_reserve(uuid, uuid, integer, integer, text) from public, anon, authenticated;
revoke execute on function public.ai_finish(uuid, uuid, integer, integer, numeric, jsonb, integer) from public, anon, authenticated;
revoke execute on function public.ai_fail(uuid, uuid, text, integer, integer, numeric) from public, anon, authenticated;
revoke execute on function public.ai_spent(uuid) from public, anon, authenticated;
grant execute on function public.ai_reserve(uuid, uuid, integer, integer, text) to service_role;
grant execute on function public.ai_finish(uuid, uuid, integer, integer, numeric, jsonb, integer) to service_role;
grant execute on function public.ai_fail(uuid, uuid, text, integer, integer, numeric) to service_role;
grant execute on function public.ai_spent(uuid) to service_role;
