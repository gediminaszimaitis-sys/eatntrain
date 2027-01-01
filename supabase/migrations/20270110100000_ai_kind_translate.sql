-- 1.3c PR 2b (functions only): name translations (kind 'translate') get their own place in the AI bookkeeping.
--
-- 1. ai_set_kind(person, request, kind): the same function as before (same arguments, same SECURITY INVOKER, same empty search_path,
--    same errors: bad_kind PT400, no_reserved_request PT404, same rights: only the server role may run it). The only change: the
--    allowed kinds are photo, label, text, text_search and now also translate (one name translation of an Open Food Facts product).
--    The table check (ai_usage_kind_check) already allows 'translate' (migration 20270110090000_off_name_lt_auto.sql).
-- 2. ai_kind_count_today(person, kind): how many uses of that one kind the person has had today (Europe/Vilnius). It counts exactly like
--    ai_search_count_today (which is fixed to 'text_search' and is NOT changed): a row counts when it is reserved or done, or failed after
--    the AI was already called (input_tokens is filled); a failure before the AI call gives the place back and is not counted.
--    Only the given kind, only the given person, only today. The server uses it for the daily cap of 20 translations per person.
--    Same rights as ai_search_count_today: only the server role.
-- 3. ai_reserve gets a sixth, OPTIONAL argument p_kind (default null). Translations must not use up the places of photos and texts
--    (20 translations must not mean "no photo today"), so the day and month COUNT limits are now counted per group:
--      * a translation (p_kind = 'translate') is counted only against other translations, with the limits the caller passes;
--      * everything else (no kind, or any other kind) is counted only against the rows that are not translations.
--    The new row is stored with its kind at once (no kind given = 'photo', as the column default always was).
--    THE MONEY IS NOT SPLIT: ai_spent still sums cost_usd of ALL kinds, so translations always count in the shared monthly 10 USD total.
--    An old call without p_kind (photo-log) works exactly as before; the only difference appears when translation rows exist, and then
--    it no longer counts them (which is the wish). The old five-argument ai_reserve is dropped in this same migration and replaced by
--    the six-argument one (same rights: only the server role), so only ONE ai_reserve exists and no call can be ambiguous. Calls with five
--    arguments (positional or named, as photo-log and the tests do) still find it because the sixth argument has a default.
-- 4. ai_spent: the number of places today / this month (used by nothing in the app yet) no longer counts translations, for the same
--    reason; month_cost_usd is unchanged (all kinds).
--
-- Nothing is deleted, no row is changed, no table changes. Functions only: two replaced, one dropped and recreated with one more optional
-- argument, one new.

create or replace function public.ai_set_kind(p_user uuid, p_request_id uuid, p_kind text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_kind not in ('photo', 'label', 'text', 'text_search', 'translate') then
    raise exception 'bad_kind' using errcode = 'PT400';
  end if;
  update public.ai_usage set kind = p_kind where user_id = p_user and request_id = p_request_id and status = 'reserved';
  if not found then
    raise exception 'no_reserved_request' using errcode = 'PT404';
  end if;
end $$;
revoke execute on function public.ai_set_kind(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ai_set_kind(uuid, uuid, text) to service_role;

create function public.ai_kind_count_today(p_user uuid, p_kind text)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer from public.ai_usage
    where user_id = p_user and kind = p_kind
      and local_date = (now() at time zone 'Europe/Vilnius')::date
      and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null))
$$;
revoke execute on function public.ai_kind_count_today(uuid, text) from public, anon, authenticated;
grant execute on function public.ai_kind_count_today(uuid, text) to service_role;
comment on function public.ai_kind_count_today(uuid, text) is 'Uses of one AI kind today (Europe/Vilnius) for one person: reserved, done, or failed after the AI was called. Same rule as ai_search_count_today. Server role only.';

-- ---------------------------------------------------------------------------------------------
-- ai_reserve with an optional kind. The body is the one from 20261221110000_ai_usage_count_retries.sql; the differences are marked (NEW).
-- ---------------------------------------------------------------------------------------------
drop function if exists public.ai_reserve(uuid, uuid, integer, integer, text);

create function public.ai_reserve(p_user uuid, p_request_id uuid, p_day_limit integer, p_month_limit integer, p_model text, p_kind text default null)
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
  v_prev_counted boolean := false;
  v_used_day integer;
  v_used_month integer;
  v_kind text;        -- (NEW) the kind this try belongs to
  v_translate boolean; -- (NEW) true: count only translations; false: count everything except translations
begin
  if p_user is null or p_request_id is null then
    raise exception 'user_and_request_required' using errcode = 'PT400';
  end if;
  if p_day_limit is null or p_day_limit < 0 or p_month_limit is null or p_month_limit < 0 then
    raise exception 'limits_required' using errcode = 'PT400';
  end if;
  if p_kind is not null and p_kind not in ('photo', 'label', 'text', 'text_search', 'translate') then
    raise exception 'bad_kind' using errcode = 'PT400';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('ai_usage:' || p_user::text, 0));

  update public.ai_usage set response = null, response_expires_at = null
    where user_id = p_user and response is not null and response_expires_at < now();

  select * into v_old from public.ai_usage where user_id = p_user and request_id = p_request_id;
  v_exists := found;
  if v_exists then
    if v_old.status = 'done' then
      if v_old.response is not null and v_old.response_expires_at >= now() then
        return jsonb_build_object('state', 'done', 'response', v_old.response);
      end if;
      return jsonb_build_object('state', 'expired');
    end if;
    if v_old.status = 'reserved' and v_old.created_at > now() - interval '150 seconds' then
      return jsonb_build_object('state', 'running');
    end if;
    -- this row is tried again: was the earlier try possibly paid for?
    v_prev_counted := v_old.status = 'reserved' or (v_old.status = 'failed' and v_old.input_tokens is not null);
  end if;

  -- (NEW) a repeated try keeps its row's kind unless the caller names one
  v_kind := coalesce(p_kind, case when v_exists then v_old.kind end, 'photo');
  v_translate := v_kind = 'translate';

  -- places already used in THIS group (every row of the group, also this one: its earlier tries count), one place per paid-or-possibly-paid try.
  -- (NEW) the group: translations count only with translations, all other kinds only with each other. This row counts in the group of its new kind.
  select coalesce(sum(extra_attempts + case when status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null) then 1 else 0 end), 0)
    into v_used_day from public.ai_usage
    where user_id = p_user and local_date = v_day and ((case when v_exists and id = v_old.id then v_kind else kind end) = 'translate') = v_translate;
  select coalesce(sum(extra_attempts + case when status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null) then 1 else 0 end), 0)
    into v_used_month from public.ai_usage
    where user_id = p_user and month_start = v_month and ((case when v_exists and id = v_old.id then v_kind else kind end) = 'translate') = v_translate;
  if v_used_day >= p_day_limit then
    return jsonb_build_object('state', 'day_limit', 'used_day', v_used_day, 'used_month', v_used_month);
  end if;
  if v_used_month >= p_month_limit then
    return jsonb_build_object('state', 'month_limit', 'used_day', v_used_day, 'used_month', v_used_month);
  end if;

  if v_exists then
    update public.ai_usage
      set status = 'reserved', kind = v_kind, local_date = v_day, month_start = v_month, model = p_model, error_kind = null,
          extra_attempts = extra_attempts + case when v_prev_counted then 1 else 0 end,
          input_tokens = null, output_tokens = null, cost_usd = null, response = null, response_expires_at = null,
          created_at = now(), finished_at = null
      where id = v_old.id;
    -- the new try always takes exactly one more place (an earlier counted try moved into extra_attempts)
    v_used_day := v_used_day + 1;
    v_used_month := v_used_month + 1;
  else
    insert into public.ai_usage (user_id, request_id, kind, local_date, month_start, model)
      values (p_user, p_request_id, v_kind, v_day, v_month, p_model);
    v_used_day := v_used_day + 1;
    v_used_month := v_used_month + 1;
  end if;
  return jsonb_build_object('state', 'go', 'used_day', v_used_day, 'used_month', v_used_month);
end $$;
revoke execute on function public.ai_reserve(uuid, uuid, integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.ai_reserve(uuid, uuid, integer, integer, text, text) to service_role;
comment on function public.ai_reserve(uuid, uuid, integer, integer, text, text) is 'Reserves one AI place. Day/month counts are per group: translations with translations, everything else without translations. p_kind is optional (null = photo). Server role only.';

-- ai_spent: places today / this month without translations; the money (month_cost_usd) is over ALL kinds.
create or replace function public.ai_spent(p_user uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'today', (select coalesce(sum(extra_attempts + case when status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null) then 1 else 0 end), 0)
              from public.ai_usage where user_id = p_user and kind <> 'translate' and local_date = (now() at time zone 'Europe/Vilnius')::date),
    'month', (select coalesce(sum(extra_attempts + case when status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null) then 1 else 0 end), 0)
              from public.ai_usage where user_id = p_user and kind <> 'translate' and month_start = date_trunc('month', now() at time zone 'Europe/Vilnius')::date),
    'month_cost_usd', (select coalesce(sum(cost_usd), 0) from public.ai_usage where user_id = p_user and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null))
              and month_start = date_trunc('month', now() at time zone 'Europe/Vilnius')::date));
$$;
