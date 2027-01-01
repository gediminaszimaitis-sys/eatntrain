-- 1.3c PR 2b: ai_set_kind accepts 'translate'; ai_kind_count_today (migration 20270110100000_ai_kind_translate.sql).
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
  ('bb400000-0000-4000-8000-0000000000a2', 'kt2@example.invalid');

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

-- rights: only the server role
select set_config('request.jwt.claims', '{"sub":"bb400000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select test_helpers.expect_error($q$select public.ai_kind_count_today('bb400000-0000-4000-8000-0000000000a1', 'translate')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_set_kind('bb400000-0000-4000-8000-0000000000a1', 'bb410000-0000-4000-8000-000000000003', 'translate')$q$, array['42501']);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select test_helpers.expect_error($q$select public.ai_kind_count_today('bb400000-0000-4000-8000-0000000000a1', 'translate')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_set_kind('bb400000-0000-4000-8000-0000000000a1', 'bb410000-0000-4000-8000-000000000003', 'translate')$q$, array['42501']);
reset role;
set local role service_role;
select test_helpers.ok(public.ai_kind_count_today('bb400000-0000-4000-8000-0000000000a1', 'translate') = 2, 'the server may call it');
reset role;

-- the function is not callable through PUBLIC either
select test_helpers.ok(not has_function_privilege('public', 'public.ai_kind_count_today(uuid, text)', 'execute'), 'PUBLIC has no execute on ai_kind_count_today');
select test_helpers.ok(not has_function_privilege('anon', 'public.ai_set_kind(uuid, uuid, text)', 'execute'), 'anon has no execute on ai_set_kind');

rollback;
