-- 1.6b fix: a repeated try with the SAME request id must use up a new place in the limits when the earlier try may
-- already have been paid for (the AI was called but it ended in a time out, an unclear error, or the answer was lost).
-- Before this, a retry reset the row and so was counted once, however many paid calls there were.
--
-- Changes (nothing is removed, no data is changed):
--  * a new column ai_usage.extra_attempts (default 0): how many earlier paid-or-possibly-paid tries this row has had
--  * ai_reserve and ai_spent are replaced (same names and rights) to count extra_attempts too
-- A try "may have been paid for" when its row is 'done', or 'failed' with tokens recorded (the function writes 0 tokens
-- for a time out, so it is counted), or still 'reserved' after 150 s (the answer was lost).

alter table public.ai_usage add column extra_attempts integer not null default 0 check (extra_attempts >= 0);

create or replace function public.ai_reserve(p_user uuid, p_request_id uuid, p_day_limit integer, p_month_limit integer, p_model text)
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
begin
  if p_user is null or p_request_id is null then
    raise exception 'user_and_request_required' using errcode = 'PT400';
  end if;
  if p_day_limit is null or p_day_limit < 0 or p_month_limit is null or p_month_limit < 0 then
    raise exception 'limits_required' using errcode = 'PT400';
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

  -- places already used (every row, also this one: its earlier tries count), one place per paid-or-possibly-paid try
  select coalesce(sum(extra_attempts + case when status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null) then 1 else 0 end), 0)
    into v_used_day from public.ai_usage where user_id = p_user and local_date = v_day;
  select coalesce(sum(extra_attempts + case when status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null) then 1 else 0 end), 0)
    into v_used_month from public.ai_usage where user_id = p_user and month_start = v_month;
  if v_used_day >= p_day_limit then
    return jsonb_build_object('state', 'day_limit', 'used_day', v_used_day, 'used_month', v_used_month);
  end if;
  if v_used_month >= p_month_limit then
    return jsonb_build_object('state', 'month_limit', 'used_day', v_used_day, 'used_month', v_used_month);
  end if;

  if v_exists then
    update public.ai_usage
      set status = 'reserved', local_date = v_day, month_start = v_month, model = p_model, error_kind = null,
          extra_attempts = extra_attempts + case when v_prev_counted then 1 else 0 end,
          input_tokens = null, output_tokens = null, cost_usd = null, response = null, response_expires_at = null,
          created_at = now(), finished_at = null
      where id = v_old.id;
    -- the new try always takes exactly one more place (an earlier counted try moved into extra_attempts)
    v_used_day := v_used_day + 1;
    v_used_month := v_used_month + 1;
  else
    insert into public.ai_usage (user_id, request_id, local_date, month_start, model)
      values (p_user, p_request_id, v_day, v_month, p_model);
    v_used_day := v_used_day + 1;
    v_used_month := v_used_month + 1;
  end if;
  return jsonb_build_object('state', 'go', 'used_day', v_used_day, 'used_month', v_used_month);
end $$;

create or replace function public.ai_spent(p_user uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'today', (select coalesce(sum(extra_attempts + case when status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null) then 1 else 0 end), 0)
              from public.ai_usage where user_id = p_user and local_date = (now() at time zone 'Europe/Vilnius')::date),
    'month', (select coalesce(sum(extra_attempts + case when status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null) then 1 else 0 end), 0)
              from public.ai_usage where user_id = p_user and month_start = date_trunc('month', now() at time zone 'Europe/Vilnius')::date),
    'month_cost_usd', (select coalesce(sum(cost_usd), 0) from public.ai_usage where user_id = p_user and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null))
              and month_start = date_trunc('month', now() at time zone 'Europe/Vilnius')::date));
$$;
