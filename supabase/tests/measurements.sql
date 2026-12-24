-- 1.4 PR 2: measurements (weight in grams, water in ml), log_measurement, profiles.goal, targets.source/inputs.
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
  ('bb700000-0000-4000-8000-0000000000a1', 'ms1@example.invalid'),
  ('bb700000-0000-4000-8000-0000000000a2', 'ms2@example.invalid');
-- rows that exist BEFORE the new columns are used: they must keep null in the new columns
insert into public.profiles (user_id, height_cm, birth_year, sex, activity) values
  ('bb700000-0000-4000-8000-0000000000a1', 180, 1985, 'male', 'moderate'),
  ('bb700000-0000-4000-8000-0000000000a2', 165, 1990, 'female', 'light');
insert into public.targets (user_id, valid_from, kcal, protein_g, reason) values
  ('bb700000-0000-4000-8000-0000000000a1', '2026-01-01', 2300, 150, 'Pradinis tikslas');

-- table, rights, function rights
do $$
begin
  perform test_helpers.ok(exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'measurements' and c.relrowsecurity), 'measurements has row level security on');
  perform test_helpers.ok(not has_table_privilege('anon', 'public.measurements', 'select'), 'visitors cannot read measurements');
  perform test_helpers.ok(not has_table_privilege('anon', 'public.measurements', 'insert'), 'visitors cannot insert measurements');
  perform test_helpers.ok(has_table_privilege('authenticated', 'public.measurements', 'select') and has_table_privilege('authenticated', 'public.measurements', 'insert'), 'people can read and insert');
  perform test_helpers.ok(not has_table_privilege('authenticated', 'public.measurements', 'delete'), 'people cannot delete measurements');
  perform test_helpers.ok(not has_table_privilege('authenticated', 'public.measurements', 'truncate'), 'people cannot truncate measurements');
  perform test_helpers.ok(has_column_privilege('authenticated', 'public.measurements', 'amount', 'update') and has_column_privilege('authenticated', 'public.measurements', 'deleted_at', 'update')
    and has_column_privilege('authenticated', 'public.measurements', 'local_date', 'update') and has_column_privilege('authenticated', 'public.measurements', 'measured_at', 'update'), 'the four editable columns');
  perform test_helpers.ok(not has_column_privilege('authenticated', 'public.measurements', 'user_id', 'update'), 'user_id cannot be changed');
  perform test_helpers.ok(not has_column_privilege('authenticated', 'public.measurements', 'kind', 'update'), 'kind cannot be changed');
  perform test_helpers.ok(not has_column_privilege('authenticated', 'public.measurements', 'client_id', 'update'), 'client_id cannot be changed');
  perform test_helpers.ok(has_function_privilege('authenticated', 'public.log_measurement(uuid,text,integer,date,timestamptz)', 'execute'), 'log_measurement for signed-in people');
  perform test_helpers.ok(not has_function_privilege('anon', 'public.log_measurement(uuid,text,integer,date,timestamptz)', 'execute'), 'log_measurement not for visitors');
  perform test_helpers.ok(has_column_privilege('authenticated', 'public.profiles', 'goal', 'update') and has_column_privilege('authenticated', 'public.profiles', 'goal_rate_pct', 'update'), 'goal columns editable');
  perform test_helpers.ok(has_column_privilege('authenticated', 'public.targets', 'source', 'update') and has_column_privilege('authenticated', 'public.targets', 'inputs', 'update'), 'target source and inputs editable');
  perform test_helpers.ok((select goal is null and goal_rate_pct is null from public.profiles where user_id = 'bb700000-0000-4000-8000-0000000000a1'), 'an old profile keeps null goal');
  perform test_helpers.ok((select source is null and inputs is null from public.targets where user_id = 'bb700000-0000-4000-8000-0000000000a1'), 'an old target keeps null source and inputs');
end $$;

select set_config('request.jwt.claims', '{"sub":"bb700000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  c1 uuid := 'bb700000-0000-4000-8000-000000000101';
  c2 uuid := 'bb700000-0000-4000-8000-000000000102';
  c3 uuid := 'bb700000-0000-4000-8000-000000000103';
  c4 uuid := 'bb700000-0000-4000-8000-000000000104';
  c5 uuid := 'bb700000-0000-4000-8000-000000000105';
  today date := public.vilnius_today();
  r public.measurements;
  r2 public.measurements;
  at timestamptz := now() - interval '2 hours';
  n int;
begin
  -- weight: grams, defaults (today, now)
  r := public.log_measurement(c1, 'weight', 82400);
  perform test_helpers.ok(r.kind = 'weight' and r.amount = 82400 and r.local_date = today and r.deleted_at is null and r.user_id = 'bb700000-0000-4000-8000-0000000000a1', 'weight logged for today');
  -- water: ml
  r := public.log_measurement(c2, 'water', 250, today - 1, null);
  perform test_helpers.ok(r.kind = 'water' and r.amount = 250 and r.local_date = today - 1, 'water logged for yesterday');

  -- retry: same client_id, same content = the same row, no second row
  r2 := public.log_measurement(c2, 'water', 250, today - 1, null);
  perform test_helpers.ok(r2.id = r.id, 'retry returns the same row');
  r := public.log_measurement(c3, 'water', 300, today, at);
  r2 := public.log_measurement(c3, 'water', 300, today, at);
  perform test_helpers.ok(r2.id = r.id and r2.measured_at = at, 'retry with the same moment returns the same row');
  select count(*) into n from public.measurements where client_id in (c1, c2, c3);
  perform test_helpers.ok(n = 3, 'three rows after retries, saw ' || n);
  -- without p_local_date the day follows the moment that was given
  r := public.log_measurement(c4, 'weight', 80000, null, now() - interval '3 days');
  perform test_helpers.ok(r.local_date = public.vilnius_today(now() - interval '3 days'), 'the day follows the given moment');

  -- the same client_id with different content = conflict with the old row in details
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'water', 500, null, null)$q$, c2), array['PT409']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'weight', 82000, null, null)$q$, c2), array['PT409']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'water', 250, %L, null)$q$, c2, today), array['PT409']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'water', 300, %L, %L)$q$, c3, today, at + interval '1 minute'), array['PT409']);

  -- validations
  perform test_helpers.expect_error($q$select public.log_measurement(null, 'water', 250)$q$, array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'sleep', 250)$q$, gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, null, 250)$q$, gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'water', 0)$q$, gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'water', 5001)$q$, gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'water', null)$q$, gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'weight', 19999)$q$, gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'weight', 400001)$q$, gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'weight', 82)$q$, gen_random_uuid()), array['PT400']); -- kilograms by mistake
  r := public.log_measurement(gen_random_uuid(), 'weight', 20000);
  r := public.log_measurement(gen_random_uuid(), 'weight', 400000);
  r := public.log_measurement(gen_random_uuid(), 'water', 1);
  r := public.log_measurement(gen_random_uuid(), 'water', 5000);
  -- days: water 30 days back, weight 365 days back, both up to tomorrow
  r := public.log_measurement(gen_random_uuid(), 'water', 250, today - 30, null);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'water', 250, %L, null)$q$, gen_random_uuid(), today - 31), array['PT400']);
  r := public.log_measurement(gen_random_uuid(), 'weight', 81000, today - 365, null);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'weight', 81000, %L, null)$q$, gen_random_uuid(), today - 366), array['PT400']);
  r := public.log_measurement(gen_random_uuid(), 'water', 250, today + 1, null);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'water', 250, %L, null)$q$, gen_random_uuid(), today + 2), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'water', 250, null, %L)$q$, gen_random_uuid(), now() + interval '3 days'), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.log_measurement(%L, 'weight', 81000, null, %L)$q$, gen_random_uuid(), now() - interval '401 days'), array['PT400']);

  -- the table itself: per-kind amount check also for a direct insert
  perform test_helpers.expect_error(format($q$insert into public.measurements (client_id, kind, amount) values (%L, 'water', 6000)$q$, gen_random_uuid()), array['23514']);
  perform test_helpers.expect_error(format($q$insert into public.measurements (client_id, kind, amount) values (%L, 'weight', 250)$q$, gen_random_uuid()), array['23514']);
  perform test_helpers.expect_error(format($q$insert into public.measurements (client_id, kind, amount) values (%L, 'height', 250)$q$, gen_random_uuid()), array['23514']);
  perform test_helpers.expect_error(format($q$insert into public.measurements (client_id, kind, amount, local_date) values (%L, 'water', 250, '1999-01-01')$q$, gen_random_uuid()), array['23514']);
  -- a direct insert for another person is refused by row level security
  perform test_helpers.expect_error(format($q$insert into public.measurements (user_id, client_id, kind, amount) values ('bb700000-0000-4000-8000-0000000000a2', %L, 'water', 250)$q$, gen_random_uuid()), array['42501']);

  -- soft delete and undo = update of deleted_at; other columns of the grant work, the rest does not
  select * into r from public.measurements where client_id = c1;
  update public.measurements set deleted_at = now() where id = r.id;
  perform test_helpers.ok((select deleted_at is not null from public.measurements where id = r.id), 'soft deleted');
  update public.measurements set deleted_at = null where id = r.id;
  perform test_helpers.ok((select deleted_at is null from public.measurements where id = r.id), 'undone');
  update public.measurements set amount = 82000, local_date = today - 2 where id = r.id;
  perform test_helpers.ok((select amount = 82000 and local_date = today - 2 and updated_at >= created_at from public.measurements where id = r.id), 'amount and day can be corrected');
  perform test_helpers.expect_error(format($q$update public.measurements set amount = 100 where id = %L$q$, r.id), array['23514']);
  perform test_helpers.expect_error(format($q$update public.measurements set kind = 'water' where id = %L$q$, r.id), array['42501']);
  perform test_helpers.expect_error(format($q$update public.measurements set user_id = 'bb700000-0000-4000-8000-0000000000a2' where id = %L$q$, r.id), array['42501']);
  perform test_helpers.expect_error(format($q$delete from public.measurements where id = %L$q$, r.id), array['42501']);
  -- a deleted row does not come back by retrying the same submit
  update public.measurements set deleted_at = now() where id = r.id;
  r2 := public.log_measurement(c1, 'weight', 82000, today - 2, null);
  perform test_helpers.ok(r2.id = r.id and r2.deleted_at is not null, 'a retry does not bring a deleted row back');
  update public.measurements set deleted_at = null where id = r.id;

  -- goals: profiles
  update public.profiles set goal = 'lose', goal_rate_pct = 0.5 where user_id = 'bb700000-0000-4000-8000-0000000000a1';
  perform test_helpers.ok((select goal = 'lose' and goal_rate_pct = 0.5 from public.profiles), 'goal saved');
  update public.profiles set goal_rate_pct = 1 where user_id = 'bb700000-0000-4000-8000-0000000000a1';
  perform test_helpers.expect_error($q$update public.profiles set goal_rate_pct = 1.01 where user_id = 'bb700000-0000-4000-8000-0000000000a1'$q$, array['23514']);
  perform test_helpers.expect_error($q$update public.profiles set goal_rate_pct = -0.1 where user_id = 'bb700000-0000-4000-8000-0000000000a1'$q$, array['23514']);
  perform test_helpers.expect_error($q$update public.profiles set goal = 'bulk' where user_id = 'bb700000-0000-4000-8000-0000000000a1'$q$, array['23514']);
  perform test_helpers.expect_error($q$update public.profiles set goal = 'maintain' where user_id = 'bb700000-0000-4000-8000-0000000000a1'$q$, array['23514']); -- still has rate 1
  update public.profiles set goal = 'maintain', goal_rate_pct = null where user_id = 'bb700000-0000-4000-8000-0000000000a1';
  update public.profiles set goal = 'maintain', goal_rate_pct = 0 where user_id = 'bb700000-0000-4000-8000-0000000000a1';
  perform test_helpers.expect_error($q$update public.profiles set goal_rate_pct = 0.5 where user_id = 'bb700000-0000-4000-8000-0000000000a1'$q$, array['23514']); -- maintain with a rate
  update public.profiles set goal = 'gain', goal_rate_pct = 0.25 where user_id = 'bb700000-0000-4000-8000-0000000000a1';
  perform test_helpers.expect_error($q$update public.profiles set goal = null where user_id = 'bb700000-0000-4000-8000-0000000000a1'$q$, array['23514']); -- a rate needs a goal
  update public.profiles set goal = null, goal_rate_pct = null where user_id = 'bb700000-0000-4000-8000-0000000000a1';

  -- targets: source and inputs
  insert into public.targets (user_id, valid_from, kcal, protein_g, fat_g, carbs_g, reason, source, inputs)
    values ('bb700000-0000-4000-8000-0000000000a1', '2090-06-01', 2100, 140, 60, 230, 'Apskaičiuota', 'auto',
            '{"weight_g": 82400, "height_cm": 180, "age": 41, "sex": "male", "activity": "moderate", "goal": "lose", "rate": 0.5, "bmr": 1800, "tdee": 2790}');
  perform test_helpers.ok((select source = 'auto' and (inputs ->> 'bmr')::int = 1800 from public.targets where valid_from = '2090-06-01'), 'auto target with inputs saved');
  update public.targets set source = 'manual' where valid_from = '2090-06-01';
  perform test_helpers.expect_error($q$update public.targets set source = 'robot' where valid_from = '2090-06-01'$q$, array['23514']);
  perform test_helpers.expect_error($q$update public.targets set inputs = '[1,2]'::jsonb where valid_from = '2090-06-01'$q$, array['23514']);
  perform test_helpers.expect_error($q$update public.targets set inputs = '"text"'::jsonb where valid_from = '2090-06-01'$q$, array['23514']);
  perform test_helpers.expect_error(format($q$update public.targets set inputs = jsonb_build_object('x', %L) where valid_from = '2090-06-01'$q$, repeat('a', 2000)), array['23514']);
  update public.targets set inputs = jsonb_build_object('x', repeat('a', 100)) where valid_from = '2090-06-01';
  update public.targets set inputs = null where valid_from = '2090-06-01';
  perform test_helpers.ok((select source is null and inputs is null from public.targets where valid_from = '2026-01-01'), 'the old target is unchanged');
end $$;
reset role;

-- the other person sees nothing of the first person's rows and cannot touch them
select set_config('request.jwt.claims', '{"sub":"bb700000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n int; r public.measurements;
begin
  select count(*) into n from public.measurements;
  perform test_helpers.ok(n = 0, 'another person sees no measurements, saw ' || n);
  update public.measurements set amount = 1000, deleted_at = now();
  get diagnostics n = row_count;
  perform test_helpers.ok(n = 0, 'another person updates no rows, updated ' || n);
  -- the same client_id of another person is simply their own new row
  r := public.log_measurement('bb700000-0000-4000-8000-000000000101', 'weight', 61000);
  perform test_helpers.ok(r.user_id = 'bb700000-0000-4000-8000-0000000000a2' and r.amount = 61000, 'the same client_id works for the other person');
  select count(*) into n from public.measurements;
  perform test_helpers.ok(n = 1, 'the other person sees only their own row');
  select count(*) into n from public.profiles where goal is not null;
  perform test_helpers.ok(n = 0, 'no goal of another person is visible');
end $$;
reset role;

-- a visitor who is not signed in
set local role anon;
select test_helpers.expect_error($q$select * from public.measurements$q$, array['42501']);
select test_helpers.expect_error($q$select public.log_measurement(gen_random_uuid(), 'water', 250)$q$, array['42501']);
reset role;
-- a signed-in role without a person (no sub) is refused by the function
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select test_helpers.expect_error($q$select public.log_measurement(gen_random_uuid(), 'water', 250)$q$, array['PT401']);
reset role;

rollback;
select 'measurements: OK';
