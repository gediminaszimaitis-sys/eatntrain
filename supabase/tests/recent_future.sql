-- R7 follow-up: recent_foods / frequent_foods skip entries planned for a day after today (Europe/Vilnius). A copy made into today or the
-- past counts like any other entry. Same columns, same rights. One transaction, rolled back. Made-up people and products.
\set ON_ERROR_STOP on
begin;

create schema test_helpers;
grant usage on schema test_helpers to anon, authenticated, service_role;
create function test_helpers.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'TEST FAILED: %', msg; end if;
end $$;
grant execute on function test_helpers.ok(boolean, text) to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('bb700000-0000-4000-8000-0000000000a1', 'rf1@example.invalid'),
  ('bb700000-0000-4000-8000-0000000000a2', 'rf2@example.invalid');

-- the day boundary is midnight in Europe/Vilnius (winter UTC+2, summer UTC+3), not midnight UTC
do $$
begin
  perform test_helpers.ok(public.vilnius_today('2026-12-17 21:59:59+00') = date '2026-12-17', 'winter: 23:59:59 is still the 17th');
  perform test_helpers.ok(public.vilnius_today('2026-12-17 22:00:00+00') = date '2026-12-18', 'winter: 00:00:00 is the 18th');
  perform test_helpers.ok(public.vilnius_today('2027-06-30 20:59:59+00') = date '2027-06-30', 'summer: 23:59:59 is still the 30th');
  perform test_helpers.ok(public.vilnius_today('2027-06-30 21:00:00+00') = date '2027-07-01', 'summer: 00:00:00 is the 1st');
  perform test_helpers.ok(public.vilnius_today('2027-03-27 21:59:59+00') = date '2027-03-27' and public.vilnius_today('2027-03-27 22:00:00+00') = date '2027-03-28', 'the night before the clocks go forward');
end $$;

select set_config('request.jwt.claims', '{"sub":"bb700000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  f1 uuid := 'bb700000-0000-4000-8000-0000000000e1';   -- eaten today and also planned for tomorrow
  f2 uuid := 'bb700000-0000-4000-8000-0000000000e2';   -- only planned
  f3 uuid := 'bb700000-0000-4000-8000-0000000000e3';   -- eaten, then copied into the future and into today
  t date := public.vilnius_today();
  s3 uuid := 'bb700000-0000-4000-8000-000000000103';
  r record;
begin
  insert into public.foods (id, name, kcal_per100) values (f1, 'Bandomoji duona', 250), (f2, 'Bandomasis sausainis', 480), (f3, 'Bandomoji sriuba', 50);
  insert into public.log_entries (client_id, local_date, meal, method, name, food_id, confidence, grams, kcal_per100, created_at) values
    (gen_random_uuid(), t, 'pietus', 'manual', 'Bandomoji duona', f1, 'estimated', 50, 250, now() - interval '2 hours'),
    (gen_random_uuid(), t + 1, 'pietus', 'manual', 'Bandomoji duona', f1, 'estimated', 999, 250, now()),           -- planned, and the newest
    (gen_random_uuid(), t + 3, 'pietus', 'manual', 'Bandomasis sausainis', f2, 'estimated', 30, 480, now()),      -- only planned
    (gen_random_uuid(), t - 2, 'pietus', 'manual', 'Bandomoji duona', f1, 'estimated', 70, 250, now() - interval '3 days');
  insert into public.log_entries (id, client_id, local_date, meal, method, name, food_id, confidence, grams, kcal_per100, created_at)
    values (s3, gen_random_uuid(), t - 1, 'pietus', 'manual', 'Bandomoji sriuba', f3, 'estimated', 300, 50, now() - interval '1 day');

  -- planned entries are not there
  select * into r from public.recent_foods(50) where product_id = f1;
  perform test_helpers.ok(r.last_grams = 50 and r.last_local_date = t and r.times_logged = 2, 'recent: a planned entry is not the last one and is not counted (today 50 g + the one two days ago)');
  perform test_helpers.ok(not exists (select 1 from public.recent_foods(50) where product_id = f2), 'recent: a product that is only planned is not listed');
  select * into r from public.frequent_foods(60, 50) where product_id = f1;
  perform test_helpers.ok(r.last_grams = 50 and r.times_logged = 2, 'frequent: the same');
  perform test_helpers.ok(not exists (select 1 from public.frequent_foods(60, 50) where product_id = f2), 'frequent: a product that is only planned is not listed');

  -- a copy into the future is a plan; a copy into today is an ordinary entry
  perform public.copy_entries(gen_random_uuid(), array[s3], t + 2);
  select * into r from public.recent_foods(50) where product_id = f3;
  perform test_helpers.ok(r.times_logged = 1 and r.last_local_date = t - 1, 'a copy into the future is not counted');
  perform public.copy_entries(gen_random_uuid(), array[s3], t, 'vakariene');
  select * into r from public.recent_foods(50) where product_id = f3;
  perform test_helpers.ok(r.times_logged = 2 and r.last_local_date = t and r.last_grams = 300, 'recent: a copy into today counts like any entry');
  select * into r from public.frequent_foods(60, 50) where product_id = f3;
  perform test_helpers.ok(r.times_logged = 2, 'frequent: a copy into today counts');
  perform public.copy_entries(gen_random_uuid(), array[s3], t - 5);
  select * into r from public.frequent_foods(60, 50) where product_id = f3;
  perform test_helpers.ok(r.times_logged = 3, 'frequent: a copy into the past counts');
  perform test_helpers.ok((select method from public.log_entries where local_date = t and food_id = f3 and method = 'copy' limit 1) = 'copy', 'the copy into today is method copy');

  -- the day comes: the plan of "tomorrow" is today's entry then (moved by one day here) and counts by itself
  update public.log_entries set local_date = t where food_id = f1 and grams = 999;
  select * into r from public.recent_foods(50) where product_id = f1;
  perform test_helpers.ok(r.last_grams = 999 and r.times_logged = 3, 'when its day has come, the planned entry counts');

  -- the limits still work
  perform test_helpers.ok((select count(*) from public.recent_foods(1)) = 1 and (select count(*) from public.recent_foods(0)) = 1, 'the limit is kept');
end $$;
reset role;

-- the other person sees none of it
select set_config('request.jwt.claims', '{"sub":"bb700000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.recent_foods(50)) = 0 and (select count(*) from public.frequent_foods(60, 50)) = 0, 'the other person sees nothing');
end $$;
reset role;

-- same columns, same rights
do $$
begin
  perform test_helpers.ok(pg_get_function_result('public.recent_foods(integer)'::regprocedure) =
    'TABLE(kind text, product_id uuid, name text, last_grams numeric, last_portion_label text, last_portion_count numeric, last_meal text, last_local_date date, last_logged_at timestamp with time zone, times_logged integer, last_ml numeric, last_basis text, product_basis text)', 'recent_foods: the same columns');
  perform test_helpers.ok(pg_get_function_result('public.frequent_foods(integer,integer)'::regprocedure) =
    'TABLE(kind text, product_id uuid, name text, last_grams numeric, last_portion_label text, last_portion_count numeric, last_meal text, last_local_date date, last_logged_at timestamp with time zone, times_logged integer, last_ml numeric, last_basis text, product_basis text)', 'frequent_foods: the same columns');
  perform test_helpers.ok(has_function_privilege('authenticated', 'public.recent_foods(integer)', 'execute')
    and has_function_privilege('authenticated', 'public.frequent_foods(integer,integer)', 'execute'), 'signed-in people may call them');
  perform test_helpers.ok(not has_function_privilege('anon', 'public.recent_foods(integer)', 'execute')
    and not has_function_privilege('anon', 'public.frequent_foods(integer,integer)', 'execute'), 'visitors may not');
  perform test_helpers.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
      lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where n.nspname = 'public' and p.proname in ('recent_foods', 'frequent_foods') and a.grantee = 0), 'PUBLIC has no right on them');
end $$;

rollback;
select 'recent_future: OK';
