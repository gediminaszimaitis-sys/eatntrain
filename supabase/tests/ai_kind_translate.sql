-- 1.3c PR 2b: ai_set_kind accepts 'translate'; ai_kind_count_today; ai_reserve with an optional kind (translations outside the photo/text
-- count limits, money shared) (migration 20270110100000_ai_kind_translate.sql).
-- One transaction, rolled back. Made-up people.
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
  ('bb400000-0000-4000-8000-0000000000a1', 'kt1@example.invalid'),
  ('bb400000-0000-4000-8000-0000000000a2', 'kt2@example.invalid'),
  ('bb400000-0000-4000-8000-0000000000a3', 'kt3@example.invalid'),
  ('bb400000-0000-4000-8000-0000000000a4', 'kt4@example.invalid'),
  ('bb400000-0000-4000-8000-0000000000a5', 'kt5@example.invalid'),
  ('bb400000-0000-4000-8000-0000000000a6', 'kt6@example.invalid');

do $$
declare
  a constant uuid := 'bb400000-0000-4000-8000-0000000000a1';
  b constant uuid := 'bb400000-0000-4000-8000-0000000000a2';
  r1 constant uuid := 'bb410000-0000-4000-8000-000000000001';
  r2 constant uuid := 'bb410000-0000-4000-8000-000000000002';
  r3 constant uuid := 'bb410000-0000-4000-8000-000000000003';
  r4 constant uuid := 'bb410000-0000-4000-8000-000000000004';
  r5 constant uuid := 'bb410000-0000-4000-8000-000000000005';
  r6 constant uuid := 'bb410000-0000-4000-8000-000000000006';
  rb constant uuid := 'bb410000-0000-4000-8000-0000000000b1';
  k text;
begin
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 0, 'no translations yet: 0');
  perform public.ai_reserve(a, r1, 50, 500, 'modelis');
  -- every old kind still works, and translate is new
  foreach k in array array['photo', 'label', 'text', 'text_search', 'translate'] loop
    perform public.ai_set_kind(a, r1, k);
    perform test_helpers.ok((select kind from public.ai_usage where request_id = r1) = k, 'stored kind ' || k);
  end loop;
  -- unknown, empty, null and wrong-case kinds are refused with bad_kind
  perform test_helpers.expect_error(format($q$select public.ai_set_kind(%L, %L, 'kita')$q$, a, r1), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.ai_set_kind(%L, %L, '')$q$, a, r1), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.ai_set_kind(%L, %L, 'Translate')$q$, a, r1), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.ai_set_kind(%L, %L, 'translate ')$q$, a, r1), array['PT400']);
  perform test_helpers.ok((select kind from public.ai_usage where request_id = r1) = 'translate', 'a refused kind changes nothing');
  -- no reserved request: PT404 (also for translate)
  perform test_helpers.expect_error(format($q$select public.ai_set_kind(%L, %L, 'translate')$q$, a, gen_random_uuid()), array['PT404']);
  perform test_helpers.expect_error(format($q$select public.ai_set_kind(%L, %L, 'translate')$q$, b, r1), array['PT404']);

  -- counting: reserved counts
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 1, 'a reserved translation counts');
  perform test_helpers.ok(public.ai_kind_count_today(a, 'photo') = 0 and public.ai_kind_count_today(a, 'text_search') = 0, 'other kinds do not see it');
  -- a done row still counts; a finished row cannot be re-marked
  perform public.ai_finish(a, r1, 100, 50, 0.001, '{}', 24);
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 1, 'a done translation counts');
  perform test_helpers.expect_error(format($q$select public.ai_set_kind(%L, %L, 'photo')$q$, a, r1), array['PT404']);
  -- failed before the AI call (no tokens): not counted; failed after (tokens): counted
  perform public.ai_reserve(a, r2, 50, 500, 'modelis'); perform public.ai_set_kind(a, r2, 'translate');
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 2, 'second reserved counts');
  perform public.ai_fail(a, r2, 'no_credit', null, null, null);
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 1, 'a failure before the AI call gives the place back');
  perform public.ai_reserve(a, r3, 50, 500, 'modelis'); perform public.ai_set_kind(a, r3, 'translate');
  perform public.ai_fail(a, r3, 'timeout', 0, 0, null);
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 2, 'a failure after the AI call counts');
  -- other kinds of the same person do not count as translations, and the search count is untouched
  perform public.ai_reserve(a, r4, 50, 500, 'modelis'); perform public.ai_set_kind(a, r4, 'text_search');
  perform public.ai_reserve(a, r5, 50, 500, 'modelis');   -- stays photo
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 2, 'photo and search rows are not translations');
  perform test_helpers.ok(public.ai_kind_count_today(a, 'text_search') = public.ai_search_count_today(a) and public.ai_kind_count_today(a, 'text_search') = 1, 'the new function agrees with ai_search_count_today for searches');
  perform test_helpers.ok(public.ai_kind_count_today(a, 'photo') = 1, 'the photo row is counted as a photo');
  perform test_helpers.ok(public.ai_kind_count_today(a, 'nezinoma') = 0, 'an unknown kind counts 0 (no error)');
  -- yesterday does not count
  perform public.ai_reserve(a, r6, 50, 500, 'modelis'); perform public.ai_set_kind(a, r6, 'translate');
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 3, 'third today');
  update public.ai_usage set local_date = local_date - 1 where request_id = r6;
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 2, 'yesterday is not counted');
  -- another person has their own count
  perform public.ai_reserve(b, rb, 50, 500, 'modelis'); perform public.ai_set_kind(b, rb, 'translate');
  perform test_helpers.ok(public.ai_kind_count_today(a, 'translate') = 2 and public.ai_kind_count_today(b, 'translate') = 1, 'each person has their own count');
  -- the table still refuses unknown kinds
  perform test_helpers.expect_error(format($q$insert into public.ai_usage (user_id, request_id, kind, local_date, month_start, status) values (%L, gen_random_uuid(), 'kita', current_date, current_date, 'reserved')$q$, a), array['23514']);
end $$;

-- ai_reserve with a kind: translations are counted apart from photos and texts; the money is shared
do $$
declare
  c constant uuid := 'bb400000-0000-4000-8000-0000000000a3';
  d constant uuid := 'bb400000-0000-4000-8000-0000000000a4';
  e constant uuid := 'bb400000-0000-4000-8000-0000000000a5';
  f constant uuid := 'bb400000-0000-4000-8000-0000000000a6';
  r jsonb;
  i integer;
  x uuid;
begin
  -- only one ai_reserve exists, and it has the optional sixth argument (no ambiguous overload)
  perform test_helpers.ok((select count(*) from pg_proc where proname = 'ai_reserve' and pronamespace = 'public'::regnamespace) = 1, 'exactly one ai_reserve');
  perform test_helpers.ok((select pronargs from pg_proc where proname = 'ai_reserve' and pronamespace = 'public'::regnamespace) = 6
    and (select pronargdefaults from pg_proc where proname = 'ai_reserve' and pronamespace = 'public'::regnamespace) = 1, 'six arguments, one default');
  perform test_helpers.ok(not exists (select 1 from pg_proc where proname = 'ai_reserve' and pronamespace = 'public'::regnamespace and (prosecdef or proconfig is distinct from array['search_path=""'])), 'security invoker with an empty search_path');

  -- (a) the day limit 3 filled by translations only: a photo still gets a place (old five-argument call and new call)
  for i in 1..3 loop
    r := public.ai_reserve(c, gen_random_uuid(), 3, 100, 'modelis', 'translate');
    perform test_helpers.ok(r ->> 'state' = 'go' and (r ->> 'used_day')::int = i, 'translation ' || i || ' reserved, counted among translations only');
  end loop;
  perform test_helpers.ok((public.ai_reserve(c, gen_random_uuid(), 3, 100, 'modelis', 'translate') ->> 'state') = 'day_limit', 'the 4th translation meets the passed limit 3');
  r := public.ai_reserve(c, gen_random_uuid(), 3, 100, 'modelis');
  perform test_helpers.ok(r ->> 'state' = 'go' and (r ->> 'used_day')::int = 1 and (r ->> 'used_month')::int = 1, 'an old call (no kind) still gets a place: translations are not counted, used_day 1');
  r := public.ai_reserve(c, gen_random_uuid(), 3, 100, 'modelis', 'text');
  perform test_helpers.ok(r ->> 'state' = 'go' and (r ->> 'used_day')::int = 2, 'a text call is counted with the photo, not with translations');
  -- (f) the kind is stored by the reservation itself
  x := gen_random_uuid();
  perform public.ai_reserve(c, x, 10, 100, 'modelis', 'label');
  perform test_helpers.ok((select kind from public.ai_usage where request_id = x) = 'label', 'the reserved row has the given kind at once');
  x := gen_random_uuid();
  perform public.ai_reserve(c, x, 10, 100, 'modelis');
  perform test_helpers.ok((select kind from public.ai_usage where request_id = x) = 'photo', 'no kind = photo');
  x := gen_random_uuid();
  perform public.ai_reserve(c, x, 100, 100, 'modelis', 'translate');
  perform test_helpers.ok((select kind from public.ai_usage where request_id = x) = 'translate', 'a translation row has kind translate at once');
  perform test_helpers.expect_error(format($q$select public.ai_reserve(%L, gen_random_uuid(), 3, 100, 'modelis', 'kita')$q$, c), array['PT400']);
  perform test_helpers.ok(not exists (select 1 from public.ai_usage where user_id = c and kind not in ('photo', 'label', 'text', 'text_search', 'translate')), 'a refused kind reserved nothing');

  -- (b) photos fill the day limit 2: the 3rd photo is refused, translations go on (own limit 20)
  for i in 1..2 loop
    perform public.ai_reserve(d, gen_random_uuid(), 2, 100, 'modelis');
  end loop;
  perform test_helpers.ok((public.ai_reserve(d, gen_random_uuid(), 2, 100, 'modelis') ->> 'state') = 'day_limit', 'photos filled the photo day limit');
  for i in 1..20 loop
    r := public.ai_reserve(d, gen_random_uuid(), 20, 1000, 'modelis', 'translate');
    perform test_helpers.ok(r ->> 'state' = 'go' and (r ->> 'used_day')::int = i, 'translation ' || i || ' of 20 goes although photos are full');
  end loop;
  perform test_helpers.ok((public.ai_reserve(d, gen_random_uuid(), 20, 1000, 'modelis', 'translate') ->> 'state') = 'day_limit', 'the 21st translation is refused by its own limit 20');
  perform test_helpers.ok((public.ai_reserve(d, gen_random_uuid(), 2, 100, 'modelis') ->> 'state') = 'day_limit', 'photos stay refused');
  perform test_helpers.ok(public.ai_kind_count_today(d, 'translate') = 20 and public.ai_kind_count_today(d, 'photo') = 2, 'counts per kind');

  -- (c) the month COUNT: translations do not reduce the photo/text month places
  for i in 1..5 loop
    perform public.ai_reserve(e, gen_random_uuid(), 100, 100, 'modelis', 'translate');
  end loop;
  r := public.ai_reserve(e, gen_random_uuid(), 100, 2, 'modelis');
  perform test_helpers.ok(r ->> 'state' = 'go' and (r ->> 'used_month')::int = 1, 'month places: 5 translations did not use any photo place');
  r := public.ai_reserve(e, gen_random_uuid(), 100, 2, 'modelis', 'text');
  perform test_helpers.ok(r ->> 'state' = 'go' and (r ->> 'used_month')::int = 2, 'month places: second photo/text place');
  perform test_helpers.ok((public.ai_reserve(e, gen_random_uuid(), 100, 2, 'modelis') ->> 'state') = 'month_limit', 'the photo/text month limit 2 is reached');
  r := public.ai_reserve(e, gen_random_uuid(), 100, 6, 'modelis', 'translate');
  perform test_helpers.ok(r ->> 'state' = 'go' and (r ->> 'used_month')::int = 6, 'translations count only among themselves in the month (6th of month limit 6)');
  perform test_helpers.ok((public.ai_reserve(e, gen_random_uuid(), 100, 6, 'modelis', 'translate') ->> 'state') = 'month_limit', 'translation month limit reached');
  perform test_helpers.ok((public.ai_spent(e) ->> 'today')::int = 2 and (public.ai_spent(e) ->> 'month')::int = 2, 'ai_spent places today / month do not include translations');

  -- (d) money: cost_usd of translations counts in the shared monthly total (ai_spent), and the other way round
  x := gen_random_uuid();
  perform public.ai_reserve(f, x, 100, 100, 'modelis', 'translate');
  perform public.ai_finish(f, x, 1000, 100, 9.900000, '{}', 24);
  perform test_helpers.ok((public.ai_spent(f) ->> 'month_cost_usd')::numeric = 9.9, 'a translation cost is in the monthly money total');
  x := gen_random_uuid();
  perform public.ai_reserve(f, x, 100, 100, 'modelis');
  perform public.ai_finish(f, x, 1000, 100, 0.200000, '{}', 24);
  perform test_helpers.ok((public.ai_spent(f) ->> 'month_cost_usd')::numeric = 10.1, 'translation + photo cost add up to 10.1 (over the 10 USD the server checks)');
  perform test_helpers.ok((public.ai_spent(f) ->> 'today')::int = 1 and (public.ai_spent(f) ->> 'month')::int = 1, 'but only the photo is a used place');
  -- a failed translation after the AI call: cost counts too; before the AI call it does not
  x := gen_random_uuid();
  perform public.ai_reserve(f, x, 100, 100, 'modelis', 'translate');
  perform public.ai_fail(f, x, 'timeout', 10, 0, 0.5);
  perform test_helpers.ok((public.ai_spent(f) ->> 'month_cost_usd')::numeric = 10.6, 'a failed translation after the AI call counts in money');

  -- (h) retry rules unchanged, inside the translation group
  x := gen_random_uuid();
  perform public.ai_reserve(f, x, 100, 100, 'modelis', 'translate');
  perform public.ai_fail(f, x, 'no_credit', null, null, null);
  r := public.ai_reserve(f, x, 100, 100, 'modelis', 'translate');
  perform test_helpers.ok(r ->> 'state' = 'go' and (select extra_attempts from public.ai_usage where request_id = x) = 0, 'a retry after a failure before the AI call costs no extra place');
  perform test_helpers.ok((public.ai_reserve(f, x, 100, 100, 'modelis', 'translate') ->> 'state') = 'running', 'a running request id is still "running"');
  update public.ai_usage set created_at = now() - interval '200 seconds' where request_id = x;
  r := public.ai_reserve(f, x, 100, 100, 'modelis', 'translate');
  perform test_helpers.ok(r ->> 'state' = 'go' and (select extra_attempts from public.ai_usage where request_id = x) = 1, 'a lost earlier try becomes an extra attempt');
  perform public.ai_finish(f, x, 10, 10, 0.001, '{"a":1}', 24);
  perform test_helpers.ok(public.ai_reserve(f, x, 100, 100, 'modelis', 'translate') ->> 'state' = 'done', 'a done request id returns the saved answer');
  -- a retry by an old call (no kind) keeps the row's kind
  x := gen_random_uuid();
  perform public.ai_reserve(f, x, 100, 100, 'modelis', 'translate');
  perform public.ai_fail(f, x, 'x', 0, 0, null);
  perform public.ai_reserve(f, x, 100, 100, 'modelis');
  perform test_helpers.ok((select kind from public.ai_usage where request_id = x) = 'translate', 'a retry without a kind keeps the kind of the row');

  -- (e) old-style calls: positional and named arguments with five arguments
  r := public.ai_reserve(p_user => c, p_request_id => gen_random_uuid(), p_day_limit => 100, p_month_limit => 100, p_model => 'modelis');
  perform test_helpers.ok(r ->> 'state' = 'go', 'a named five-argument call works');
  r := public.ai_reserve(f, gen_random_uuid(), 100, 100, 'modelis');
  perform test_helpers.ok(r ->> 'state' = 'go', 'a positional five-argument call works');
end $$;

-- rights: only the server role
select set_config('request.jwt.claims', '{"sub":"bb400000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select test_helpers.expect_error($q$select public.ai_kind_count_today('bb400000-0000-4000-8000-0000000000a1', 'translate')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_set_kind('bb400000-0000-4000-8000-0000000000a1', 'bb410000-0000-4000-8000-000000000003', 'translate')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_reserve('bb400000-0000-4000-8000-0000000000a1', gen_random_uuid(), 5, 5, 'x', 'translate')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_reserve('bb400000-0000-4000-8000-0000000000a1', gen_random_uuid(), 5, 5, 'x')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_spent('bb400000-0000-4000-8000-0000000000a1')$q$, array['42501']);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select test_helpers.expect_error($q$select public.ai_kind_count_today('bb400000-0000-4000-8000-0000000000a1', 'translate')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_set_kind('bb400000-0000-4000-8000-0000000000a1', 'bb410000-0000-4000-8000-000000000003', 'translate')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_reserve('bb400000-0000-4000-8000-0000000000a1', gen_random_uuid(), 5, 5, 'x', 'translate')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_reserve('bb400000-0000-4000-8000-0000000000a1', gen_random_uuid(), 5, 5, 'x')$q$, array['42501']);
reset role;
set local role service_role;
select test_helpers.ok(public.ai_kind_count_today('bb400000-0000-4000-8000-0000000000a1', 'translate') = 2, 'the server may call it');
reset role;

-- the function is not callable through PUBLIC either
select test_helpers.ok(not has_function_privilege('public', 'public.ai_kind_count_today(uuid, text)', 'execute'), 'PUBLIC has no execute on ai_kind_count_today');
select test_helpers.ok(not has_function_privilege('anon', 'public.ai_set_kind(uuid, uuid, text)', 'execute'), 'anon has no execute on ai_set_kind');
select test_helpers.ok(not has_function_privilege('public', 'public.ai_reserve(uuid, uuid, integer, integer, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.ai_reserve(uuid, uuid, integer, integer, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.ai_reserve(uuid, uuid, integer, integer, text, text)', 'execute')
  and has_function_privilege('service_role', 'public.ai_reserve(uuid, uuid, integer, integer, text, text)', 'execute'), 'only the server role may run ai_reserve');

rollback;
