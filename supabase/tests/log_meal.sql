-- Tests of migration 20261220090000_log_meal.sql: log_meal, batches, AI columns, shared portions, recent/frequent foods.
-- Same runners as model.sql (Supabase's local database, or a plain Postgres with support/plain-postgres.sql).
-- One transaction, rolled back at the end. All people, foods and numbers are made up.
\set ON_ERROR_STOP on
begin;

create schema test_helpers;
grant usage on schema test_helpers to anon, authenticated;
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
-- Like expect_error, but also returns the error's DETAIL so the test can look at the existing row it carries.
create function test_helpers.error_detail(stmt text, state text) returns text language plpgsql as $$
declare got text; d text;
begin
  begin
    execute stmt;
  exception when others then
    get stacked diagnostics got = returned_sqlstate, d = pg_exception_detail;
    if got = state then return d; end if;
    raise exception 'TEST FAILED: expected % but got % (%): %', state, got, sqlerrm, stmt;
  end;
  raise exception 'TEST FAILED: expected an error % but the statement worked: %', state, stmt;
end $$;
grant execute on function test_helpers.ok(boolean, text), test_helpers.expect_error(text, text[]),
  test_helpers.error_detail(text, text) to anon, authenticated;

insert into auth.users (id, email) values
  ('cccccccc-0000-4000-8000-00000000000c', 'c@example.invalid'),
  ('dddddddd-0000-4000-8000-00000000000d', 'd@example.invalid');

-- Shared reference data (as the importer, i.e. the superuser). Values known and unknown on purpose. --------------
insert into public.reference_foods (id, source_id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100,
  fiber_g_per100, salt_g_per100, extra_nutrients, license, source_url, source_version, import_batch)
values
  ('11111111-0000-4000-8000-0000000000a1', 'TEST-LM1', 'Bandomasis kiaušinis', 150, 12, 10, 1, null, 0.4, '{"sodium_mg": 160}',
   'CC0 1.0', 'https://example.invalid/1', 'test-2026', '99999999-0000-4000-8000-000000000009'),
  ('11111111-0000-4000-8000-0000000000a2', 'TEST-LM2', 'Bandomoji duona', 250, 8, 3, 45, 6, null, '{}',
   'CC0 1.0', 'https://example.invalid/2', 'test-2026', '99999999-0000-4000-8000-000000000009');
insert into public.portions (id, reference_food_id, label, grams) values
  ('33333333-0000-4000-8000-0000000000a1', '11111111-0000-4000-8000-0000000000a1', 'bandomasis kiaušinis, didelis', 50),
  ('33333333-0000-4000-8000-0000000000a2', '11111111-0000-4000-8000-0000000000a2', 'bandomoji riekė', 32);

-- 0. Shared portions: one label per food (loading again never makes a duplicate) ------------------------------------
do $$
begin
  perform test_helpers.expect_error($q$insert into public.portions (reference_food_id, label, grams) values ('11111111-0000-4000-8000-0000000000a1', 'bandomasis kiaušinis, didelis', 55)$q$, array['23505']);
  -- another food may use the same label
  insert into public.portions (reference_food_id, label, grams) values ('11111111-0000-4000-8000-0000000000a2', 'bandomasis kiaušinis, didelis', 1);
  perform test_helpers.ok((select count(*) from public.portions where label = 'bandomasis kiaušinis, didelis') = 2, 'same label on another food is allowed');
  delete from public.portions where reference_food_id = '11111111-0000-4000-8000-0000000000a2' and label = 'bandomasis kiaušinis, didelis';
end $$;

-- A. Not signed in: nobody can call the functions ---------------------------------------------------------------------
set local role anon;
do $$
begin
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-01', 'pietus', 'manual', '[]')$q$, array['42501']);
  perform test_helpers.expect_error($q$select * from public.recent_foods()$q$, array['42501']);
  perform test_helpers.expect_error($q$select * from public.frequent_foods()$q$, array['42501']);
end $$;
reset role;
-- signed in with a role but without a person (no sub): refused by the function itself
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-01', 'pietus', 'manual', '[{"client_id":"00000000-0000-4000-8000-00000000f001","name":"x","grams":1}]')$q$, array['PT401']);
end $$;
reset role;

-- B. C logs ----------------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-00000000000c","role":"authenticated"}', true);
set local role authenticated;

-- B1. A product with grams, a product with a portion x count, and a free food: one call, one batch.
create temp table b1 as
select * from public.log_meal(
  'b1000000-0000-4000-8000-000000000001', '2027-06-01', 'pusryciai', 'manual',
  '[
    {"client_id":"c1000000-0000-4000-8000-000000000001","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":120.55},
    {"client_id":"c1000000-0000-4000-8000-000000000002","reference_food_id":"11111111-0000-4000-8000-0000000000a2","confidence":"estimated","portion_id":"33333333-0000-4000-8000-0000000000a2","portion_count":2},
    {"client_id":"c1000000-0000-4000-8000-000000000003","name":"  Močiutės pyragas ","grams":90,"kcal_per100":330,"confidence":"verified"}
  ]');
grant select on b1 to authenticated;
do $$
declare r public.log_entries;
begin
  perform test_helpers.ok((select count(*) from b1) = 3, 'three rows came back, in the order sent');
  perform test_helpers.ok((select array_agg(client_id::text order by ctid) from b1) = array['c1000000-0000-4000-8000-000000000001','c1000000-0000-4000-8000-000000000002','c1000000-0000-4000-8000-000000000003'], 'order is kept');
  perform test_helpers.ok((select count(distinct batch_id) from b1) = 1 and (select batch_id from b1 limit 1) = 'b1000000-0000-4000-8000-000000000001', 'one batch id for the whole meal');
  -- product 1: values are the database's, grams rounded to 0.1, totals computed by the trigger, unknown stays null
  select * into r from b1 where client_id = 'c1000000-0000-4000-8000-000000000001';
  perform test_helpers.ok(r.name = 'Bandomasis kiaušinis' and r.grams = 120.6, 'name from the product, grams to one decimal');
  perform test_helpers.ok(r.kcal_per100 = 150 and r.protein_g_per100 = 12 and r.fiber_g_per100 is null and r.salt_g_per100 = 0.4, 'values copied from the product (unknown stays null)');
  perform test_helpers.ok(r.extra_per100 = '{"sodium_mg": 160}'::jsonb, 'extra nutrients copied');
  perform test_helpers.ok(r.kcal = 150 * 120.6 / 100 and r.fiber_g is null, 'totals from the trigger; unknown total is null, not 0');
  perform test_helpers.ok(r.confidence = 'verified' and r.method = 'manual' and r.local_date = '2027-06-01' and r.meal = 'pusryciai', 'confidence, method, day, meal');
  perform test_helpers.ok(r.reference_food_id = '11111111-0000-4000-8000-0000000000a1' and r.portion_label is null and r.portion_count is null, 'product link, no portion');
  perform test_helpers.ok(r.eaten_at is null and r.user_id = 'cccccccc-0000-4000-8000-00000000000c', 'time unknown, owned by the caller');
  -- product 2: portion x count
  select * into r from b1 where client_id = 'c1000000-0000-4000-8000-000000000002';
  perform test_helpers.ok(r.grams = 64 and r.portion_label = 'bandomoji riekė' and r.portion_count = 2 and r.confidence = 'estimated', 'portion 32 g x 2 = 64 g, label and count kept');
  -- free food: forced "unclear" whatever was sent, name trimmed, unknown values null
  select * into r from b1 where client_id = 'c1000000-0000-4000-8000-000000000003';
  perform test_helpers.ok(r.confidence = 'unclear', 'a food without a product is always "unclear" (Neaišku), even if "verified" was sent');
  perform test_helpers.ok(r.name = 'Močiutės pyragas' and r.reference_food_id is null and r.kcal_per100 = 330 and r.protein_g_per100 is null and r.kcal = 297 and r.protein_g is null, 'free food: own estimate, unknown stays null');
  perform test_helpers.ok((select entries from public.day_totals('2027-06-01')) = 3, 'the day counts all three');
end $$;

-- B2. Retrying: same client_id and same content gives back the existing rows, no duplicates.
create temp table b2 as
select * from public.log_meal(
  'b1000000-0000-4000-8000-000000000001', '2027-06-01', 'pusryciai', 'manual',
  '[
    {"client_id":"c1000000-0000-4000-8000-000000000001","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":120.55},
    {"client_id":"c1000000-0000-4000-8000-000000000003","name":"Močiutės pyragas","grams":90,"kcal_per100":330,"confidence":"estimated"}
  ]');
do $$
begin
  perform test_helpers.ok((select count(*) from public.log_entries where user_id = 'cccccccc-0000-4000-8000-00000000000c') = 3, 'no duplicate rows after a retry');
  perform test_helpers.ok((select count(*) from b2) = 2 and (select count(*) from b2 where id in (select id from b1)) = 2, 'the retry returns the same rows');
end $$;

-- B3. Same client_id, different content: a clear error that carries the existing row; the old value is not returned silently.
do $$
declare d text;
begin
  d := test_helpers.error_detail($q$select * from public.log_meal('b1000000-0000-4000-8000-000000000001', '2027-06-01', 'pusryciai', 'manual',
    '[{"client_id":"c1000000-0000-4000-8000-000000000001","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":200}]')$q$, 'PT409');
  perform test_helpers.ok((d::jsonb ->> 'grams')::numeric = 120.6 and d::jsonb ->> 'client_id' = 'c1000000-0000-4000-8000-000000000001', 'the error holds the existing row');
  -- every other kind of difference is a conflict too
  perform test_helpers.expect_error($q$select * from public.log_meal('b1000000-0000-4000-8000-000000000001', '2027-06-02', 'pusryciai', 'manual',
    '[{"client_id":"c1000000-0000-4000-8000-000000000001","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":120.55}]')$q$, array['PT409']);
  perform test_helpers.expect_error($q$select * from public.log_meal('b1000000-0000-4000-8000-000000000001', '2027-06-01', 'pietus', 'manual',
    '[{"client_id":"c1000000-0000-4000-8000-000000000001","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":120.55}]')$q$, array['PT409']);
  perform test_helpers.expect_error($q$select * from public.log_meal('b1000000-0000-4000-8000-000000000001', '2027-06-01', 'pusryciai', 'manual',
    '[{"client_id":"c1000000-0000-4000-8000-000000000001","reference_food_id":"11111111-0000-4000-8000-0000000000a2","confidence":"verified","grams":120.55}]')$q$, array['PT409']);
  perform test_helpers.expect_error($q$select * from public.log_meal('b1000000-0000-4000-8000-000000000001', '2027-06-01', 'pusryciai', 'manual',
    '[{"client_id":"c1000000-0000-4000-8000-000000000003","name":"Močiutės pyragas","grams":90,"kcal_per100":400}]')$q$, array['PT409']);
  perform test_helpers.expect_error($q$select * from public.log_meal('b1000000-0000-4000-8000-000000000002', '2027-06-01', 'pusryciai', 'manual',
    '[{"client_id":"c1000000-0000-4000-8000-000000000001","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":120.55}]')$q$, array['PT409']);
  -- a conflict in one item undoes the whole call (a new item next to it is not saved)
  perform test_helpers.expect_error($q$select * from public.log_meal('b1000000-0000-4000-8000-000000000003', '2027-06-01', 'pusryciai', 'manual',
    '[{"client_id":"c1000000-0000-4000-8000-0000000000a9","name":"Naujas","grams":10},
      {"client_id":"c1000000-0000-4000-8000-000000000001","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":999}]')$q$, array['PT409']);
  perform test_helpers.ok((select count(*) from public.log_entries where name = 'Naujas') = 0, 'nothing from a failed call is saved');
end $$;

-- B4. A product's later correction is not a "different content": its values are a copy from the time of logging.
reset role;
update public.reference_foods set kcal_per100 = 155, name = 'Bandomasis kiaušinis (pataisytas)' where id = '11111111-0000-4000-8000-0000000000a1';
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-00000000000c","role":"authenticated"}', true);
set local role authenticated;
do $$
declare r public.log_entries;
begin
  select * into r from public.log_meal('b1000000-0000-4000-8000-000000000001', '2027-06-01', 'pusryciai', 'manual',
    '[{"client_id":"c1000000-0000-4000-8000-000000000001","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":120.55}]');
  perform test_helpers.ok(r.kcal_per100 = 150 and r.name = 'Bandomasis kiaušinis', 'the old copy is returned, the product correction does not change old entries');
end $$;

-- B5. A deleted row does not come back when the same call is repeated.
update public.log_entries set deleted_at = now() where client_id = 'c1000000-0000-4000-8000-000000000003';
do $$
declare r public.log_entries;
begin
  select * into r from public.log_meal('b1000000-0000-4000-8000-000000000001', '2027-06-01', 'pusryciai', 'manual',
    '[{"client_id":"c1000000-0000-4000-8000-000000000003","name":"Močiutės pyragas","grams":90,"kcal_per100":330}]');
  perform test_helpers.ok(r.deleted_at is not null, 'the repeat returns the row, still deleted');
  perform test_helpers.ok((select deleted_at from public.log_entries where client_id = 'c1000000-0000-4000-8000-000000000003') is not null, 'and it stays deleted');
  perform test_helpers.ok((select entries from public.day_totals('2027-06-01')) = 2, 'a deleted entry is not counted');
end $$;
update public.log_entries set deleted_at = null where client_id = 'c1000000-0000-4000-8000-000000000003';

-- B6. Undoing the whole meal in one step, and bringing it back.
update public.log_entries set deleted_at = now() where batch_id = 'b1000000-0000-4000-8000-000000000001';
do $$
begin
  perform test_helpers.ok((select count(*) from public.log_entries where batch_id = 'b1000000-0000-4000-8000-000000000001' and deleted_at is null) = 0, 'the whole batch is undone with one statement');
  perform test_helpers.ok((select entries from public.day_totals('2027-06-01')) = 0, 'the day is empty');
end $$;
update public.log_entries set deleted_at = null where batch_id = 'b1000000-0000-4000-8000-000000000001';
do $$
begin
  perform test_helpers.ok((select entries from public.day_totals('2027-06-01')) = 3, 'and the whole batch comes back');
  -- a person cannot move rows to another batch, or write the AI columns afterwards
  perform test_helpers.expect_error($q$update public.log_entries set batch_id = gen_random_uuid()$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.log_entries set ai_model = 'x'$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.log_entries set ai_grams_estimate = 5$q$, array['42501']);
end $$;

-- B7. Rejected input (and nothing is saved).
do $$
declare n_before integer := (select count(*) from public.log_entries);
begin
  -- values sent together with a product id are rejected, not ignored
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":10,"kcal_per100":1}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":10,"name":"Kitas"}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":10,"fat_g_per100":null}]')$q$, array['PT400']);
  -- a product that does not exist; confidence missing / wrong; grams missing; grams and portion together
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000ff","confidence":"verified","grams":10}]')$q$, array['PT404']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","grams":10}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"great","grams":10}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified"}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":10,"portion_id":"33333333-0000-4000-8000-0000000000a1"}]')$q$, array['PT400']);
  -- a portion of another food; a portion for a free food; a count without a portion
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","portion_id":"33333333-0000-4000-8000-0000000000a2"}]')$q$, array['PT404']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10,"portion_id":"33333333-0000-4000-8000-0000000000a2"}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"verified","grams":10,"portion_count":2}]')$q$, array['PT400']);
  -- free food: name and grams are required; impossible numbers are refused by the table's own checks
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","grams":10}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x"}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":0}]')$q$, array['23514']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":30000}]')$q$, array['23514', '22003']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10,"kcal_per100":-5}]')$q$, array['23514']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10,"kcal_per100":9999999}]')$q$, array['23514', '22003']);
  -- the list itself: empty, too long (31), not a list, not objects, unknown field, no/duplicate client_id, bad meal or method
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', (select jsonb_agg(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'x', 'grams', 1)) from generate_series(1, 31)))$q$, array['PT400']);
  perform test_helpers.ok((select count(*) from public.log_meal(gen_random_uuid(), '2027-06-04', 'pietus', 'manual', (select jsonb_agg(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'x', 'grams', 1)) from generate_series(1, 30)))) = 30, 'exactly 30 items are fine');
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '{"a":1}')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[1]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10,"gram":5}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10,"food_id":"c0000000-0000-4000-8000-000000000001"}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"name":"x","grams":10}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10},{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"y","grams":10}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(null, '2027-06-03', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'brunch', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10}]')$q$, array['23514']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-03', 'pietus', 'telepatija', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10}]')$q$, array['23514']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '1900-01-01', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000b1","name":"x","grams":10}]')$q$, array['23514']);
  -- the 30 that were fine above are the only change
  perform test_helpers.ok((select count(*) from public.log_entries) = n_before + 30, 'rejected calls saved nothing');
end $$;

-- B8. A day is optional: today in Europe/Vilnius.
do $$
declare r public.log_entries;
begin
  select * into r from public.log_meal(gen_random_uuid(), null, 'uzkandziai', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000c1","name":"Be dienos","grams":10}]');
  perform test_helpers.ok(r.local_date = public.vilnius_today(), 'no day given = today in Europe/Vilnius');
end $$;

-- B9. AI fields: method "photo", model and the first gram estimate; only for entries that came from an AI.
do $$
declare r public.log_entries;
begin
  select * into r from public.log_meal('b1000000-0000-4000-8000-0000000000a1', '2027-06-05', 'vakariene', 'photo',
    '[{"client_id":"c1000000-0000-4000-8000-0000000000d1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"estimated","grams":140,"ai_grams_estimate":110.55},
      {"client_id":"c1000000-0000-4000-8000-0000000000d2","name":"Nežinomas patiekalas","grams":300,"ai_grams_estimate":250}]',
    'modelio-vardas-1');
  perform test_helpers.ok(r.method = 'photo' and r.ai_model = 'modelio-vardas-1' and r.ai_grams_estimate = 110.6 and r.grams = 140, 'photo entry keeps the model and the first estimate next to the (different) grams');
  -- the person's correction changes grams but not the AI columns (they cannot be written at all)
  update public.log_entries set grams = 160 where client_id = 'c1000000-0000-4000-8000-0000000000d1';
  perform test_helpers.ok((select ai_grams_estimate from public.log_entries where client_id = 'c1000000-0000-4000-8000-0000000000d1') = 110.6, 'a correction leaves the AI estimate alone');
  perform test_helpers.ok((select grams from public.log_entries where client_id = 'c1000000-0000-4000-8000-0000000000d1') = 160, 'grams changed');
  perform test_helpers.ok((select kcal from public.log_entries where client_id = 'c1000000-0000-4000-8000-0000000000d1') = 155 * 160 / 100, 'and the total follows (the product had 155 kcal by then)');
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-05', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000d3","name":"x","grams":10,"ai_grams_estimate":9}]')$q$, array['23514']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-05', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000d3","name":"x","grams":10}]', 'modelis')$q$, array['23514']);
  perform test_helpers.ok((select method from public.log_meal(gen_random_uuid(), '2027-06-05', 'pietus', 'claude', '[{"client_id":"c1000000-0000-4000-8000-0000000000d4","name":"x","grams":10}]', 'modelis')) = 'claude', 'method claude also accepts the AI fields');
end $$;

-- B10. "Kiek suvalgiau": the AI estimate stays the whole visible portion, the eaten share is kept next to it.
do $$
declare r public.log_entries; r2 public.log_entries; d text;
begin
  select * into r from public.log_meal('b1000000-0000-4000-8000-0000000000b1', '2027-06-06', 'pietus', 'photo',
    '[{"client_id":"c1000000-0000-4000-8000-0000000000e1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"estimated","grams":120,"ai_grams_estimate":240,"eaten_fraction":0.5}]',
    'modelio-vardas-1');
  perform test_helpers.ok(r.ai_grams_estimate = 240 and r.ai_eaten_fraction = 0.5 and r.grams = 120, 'the whole-portion estimate, the eaten share and the eaten grams are three separate numbers');
  -- the same call again: the same row, no second entry
  select * into r2 from public.log_meal('b1000000-0000-4000-8000-0000000000b1', '2027-06-06', 'pietus', 'photo',
    '[{"client_id":"c1000000-0000-4000-8000-0000000000e1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"estimated","grams":120,"ai_grams_estimate":240,"eaten_fraction":0.5}]',
    'modelio-vardas-1');
  perform test_helpers.ok(r2.id = r.id, 'a retry with the same share returns the same entry');
  -- another share with the same client id is a different content: conflict
  begin
    perform * from public.log_meal('b1000000-0000-4000-8000-0000000000b1', '2027-06-06', 'pietus', 'photo',
      '[{"client_id":"c1000000-0000-4000-8000-0000000000e1","reference_food_id":"11111111-0000-4000-8000-0000000000a1","confidence":"estimated","grams":120,"ai_grams_estimate":240,"eaten_fraction":0.75}]', 'modelio-vardas-1');
    raise exception 'a different share must not be accepted as the same entry';
  exception when sqlstate 'PT409' then null;
  end;
  -- no share given: stays null (means "all")
  select * into r from public.log_meal(gen_random_uuid(), '2027-06-06', 'pietus', 'photo',
    '[{"client_id":"c1000000-0000-4000-8000-0000000000e2","name":"Be dalies","grams":100,"ai_grams_estimate":100}]', 'modelio-vardas-1');
  perform test_helpers.ok(r.ai_eaten_fraction is null, 'no share sent: null');
  -- bad shares and a share without an AI estimate or without an AI method
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-06', 'pietus', 'photo', '[{"client_id":"c1000000-0000-4000-8000-0000000000e3","name":"x","grams":10,"ai_grams_estimate":20,"eaten_fraction":0}]', 'm')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-06', 'pietus', 'photo', '[{"client_id":"c1000000-0000-4000-8000-0000000000e3","name":"x","grams":10,"ai_grams_estimate":20,"eaten_fraction":1.5}]', 'm')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-06', 'pietus', 'photo', '[{"client_id":"c1000000-0000-4000-8000-0000000000e3","name":"x","grams":10,"ai_grams_estimate":20,"eaten_fraction":0.333}]', 'm')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-06', 'pietus', 'photo', '[{"client_id":"c1000000-0000-4000-8000-0000000000e3","name":"x","grams":10,"eaten_fraction":0.5}]', 'm')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-06', 'pietus', 'manual', '[{"client_id":"c1000000-0000-4000-8000-0000000000e3","name":"x","grams":10,"ai_grams_estimate":20,"eaten_fraction":0.5}]')$q$, array['23514', 'PT400']);
  -- a person's later correction cannot rewrite the share (it is not in the update grants)
  perform test_helpers.expect_error($q$update public.log_entries set ai_eaten_fraction = 1$q$, array['42501']);
end $$;

-- C. Recent and frequent foods ----------------------------------------------------------------------------------------
reset role;
delete from public.log_entries where user_id = 'cccccccc-0000-4000-8000-00000000000c';
insert into public.log_entries (user_id, client_id, local_date, meal, name, reference_food_id, confidence, method, grams, portion_label, portion_count, created_at) values
  ('cccccccc-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000001', public.vilnius_today() - 5, 'pusryciai', 'Bandomasis kiaušinis', '11111111-0000-4000-8000-0000000000a1', 'verified', 'manual', 100, null, null, now() - interval '5 days'),
  ('cccccccc-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000002', public.vilnius_today() - 4, 'pusryciai', 'Bandomasis kiaušinis', '11111111-0000-4000-8000-0000000000a1', 'verified', 'manual', 120, null, null, now() - interval '4 days'),
  ('cccccccc-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000003', public.vilnius_today() - 3, 'pusryciai', 'Bandomasis kiaušinis', '11111111-0000-4000-8000-0000000000a1', 'verified', 'manual', 100, 'bandomasis kiaušinis, didelis', 2, now() - interval '3 days'),
  ('cccccccc-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000004', public.vilnius_today() - 1, 'pietus', 'Bandomoji duona', '11111111-0000-4000-8000-0000000000a2', 'verified', 'manual', 64, 'bandomoji riekė', 2, now() - interval '1 day'),
  -- free text (no product): never listed; a deleted entry: never counted
  ('cccccccc-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000005', public.vilnius_today(), 'pietus', 'Be produkto', null, 'unclear', 'manual', 50, null, null, now()),
  ('cccccccc-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-000000000006', public.vilnius_today(), 'vakariene', 'Bandomoji duona', '11111111-0000-4000-8000-0000000000a2', 'verified', 'manual', 999, null, null, now());
update public.log_entries set deleted_at = now() where client_id = 'c2000000-0000-4000-8000-000000000006';
-- D has one entry of its own: C must never see it and D never C's
insert into public.log_entries (user_id, client_id, local_date, meal, name, reference_food_id, confidence, method, grams, created_at) values
  ('dddddddd-0000-4000-8000-00000000000d', 'd2000000-0000-4000-8000-000000000001', public.vilnius_today(), 'pietus', 'Bandomoji duona', '11111111-0000-4000-8000-0000000000a2', 'verified', 'manual', 777, now());

select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-00000000000c","role":"authenticated"}', true);
set local role authenticated;
do $$
declare r record;
begin
  -- recent: the latest logged first; one row per food; the last amount of the last (not deleted) entry
  perform test_helpers.ok((select count(*) from public.recent_foods()) = 2, 'recent: two foods (free text and other people are not listed)');
  select * into r from public.recent_foods() limit 1;
  perform test_helpers.ok(r.name = 'Bandomoji duona' and r.kind = 'reference' and r.product_id = '11111111-0000-4000-8000-0000000000a2', 'recent: the most recent food is first');
  perform test_helpers.ok(r.last_grams = 64 and r.last_portion_label = 'bandomoji riekė' and r.last_portion_count = 2, 'recent: the deleted 999 g entry is ignored, last amount is the portion');
  perform test_helpers.ok(r.times_logged = 1, 'recent: deleted entries are not counted');
  select * into r from public.recent_foods() offset 1 limit 1;
  perform test_helpers.ok(r.name = 'Bandomasis kiaušinis' and r.last_grams = 100 and r.last_portion_count = 2 and r.times_logged = 3, 'recent: the egg, last amount from its latest entry, logged 3 times');
  -- frequent: most often first
  select * into r from public.frequent_foods(60, 20) limit 1;
  perform test_helpers.ok(r.name = 'Bandomasis kiaušinis' and r.times_logged = 3, 'frequent: most often logged first');
  perform test_helpers.ok((select count(*) from public.frequent_foods(2, 20)) = 1, 'frequent: only the last 2 days (the duona of yesterday)');
  perform test_helpers.ok((select count(*) from public.recent_foods(1)) = 1, 'the limit is respected');
  perform test_helpers.ok((select count(*) from public.recent_foods(0)) = 1 and (select count(*) from public.recent_foods(100000)) = 2, 'limit is kept within 1 to 50');
end $$;

-- D. D sees none of C's data and cannot reuse C's client ids as a way in ------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-4000-8000-00000000000d","role":"authenticated"}', true);
set local role authenticated;
do $$
declare r public.log_entries;
begin
  perform test_helpers.ok((select count(*) from public.recent_foods()) = 1, 'D sees only its own foods');
  perform test_helpers.ok((select last_grams from public.recent_foods() limit 1) = 777, 'with its own amount');
  -- the same client id and batch id as C: no clash and no leak (unique per person)
  select * into r from public.log_meal('b1000000-0000-4000-8000-000000000001', '2027-06-01', 'pusryciai', 'manual',
    '[{"client_id":"c2000000-0000-4000-8000-000000000001","name":"Dienos","grams":5}]');
  perform test_helpers.ok(r.user_id = 'dddddddd-0000-4000-8000-00000000000d' and r.name = 'Dienos', 'D logs under its own name');
  perform test_helpers.ok((select count(*) from public.log_entries where user_id <> 'dddddddd-0000-4000-8000-00000000000d') = 0, 'D sees none of C''s entries');
  -- undoing a batch only touches the caller's rows, even when the batch id equals C's
  update public.log_entries set deleted_at = now() where batch_id = 'b1000000-0000-4000-8000-000000000001';
end $$;
reset role;
do $$
begin
  perform test_helpers.ok((select count(*) from public.log_entries where batch_id = 'b1000000-0000-4000-8000-000000000001' and deleted_at is not null and user_id = 'cccccccc-0000-4000-8000-00000000000c') = 0, 'D''s undo did not touch C''s meal');
end $$;

rollback;
\echo 'log_meal tests: OK'
