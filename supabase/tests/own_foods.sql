-- Task B-1: own foods, value origin and the label tick, log_meal with food_id, ai_usage kind 'label'.
-- One transaction, rolled back. Made-up people and foods.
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
  ('bb100000-0000-4000-8000-0000000000a1', 'of1@example.invalid'),
  ('bb100000-0000-4000-8000-0000000000a2', 'of2@example.invalid');

select set_config('request.jwt.claims', '{"sub":"bb100000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare f public.foods; v public.foods; r public.log_entries; t1 timestamptz;
begin
  -- A. origin and the tick
  insert into public.foods (name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, value_origin)
    values ('Bandomasis jogurtas', 60, 4, 3, 5, 'manual') returning * into f;
  perform test_helpers.ok(f.verification = 'unverified' and f.label_checked_at is null and f.value_origin = 'manual', 'a hand-typed food starts unchecked');
  perform test_helpers.expect_error($q$insert into public.foods (name, value_origin) values ('x', 'kita')$q$, array['23514']);
  -- "verified" for hand-typed or AI values is refused
  perform test_helpers.expect_error($q$update public.foods set verification = 'verified' where name = 'Bandomasis jogurtas'$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, verification, value_origin) values ('y', 'verified', 'ai_guess')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, verification) values ('z', 'verified')$q$, array['23514']);
  -- label values + tick: verified, the server writes the time
  update public.foods set value_origin = 'label' where id = f.id;
  update public.foods set verification = 'verified' where id = f.id returning * into v;
  perform test_helpers.ok(v.verification = 'verified' and v.label_checked_at is not null, 'label values + tick = verified, time written by the server');
  t1 := v.label_checked_at;
  -- the caller cannot write the time itself (no update right)
  perform test_helpers.expect_error($q$update public.foods set label_checked_at = now() where name = 'Bandomasis jogurtas'$q$, array['42501']);
  -- an unrelated change (name) keeps the tick and its time
  update public.foods set name = 'Bandomasis jogurtas 2' where id = f.id returning * into v;
  perform test_helpers.ok(v.verification = 'verified' and v.label_checked_at = t1, 'a name change keeps the tick');
  -- a value change takes the tick away, even if the same statement still says verified
  update public.foods set kcal_per100 = 70, verification = 'verified' where id = f.id returning * into v;
  perform test_helpers.ok(v.verification = 'unverified' and v.label_checked_at is null, 'changed values: the tick is gone');
  -- ... and it is given again in a separate step
  update public.foods set verification = 'verified' where id = f.id returning * into v;
  perform test_helpers.ok(v.verification = 'verified' and v.label_checked_at is not null, 'ticked again');
  -- changing the origin also takes it away
  update public.foods set value_origin = 'manual' where id = f.id returning * into v;
  perform test_helpers.ok(v.verification = 'unverified', 'changed origin: the tick is gone');
  update public.foods set value_origin = 'label' where id = f.id;

  -- B. log_meal with an own food
  select * into r from public.log_meal('b2000000-0000-4000-8000-000000000001', '2027-07-01', 'pietus', 'manual',
    format('[{"client_id":"c3000000-0000-4000-8000-000000000001","food_id":"%s","confidence":"verified","grams":150}]', f.id)::jsonb);
  perform test_helpers.ok(r.food_id = f.id and r.reference_food_id is null and r.name = 'Bandomasis jogurtas 2' and r.kcal_per100 = 70, 'values and name are copied from the food');
  perform test_helpers.ok(r.confidence = 'estimated', 'an unchecked own food never gives "verified"');
  perform test_helpers.ok(abs(r.kcal - 105) < 0.01, 'kcal = per100 * grams / 100');
  -- once checked, the claim goes through
  update public.foods set verification = 'verified' where id = f.id;
  select * into r from public.log_meal('b2000000-0000-4000-8000-000000000002', '2027-07-01', 'pietus', 'manual',
    format('[{"client_id":"c3000000-0000-4000-8000-000000000002","food_id":"%s","confidence":"verified","grams":100}]', f.id)::jsonb);
  perform test_helpers.ok(r.confidence = 'verified', 'a checked own food can be "verified"');
  -- the same call again: the same entry even after the food changed meanwhile
  update public.foods set kcal_per100 = 80 where id = f.id;  -- unchecks it
  select * into r from public.log_meal('b2000000-0000-4000-8000-000000000002', '2027-07-01', 'pietus', 'manual',
    format('[{"client_id":"c3000000-0000-4000-8000-000000000002","food_id":"%s","confidence":"verified","grams":100}]', f.id)::jsonb);
  perform test_helpers.ok(r.kcal_per100 = 70 and r.confidence = 'verified', 'a retry returns the first entry; the old copy of the values stays');
  -- an AI guess that nobody checked is "unclear"
  insert into public.foods (name, kcal_per100, value_origin) values ('Spėtas patiekalas', 150, 'ai_guess') returning * into v;
  select * into r from public.log_meal(gen_random_uuid(), '2027-07-01', 'pietus', 'manual',
    format('[{"client_id":"c3000000-0000-4000-8000-000000000003","food_id":"%s","confidence":"estimated","grams":100}]', v.id)::jsonb);
  perform test_helpers.ok(r.confidence = 'unclear', 'an unchecked AI guess is "unclear"');
  -- not allowed shapes
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), '2027-07-01', 'pietus', 'manual', '[{"client_id":"c3000000-0000-4000-8000-000000000004","food_id":"%s","confidence":"estimated","grams":100,"kcal_per100":1}]')$q$, f.id), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), '2027-07-01', 'pietus', 'manual', '[{"client_id":"c3000000-0000-4000-8000-000000000005","food_id":"%s","reference_food_id":"%s","confidence":"estimated","grams":100}]')$q$, f.id, gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), '2027-07-01', 'pietus', 'manual', '[{"client_id":"c3000000-0000-4000-8000-000000000006","food_id":"%s","confidence":"estimated"}]')$q$, f.id), array['PT400']);
  -- a deleted own food cannot be logged
  update public.foods set deleted_at = now() where id = v.id;
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), '2027-07-01', 'pietus', 'manual', '[{"client_id":"c3000000-0000-4000-8000-000000000007","food_id":"%s","confidence":"estimated","grams":100}]')$q$, v.id), array['PT404']);
  -- AI-guess own food id used by the second person below
  perform set_config('test.food_id', f.id::text, true);
end $$;
reset role;
select set_config('test.food_id', (select id::text from public.foods where name = 'Bandomasis jogurtas 2'), false);

-- C. another person: cannot see, change or log the first person's food
select set_config('request.jwt.claims', '{"sub":"bb100000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.foods) = 0, 'the second person sees none of the first person''s foods');
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), '2027-07-01', 'pietus', 'manual', '[{"client_id":"c3000000-0000-4000-8000-000000000008","food_id":"%s","confidence":"estimated","grams":100}]')$q$, current_setting('test.food_id')), array['PT404']);
  update public.foods set verification = 'unverified';
  perform test_helpers.ok((select verification from public.foods where id = current_setting('test.food_id')::uuid) is null, 'nothing visible to change');
end $$;
reset role;
do $$
begin
  perform test_helpers.ok((select count(*) from public.log_entries where user_id = 'bb100000-0000-4000-8000-0000000000a2') = 0, 'the second person logged nothing');
  -- D. ai_usage kinds
  perform test_helpers.ok(exists (select 1 from pg_constraint where conname = 'ai_usage_kind_check'), 'the kind constraint is there');
  perform test_helpers.ok((public.ai_reserve('bb100000-0000-4000-8000-0000000000a1', 'b4000000-0000-4000-8000-000000000001', 10, 100, 'modelis') ->> 'state') = 'go', 'reserved');
  perform public.ai_set_kind('bb100000-0000-4000-8000-0000000000a1', 'b4000000-0000-4000-8000-000000000001', 'label');
  perform test_helpers.ok((select kind from public.ai_usage where request_id = 'b4000000-0000-4000-8000-000000000001') = 'label', 'the call is marked as a label reading');
  perform test_helpers.expect_error($q$select public.ai_set_kind('bb100000-0000-4000-8000-0000000000a1', 'b4000000-0000-4000-8000-000000000001', 'kita')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select public.ai_set_kind('bb100000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'label')$q$, array['PT404']);
  perform test_helpers.expect_error($q$insert into public.ai_usage (user_id, request_id, kind, local_date, month_start, status) values ('bb100000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'kita', '2027-07-01', '2027-07-01', 'reserved')$q$, array['23514']);
end $$;

-- the app (signed in) cannot call it
select set_config('request.jwt.claims', '{"sub":"bb100000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select test_helpers.expect_error($q$select public.ai_set_kind('bb100000-0000-4000-8000-0000000000a1', 'b4000000-0000-4000-8000-000000000001', 'photo')$q$, array['42501']);
reset role;

rollback;
\echo 'own_foods tests: OK'
