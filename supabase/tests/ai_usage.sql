-- Tests of migration 20261221090000_ai_usage.sql: ai_usage table, its rights, and the reserve / finish / fail functions.
-- Same runners as log_meal.sql. One transaction, rolled back at the end. All people and numbers are made up.
\set ON_ERROR_STOP on
begin;

create schema test_helpers;
grant usage on schema test_helpers to anon, authenticated, service_role;
create function test_helpers.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'TEST FAILED: %', msg; end if;
end $$;
create function test_helpers.expect_error(stmt text, states text[]) returns void language plpgsql as $$
declare got text;
begin
  begin
    execute stmt;
  exception when others then
    get stacked diagnostics got = returned_sqlstate;
    if got = any (states) then return; end if;
    raise exception 'TEST FAILED: expected one of % but got % (%): %', states, got, sqlerrm, stmt;
  end;
  raise exception 'TEST FAILED: expected an error % but the statement worked: %', states, stmt;
end $$;
grant execute on function test_helpers.ok(boolean, text), test_helpers.expect_error(text, text[]) to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('aa000000-0000-4000-8000-0000000000a1', 'ai1@example.invalid'),
  ('aa000000-0000-4000-8000-0000000000a2', 'ai2@example.invalid'),
  ('aa000000-0000-4000-8000-0000000000a3', 'ai3@example.invalid');

-- 1. The server reserves, finishes and fails requests.
set local role service_role;
do $$
declare r jsonb;
begin
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001', 3, 5, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'go', 'first request gets a place');
  -- the same request id while the first is still running: no second AI call
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001', 3, 5, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'running', 'same request id while running -> running, got ' || r::text);
  perform public.ai_finish('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001', 1200, 300, 0.012, '{"items":[{"n":1}]}', 24);
  -- ... and after it: the saved answer, not a new call
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001', 3, 5, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'done' and r -> 'response' = '{"items":[{"n":1}]}'::jsonb, 'same request id after the answer -> the saved answer, got ' || r::text);
  perform test_helpers.ok((select count(*) from public.ai_usage where request_id = 'e0000000-0000-4000-8000-000000000001') = 1, 'one row for one request id');
  perform test_helpers.ok((select input_tokens = 1200 and output_tokens = 300 and cost_usd = 0.012 from public.ai_usage where request_id = 'e0000000-0000-4000-8000-000000000001'), 'tokens and cost are recorded');

  -- a failed request (the AI was never reached) gives the place back and may be tried again with the same id
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000002', 3, 5, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'go', 'second request');
  perform public.ai_fail('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000002', 'no_key', null, null, null);
  perform test_helpers.ok((public.ai_spent('aa000000-0000-4000-8000-0000000000a1') ->> 'today')::int = 1, 'a failed call that never reached the AI is not counted');
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000002', 3, 5, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'go', 'a failed request id may be tried again');
  perform test_helpers.ok((select count(*) from public.ai_usage where request_id = 'e0000000-0000-4000-8000-000000000002') = 1, 'still one row for that id');
  perform public.ai_finish('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000002', 1, 1, 0.001, '{}', 24);

  -- the daily limit (3): a third distinct request still fits, the fourth does not, and nothing is reserved for it
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000003', 3, 5, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'go', 'third request fits');
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000004', 3, 5, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'day_limit', 'fourth request is over the daily limit, got ' || r::text);
  perform test_helpers.ok(not exists (select 1 from public.ai_usage where request_id = 'e0000000-0000-4000-8000-000000000004'), 'nothing reserved over the limit');
  -- a failed one that DID use tokens (the AI answered but the answer was unreadable) still counts
  perform public.ai_fail('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000003', 'bad_answer', 900, 20, 0.003);
  perform test_helpers.ok((public.ai_spent('aa000000-0000-4000-8000-0000000000a1') ->> 'today')::int = 3, 'the failed call that used tokens still counts: 3 used');
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000004', 3, 5, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'day_limit', 'still over the limit after a failure that used tokens');
  -- the monthly limit
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a2', 'e0000000-0000-4000-8000-0000000000b1', 10, 1, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'go', 'other person: first');
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a2', 'e0000000-0000-4000-8000-0000000000b2', 10, 1, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'month_limit', 'monthly limit, got ' || r::text);
  -- limits are per person: the first person's usage does not count for the second
  perform test_helpers.ok((public.ai_spent('aa000000-0000-4000-8000-0000000000a2') ->> 'today')::int = 1, 'second person has own count');
  -- a reservation that is too old (the function died) may be tried again
  update public.ai_usage set created_at = now() - interval '10 minutes' where request_id = 'e0000000-0000-4000-8000-0000000000b1';
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a2', 'e0000000-0000-4000-8000-0000000000b1', 10, 1, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'month_limit', 'a stale reservation may have been paid for: the retry needs a new place, got ' || r::text);
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a2', 'e0000000-0000-4000-8000-0000000000b1', 10, 10, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'go', 'a stale reservation may be taken again, got ' || r::text);
  perform test_helpers.ok((public.ai_spent('aa000000-0000-4000-8000-0000000000a2') ->> 'today')::int = 2, 'the lost try and the new try are both counted');
  -- saved answers expire; the photo and the note are never stored (the table has no column for them)
  perform public.ai_finish('aa000000-0000-4000-8000-0000000000a2', 'e0000000-0000-4000-8000-0000000000b1', 1, 1, 0.001, '{"x":1}', 1);
  update public.ai_usage set response_expires_at = now() - interval '1 minute' where request_id = 'e0000000-0000-4000-8000-0000000000b1';
  r := public.ai_reserve('aa000000-0000-4000-8000-0000000000a2', 'e0000000-0000-4000-8000-0000000000b1', 10, 10, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'expired', 'an expired answer is not returned, got ' || r::text);
  perform test_helpers.ok((select response is null from public.ai_usage where request_id = 'e0000000-0000-4000-8000-0000000000b1'), 'the expired answer is erased');
  perform test_helpers.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ai_usage'
    and column_name ~* '(photo|image|note|text|prompt)'), 'no column for the photo, note or prompt');
  -- finishing a request that is not reserved is an error
  perform test_helpers.expect_error($q$select public.ai_finish('aa000000-0000-4000-8000-0000000000a2', 'e0000000-0000-4000-8000-0000000000ff', 1, 1, 0, '{}', 24)$q$, array['PT404']);
end $$;

-- 1b. A time out (the AI may have been paid for, tokens recorded as 0): every try with the same id uses up a place
do $$
declare r jsonb; u uuid := 'aa000000-0000-4000-8000-0000000000a3'; x uuid := 'e0000000-0000-4000-8000-0000000000c1';
begin
  r := public.ai_reserve(u, x, 2, 100, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'go', 'time out test: first try');
  perform public.ai_fail(u, x, 'timeout', 0, 0, null);
  perform test_helpers.ok((public.ai_spent(u) ->> 'today')::int = 1, 'a time out counts as one try');
  r := public.ai_reserve(u, x, 2, 100, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'go' and (r ->> 'used_day')::int = 2, 'second try with the same id takes a second place, got ' || r::text);
  perform public.ai_fail(u, x, 'timeout', 0, 0, null);
  perform test_helpers.ok((public.ai_spent(u) ->> 'today')::int = 2, 'two time outs with one id count as two');
  r := public.ai_reserve(u, x, 2, 100, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'day_limit', 'a third try with the same id is over the limit, got ' || r::text);
  r := public.ai_reserve(u, 'e0000000-0000-4000-8000-0000000000c2', 2, 100, 'model-x');
  perform test_helpers.ok(r ->> 'state' = 'day_limit', 'a new id is over the limit too');
  perform test_helpers.ok((select count(*) from public.ai_usage where user_id = u) = 1 and (select extra_attempts from public.ai_usage where user_id = u) = 1, 'one row, one earlier try recorded');
end $$;
reset role;

-- 2. A signed-in person reads only their own rows and cannot write, call the functions, or see the other person's rows.
select set_config('request.jwt.claims', '{"sub":"aa000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.ai_usage) >= 3, 'person 1 sees own rows');
  perform test_helpers.ok(not exists (select 1 from public.ai_usage where user_id <> auth.uid()), 'person 1 sees nobody else''s rows');
  perform test_helpers.expect_error($q$insert into public.ai_usage (user_id, request_id, local_date, month_start) values (auth.uid(), gen_random_uuid(), current_date, current_date)$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.ai_usage set cost_usd = 0$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.ai_usage$q$, array['42501']);
  perform test_helpers.expect_error($q$select public.ai_reserve(auth.uid(), gen_random_uuid(), 1000, 1000, 'x')$q$, array['42501']);
  perform test_helpers.expect_error($q$select public.ai_finish(auth.uid(), gen_random_uuid(), 1, 1, 0, '{}', 1)$q$, array['42501']);
  perform test_helpers.expect_error($q$select public.ai_fail(auth.uid(), gen_random_uuid(), 'x', 1, 1, 0)$q$, array['42501']);
  perform test_helpers.expect_error($q$select public.ai_spent(auth.uid())$q$, array['42501']);
end $$;
reset role;
select set_config('request.jwt.claims', '{"sub":"aa000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.ai_usage where user_id = 'aa000000-0000-4000-8000-0000000000a1') = 0, 'person 2 sees nothing of person 1');
  perform test_helpers.ok((select count(*) from public.ai_usage) >= 1, 'person 2 sees own rows');
end $$;
reset role;

-- 3. A visitor who is not signed in gets nothing.
set local role anon;
do $$
begin
  perform test_helpers.expect_error($q$select count(*) from public.ai_usage$q$, array['42501']);
  perform test_helpers.expect_error($q$select public.ai_reserve(gen_random_uuid(), gen_random_uuid(), 1, 1, 'x')$q$, array['42501']);
end $$;
reset role;

rollback;
