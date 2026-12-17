-- Tests of the food and diary model (migration 20261218090000_food_model.sql).
-- Works on Supabase's local database (GitHub Actions) and, with supabase/tests/support/plain-postgres.sql applied
-- first, on a plain Postgres. Everything happens in one transaction that is rolled back at the end.
-- All people, foods and numbers below are made up.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('cccccccc-0000-4000-8000-00000000000c', 'c@example.invalid'),
  ('dddddddd-0000-4000-8000-00000000000d', 'd@example.invalid');

-- Helpers (rolled back with everything else) -----------------------------------------------------
create schema test_helpers;
grant usage on schema test_helpers to anon, authenticated;

create function test_helpers.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'TEST FAILED: %', msg; end if;
end $$;

-- Runs one statement and requires it to fail with one of the given SQLSTATEs
-- (23514 check, 23503 foreign key, 23505 unique, 23502 not null, 42501 no permission / row level security).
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

grant execute on function test_helpers.ok(boolean, text), test_helpers.expect_error(text, text[]) to anon, authenticated;

-- Shared reference data, made by the "import" (here: the superuser) --------------------------------
insert into public.reference_foods (id, source_id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100,
  license, source_url, source_version, import_batch)
values ('11111111-0000-4000-8000-0000000000f1', 'TEST-0002', 'Testinis obuolys', 52, 0.3, 0.2, 14,
  'CC0 1.0', 'https://example.invalid/usda/170000', 'test-2026', '99999999-0000-4000-8000-000000000001');
insert into public.portions (reference_food_id, label, grams)
values ('11111111-0000-4000-8000-0000000000f1', '1 modelio obuolys', 182);
insert into public.off_foods (id, barcode, name, kcal_per100, license, source_url, source_version, import_batch)
values ('22222222-0000-4000-8000-0000000000f1', '4770000000998', 'Testinis jogurtas', 61,
  'ODbL 1.0', 'https://example.invalid/off/4770000000998', 'test-2026', '99999999-0000-4000-8000-000000000002');

-- 1. The diary day in Europe/Vilnius: midnight and the clock changes ------------------------------
do $$
declare t record;
begin
  for t in
    select * from (values
      -- winter (UTC+2)
      ('2027-01-15 21:59:59+00'::timestamptz, date '2027-01-15'),
      ('2027-01-15 22:00:00+00', date '2027-01-16'),
      -- summer (UTC+3)
      ('2027-06-14 20:59:59+00', date '2027-06-14'),
      ('2027-06-14 21:00:00+00', date '2027-06-15'),
      -- spring clock change, Sunday 2027-03-28: 03:00 becomes 04:00 at 01:00 UTC
      ('2027-03-27 21:59:59+00', date '2027-03-27'),
      ('2027-03-27 22:00:00+00', date '2027-03-28'),
      ('2027-03-28 00:59:59+00', date '2027-03-28'),
      ('2027-03-28 01:00:00+00', date '2027-03-28'),
      ('2027-03-28 20:59:59+00', date '2027-03-28'),
      ('2027-03-28 21:00:00+00', date '2027-03-29'),
      -- autumn clock change, Sunday 2027-10-31: 04:00 becomes 03:00 at 01:00 UTC (03:xx happens twice)
      ('2027-10-30 20:59:59+00', date '2027-10-30'),
      ('2027-10-30 21:00:00+00', date '2027-10-31'),
      ('2027-10-31 00:59:59+00', date '2027-10-31'),
      ('2027-10-31 01:00:00+00', date '2027-10-31'),
      ('2027-10-31 21:59:59+00', date '2027-10-31'),
      ('2027-10-31 22:00:00+00', date '2027-11-01')
    ) as v(instant, expected)
  loop
    perform test_helpers.ok(public.vilnius_today(t.instant) = t.expected,
      format('vilnius_today(%s) should be %s but is %s', t.instant, t.expected, public.vilnius_today(t.instant)));
  end loop;
end $$;

-- 2. Person C --------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-00000000000c","role":"authenticated"}', true);
set local role authenticated;

-- Unknown stays NULL, a real 0 stays 0.
insert into public.foods (id, name, kcal_per100, protein_g_per100, sugar_g_per100)
values ('c0000000-0000-4000-8000-000000000001', 'Mano vanduo su mineralais', null, 0, 0);
do $$
begin
  perform test_helpers.ok((select kcal_per100 is null from public.foods where name = 'Mano vanduo su mineralais'), 'unknown kcal must stay NULL');
  perform test_helpers.ok((select fat_g_per100 is null from public.foods where name = 'Mano vanduo su mineralais'), 'unknown fat must stay NULL');
  perform test_helpers.ok((select protein_g_per100 = 0 and protein_g_per100 is not null from public.foods where name = 'Mano vanduo su mineralais'), 'a real 0 protein must stay 0');
  perform test_helpers.ok((select sugar_g_per100 = 0 and sugar_g_per100 is not null from public.foods where name = 'Mano vanduo su mineralais'), 'a real 0 sugar must stay 0');
end $$;

-- Impossible values are refused (negative, too big, contradictions, unknown keys).
do $$
begin
  perform test_helpers.expect_error($q$insert into public.foods (name, kcal_per100) values ('x', -1)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, kcal_per100) values ('x', 5000)$q$, array['23514', '22003']);
  perform test_helpers.expect_error($q$insert into public.foods (name, protein_g_per100) values ('x', -0.1)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, protein_g_per100) values ('x', 150)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, carbs_g_per100, sugar_g_per100) values ('x', 10, 30)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, fat_g_per100, sat_fat_g_per100) values ('x', 5, 20)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, protein_g_per100, fat_g_per100, carbs_g_per100) values ('x', 50, 40, 30)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name) values ('')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name) values ('   ')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, barcode) values ('x', 'abc')$q$, array['23514']);
  -- extra nutrients: only listed keys, numbers within limits, null = unknown
  perform test_helpers.expect_error($q$insert into public.foods (name, extra_nutrients) values ('x', '{"nezinomas_raktas": 1}')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, extra_nutrients) values ('x', '{"vitamin_c_mg": -1}')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, extra_nutrients) values ('x', '{"vitamin_c_mg": 99999}')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, extra_nutrients) values ('x', '{"vitamin_c_mg": "daug"}')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, extra_nutrients) values ('x', '[]')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, extra_nutrients) values ('x', '{"vitamin_c": 5}')$q$, array['23514']); -- unit missing in the name
end $$;
insert into public.foods (id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, extra_nutrients)
values ('c0000000-0000-4000-8000-000000000002', 'Mano apelsinų sultys', 45, 0.7, 0.2, 10, '{"vitamin_c_mg": 50, "calcium_mg": null, "iron_mg": 0}');
do $$
begin
  perform test_helpers.ok((select extra_nutrients -> 'iron_mg' = '0'::jsonb from public.foods where name = 'Mano apelsinų sultys'), 'extra 0 must stay 0');
  perform test_helpers.ok((select extra_nutrients -> 'calcium_mg' = 'null'::jsonb from public.foods where name = 'Mano apelsinų sultys'), 'extra null must stay null');
end $$;

-- Every key of the list is accepted (the app has the same list).
do $$
declare k text;
begin
  for k in select jsonb_object_keys(public.extra_nutrient_limits()) loop
    perform test_helpers.ok(public.valid_extra_nutrients(jsonb_build_object(k, 1)), 'key not accepted: ' || k);
    perform test_helpers.ok(not public.valid_extra_nutrients(jsonb_build_object(k, (public.extra_nutrient_limits() ->> k)::numeric + 1)), 'limit not enforced: ' || k);
  end loop;
end $$;

-- Cannot create rows for someone else.
do $$
begin
  perform test_helpers.expect_error($q$insert into public.foods (user_id, name) values ('dddddddd-0000-4000-8000-00000000000d', 'x')$q$, array['42501']);
  perform test_helpers.expect_error($q$insert into public.log_entries (user_id, client_id, meal, name, confidence, method)
    values ('dddddddd-0000-4000-8000-00000000000d', gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual')$q$, array['42501']);
end $$;

-- 2a. Diary entry: only "about 650 kcal" is known, no grams.
insert into public.log_entries (id, client_id, local_date, meal, name, confidence, method, kcal)
values ('c1000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', '2027-02-02', 'pietus', 'Restorano pietūs', 'estimated', 'manual', 650);
do $$
declare e public.log_entries;
begin
  select * into e from public.log_entries where id = 'c1000000-0000-4000-8000-000000000001';
  perform test_helpers.ok(e.kcal = 650, 'known 650 kcal must be stored');
  perform test_helpers.ok(e.grams is null, 'unknown grams must be NULL');
  perform test_helpers.ok(e.kcal_per100 is null, 'unknown kcal per 100 g must be NULL');
  perform test_helpers.ok(e.protein_g is null and e.fat_g is null and e.carbs_g is null, 'unknown values must be NULL, not 0');
  perform test_helpers.ok(e.eaten_at is null, 'unknown time must be NULL');
end $$;

-- 2b. Grams and values per 100 g known: the database computes the whole-portion values (one formula).
insert into public.log_entries (id, client_id, local_date, meal, name, confidence, method, grams,
  kcal_per100, protein_g_per100, fiber_g_per100, kcal, fiber_g)
values ('c1000000-0000-4000-8000-000000000002', 'c2000000-0000-4000-8000-000000000002', '2027-02-02', 'pusryciai',
  'Avižinė košė', 'verified', 'manual', 200, 52.5, 0.3, null,
  999 /* wrong, will be replaced */, 3 /* kept: nothing to compute it from */);
do $$
declare e public.log_entries;
begin
  select * into e from public.log_entries where id = 'c1000000-0000-4000-8000-000000000002';
  perform test_helpers.ok(e.kcal = 105.00, 'kcal must be computed: 200 g x 52.5 / 100 = 105, got ' || e.kcal);
  perform test_helpers.ok(e.protein_g = 0.60, 'protein must be computed, got ' || e.protein_g);
  perform test_helpers.ok(e.fiber_g = 3, 'a known total without a per-100 g value is kept');
  perform test_helpers.ok(e.fat_g is null, 'fat stays unknown');
  perform test_helpers.ok(e.local_date = date '2027-02-02', 'chosen day is kept');
end $$;

-- The formula is exact, nothing is rounded for storage: the same cases as in the app test
-- (src/__tests__/entry-totals.test.ts).
do $$
begin
  perform test_helpers.ok(public.scale_per_100g(12.5, 33.3) = 4.1625, '12.5 per 100 g x 33.3 g');
  perform test_helpers.ok(public.scale_per_100g(0.5, 1.0) = 0.005, '0.5 x 1 g');
  perform test_helpers.ok(public.scale_per_100g(0.5, 10.1) = 0.0505, '0.5 x 10.1 g');
  perform test_helpers.ok(public.scale_per_100g(0.04, 100) = 0.04, '0.04 salt per 100 g in 100 g');
  perform test_helpers.ok(public.scale_per_100g(0.13, 100) = 0.13, '0.13 per 100 g in 100 g');
  perform test_helpers.ok(public.scale_per_100g(0.004, 100) = 0.004, '0.004 per 100 g in 100 g');
  perform test_helpers.ok(public.scale_per_100g(0.004, 5) = 0.0002, 'a very small amount is exact, not 0');
  perform test_helpers.ok(public.scale_per_100g(0.001, 0.1) = 0.000001, 'the smallest case');
  perform test_helpers.ok(public.scale_per_100g(8.5, 33.3) = 2.8305, '8.5 x 33.3 g');
  perform test_helpers.ok(public.scale_per_100g(null, 100) is null, 'unknown stays unknown');
  perform test_helpers.ok(public.scale_per_100g(100, null) is null, 'unknown grams stay unknown');
  perform test_helpers.ok(public.scale_per_100g(0, 250) = 0, 'a real 0 stays 0');
  perform test_helpers.ok(public.scale_per_100g(999.9, 20000) = 199980, 'large values');
end $$;

-- Small values per 100 g are kept with 3 decimals (salt 0.04 used to become 0.0, 0.13 became 0.1).
insert into public.foods (id, name, salt_g_per100, protein_g_per100, fat_g_per100, kcal_per100)
values ('c0000000-0000-4000-8000-000000000004', 'Mažos vertės', 0.04, 0.13, 0.004, 52.46);
do $$
declare f public.foods;
begin
  select * into f from public.foods where id = 'c0000000-0000-4000-8000-000000000004';
  perform test_helpers.ok(f.salt_g_per100 = 0.04, 'salt 0.04 must stay 0.04, got ' || f.salt_g_per100);
  perform test_helpers.ok(f.protein_g_per100 = 0.13, 'protein 0.13 must stay 0.13, got ' || f.protein_g_per100);
  perform test_helpers.ok(f.fat_g_per100 = 0.004, 'fat 0.004 must stay 0.004, got ' || f.fat_g_per100);
  perform test_helpers.ok(f.kcal_per100 = 52.5, 'kcal keeps one decimal (52.46 -> 52.5), got ' || f.kcal_per100);
end $$;
insert into public.log_entries (id, client_id, local_date, meal, name, confidence, method, grams, salt_g_per100, protein_g_per100, fat_g_per100)
values ('c1000000-0000-4000-8000-000000000007', 'c2000000-0000-4000-8000-000000000007', '2027-02-03', 'pietus', 'Mažas kiekis', 'verified', 'manual', 5, 0.04, 0.13, 0.004);
do $$
declare e public.log_entries;
begin
  select * into e from public.log_entries where id = 'c1000000-0000-4000-8000-000000000007';
  perform test_helpers.ok(e.salt_g = 0.002, '5 g of 0.04 per 100 g = 0.002, got ' || e.salt_g);
  perform test_helpers.ok(e.protein_g = 0.0065, '5 g of 0.13 per 100 g = 0.0065, got ' || e.protein_g);
  perform test_helpers.ok(e.fat_g = 0.0002, '5 g of 0.004 per 100 g = 0.0002 (not 0), got ' || e.fat_g);
  perform test_helpers.ok((select fat_g from public.day_totals('2027-02-03')) = 0.0002, 'the day sum keeps the tiny amount');
end $$;

-- 2b-2. What happens to the stored whole-portion values when an entry is CHANGED (the same cases as
-- supabase/tests/fixtures/totals-changes.json, which also runs in the app and through the API).
insert into public.log_entries (id, client_id, local_date, meal, name, confidence, method, grams, kcal_per100)
values ('c1000000-0000-4000-8000-000000000008', 'c2000000-0000-4000-8000-000000000008', '2027-02-04', 'pietus', 'Keičiamas', 'verified', 'manual', 200, 150);
do $$
begin
  perform test_helpers.ok((select kcal from public.log_entries where id = 'c1000000-0000-4000-8000-000000000008') = 300, 'computed 300');
end $$;
-- (a) the value per 100 g becomes unknown: the computed 300 must not stay
update public.log_entries set kcal_per100 = null where id = 'c1000000-0000-4000-8000-000000000008';
do $$
begin
  perform test_helpers.ok((select kcal is null from public.log_entries where id = 'c1000000-0000-4000-8000-000000000008'), 'computed sum must become NULL when its basis becomes unknown');
  perform test_helpers.ok((select kcal_per100 is null and grams = 200 from public.log_entries where id = 'c1000000-0000-4000-8000-000000000008'), 'the rest is unchanged');
end $$;
-- (b) back to known: computed again
update public.log_entries set kcal_per100 = 150 where id = 'c1000000-0000-4000-8000-000000000008';
do $$ begin perform test_helpers.ok((select kcal = 300 from public.log_entries where id = 'c1000000-0000-4000-8000-000000000008'), 'computed again'); end $$;
-- (c) basis becomes unknown AND the same change gives a new typed sum: the typed sum is kept
update public.log_entries set kcal_per100 = null, kcal = 320 where id = 'c1000000-0000-4000-8000-000000000008';
do $$ begin perform test_helpers.ok((select kcal = 320 from public.log_entries where id = 'c1000000-0000-4000-8000-000000000008'), 'a new typed sum given with the change is kept'); end $$;
-- (d) a typed sum survives unrelated changes and a basis that is still incomplete
update public.log_entries set note = 'x' where id = 'c1000000-0000-4000-8000-000000000008';
update public.log_entries set grams = null where id = 'c1000000-0000-4000-8000-000000000008';
update public.log_entries set kcal_per100 = 100 where id = 'c1000000-0000-4000-8000-000000000008';
do $$ begin perform test_helpers.ok((select kcal = 320 from public.log_entries where id = 'c1000000-0000-4000-8000-000000000008'), 'a typed sum stays while the basis is incomplete'); end $$;
-- (e) null becomes grams while the value per 100 g is known: the formula wins over the typed sum
update public.log_entries set grams = 200 where id = 'c1000000-0000-4000-8000-000000000008';
do $$ begin perform test_helpers.ok((select kcal = 200 from public.log_entries where id = 'c1000000-0000-4000-8000-000000000008'), 'grams become known: computed 200 g x 100 = 200 replaces the typed 320'); end $$;
-- (f) grams become unknown again: the computed sum becomes unknown
update public.log_entries set grams = null where id = 'c1000000-0000-4000-8000-000000000008';
do $$ begin perform test_helpers.ok((select kcal is null from public.log_entries where id = 'c1000000-0000-4000-8000-000000000008'), 'grams become unknown: the computed sum becomes NULL'); end $$;
-- (g) typed sums are separate per value: kcal computed, protein typed
insert into public.log_entries (id, client_id, local_date, meal, name, confidence, method, grams, kcal_per100, protein_g)
values ('c1000000-0000-4000-8000-000000000009', 'c2000000-0000-4000-8000-000000000009', '2027-02-04', 'pietus', 'Atskiros vertės', 'verified', 'manual', 100, 100, 5);
update public.log_entries set grams = null, kcal_per100 = null where id = 'c1000000-0000-4000-8000-000000000009';
do $$
declare e public.log_entries;
begin
  select * into e from public.log_entries where id = 'c1000000-0000-4000-8000-000000000009';
  perform test_helpers.ok(e.kcal is null and e.protein_g = 5, 'kcal was computed (now unknown), protein was typed (kept)');
end $$;
-- (h) the typed "650 kcal, no grams" entry from 2a survives a change of its name
update public.log_entries set name = 'Restorano pietūs (pataisyta)' where id = 'c1000000-0000-4000-8000-000000000001';
do $$ begin perform test_helpers.ok((select kcal = 650 from public.log_entries where id = 'c1000000-0000-4000-8000-000000000001'), 'typed 650 kcal survives'); end $$;
update public.log_entries set name = 'Restorano pietūs' where id = 'c1000000-0000-4000-8000-000000000001';

-- The restore switch: the API roles cannot use it, the restoring (database owner) role can.
set local eatntrain.restore = 'on';
insert into public.log_entries (id, client_id, local_date, meal, name, confidence, method, grams, kcal_per100, kcal)
values ('c1000000-0000-4000-8000-00000000000a', 'c2000000-0000-4000-8000-00000000000a', '2027-02-05', 'pietus', 'Bandymas apeiti', 'verified', 'manual', 100, 50, 123);
do $$
begin
  perform test_helpers.ok((select kcal = 50 from public.log_entries where id = 'c1000000-0000-4000-8000-00000000000a'), 'the API role must not be able to switch the formula off');
end $$;
reset role;
insert into public.log_entries (id, user_id, client_id, local_date, meal, name, confidence, method, grams, kcal_per100, kcal)
values ('c1000000-0000-4000-8000-00000000000b', 'cccccccc-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-00000000000b', '2027-02-05', 'pietus', 'Atkūrimas', 'verified', 'manual', 100, 50, 123);
do $$
begin
  perform test_helpers.ok((select kcal = 123 from public.log_entries where id = 'c1000000-0000-4000-8000-00000000000b'), 'a restore puts the old row back exactly as it was (no recalculation)');
end $$;
set local eatntrain.restore = 'off';
insert into public.log_entries (id, user_id, client_id, local_date, meal, name, confidence, method, grams, kcal_per100, kcal)
values ('c1000000-0000-4000-8000-00000000000c', 'cccccccc-0000-4000-8000-00000000000c', 'c2000000-0000-4000-8000-00000000000c', '2027-02-05', 'pietus', 'Įprastas', 'verified', 'manual', 100, 50, 123);
do $$
begin
  perform test_helpers.ok((select kcal = 50 from public.log_entries where id = 'c1000000-0000-4000-8000-00000000000c'), 'without the switch the formula runs for every role');
end $$;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-00000000000c","role":"authenticated"}', true);
set local role authenticated;

-- 2c. A 00:30 snack belongs to the day the person chose (yesterday), not to the day of the clock.
insert into public.log_entries (id, client_id, local_date, eaten_at, meal, name, confidence, method, grams, kcal_per100)
values ('c1000000-0000-4000-8000-000000000003', 'c2000000-0000-4000-8000-000000000003', '2027-06-14',
  '2027-06-15 00:30:00+03', 'uzkandziai', 'Naktinis sumuštinis', 'verified', 'manual', 100, 250);
-- An entry without any time, and one without a chosen day (then: today in Vilnius).
insert into public.log_entries (id, client_id, meal, name, confidence, method)
values ('c1000000-0000-4000-8000-000000000004', 'c2000000-0000-4000-8000-000000000004', 'vakariene', 'Be dienos ir laiko', 'unclear', 'manual');
do $$
begin
  perform test_helpers.ok((select local_date from public.log_entries where id = 'c1000000-0000-4000-8000-000000000003') = date '2027-06-14',
    'the 00:30 snack stays on the chosen (previous) day');
  perform test_helpers.ok((select eaten_at from public.log_entries where id = 'c1000000-0000-4000-8000-000000000003') = '2027-06-14 21:30:00+00'::timestamptz,
    'time is stored as UTC');
  perform test_helpers.ok((select entries from public.day_totals('2027-06-14')) = 1, 'the snack is in the previous day');
  perform test_helpers.ok((select entries from public.day_totals('2027-06-15')) = 0, 'and not in the day of the clock');
  perform test_helpers.ok((select kcal from public.day_totals('2027-06-14')) = 250, 'its 250 kcal are counted on the previous day');
  perform test_helpers.ok((select eaten_at is null from public.log_entries where id = 'c1000000-0000-4000-8000-000000000004'), 'no time = NULL');
  perform test_helpers.ok((select local_date from public.log_entries where id = 'c1000000-0000-4000-8000-000000000004') = public.vilnius_today(), 'default day is today in Vilnius');
end $$;

-- 2d. Day sums with partly unknown data.
do $$
declare t record;
begin
  select * into t from public.day_totals('2027-02-02');
  perform test_helpers.ok(t.entries = 2, 'two entries that day');
  perform test_helpers.ok(t.kcal = 755 and t.kcal_known = 2, '650 + 105 kcal, both known, got ' || t.kcal);
  perform test_helpers.ok(t.protein_g = 0.60 and t.protein_g_known = 1, 'protein known in only one of two entries');
  perform test_helpers.ok(t.fiber_g = 3 and t.fiber_g_known = 1, 'fiber');
  perform test_helpers.ok(t.fat_g is null and t.fat_g_known = 0, 'nothing knows fat: the sum is NULL, not 0');
  perform test_helpers.ok(t.salt_g is null and t.salt_g_known = 0, 'nothing knows salt: the sum is NULL, not 0');
  select * into t from public.day_totals('2030-01-01');
  perform test_helpers.ok(t.entries = 0 and t.kcal is null and t.kcal_known = 0, 'an empty day: no entries, unknown (not 0) sums');
end $$;

-- 2e. Sending the same thing twice makes no duplicate.
do $$
begin
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method)
    values ('c2000000-0000-4000-8000-000000000001', 'pietus', 'dublikatas', 'unclear', 'manual')$q$, array['23505']);
end $$;
insert into public.log_entries (client_id, local_date, meal, name, confidence, method)
values ('c2000000-0000-4000-8000-000000000001', '2027-02-02', 'pietus', 'dublikatas', 'unclear', 'manual')
on conflict (user_id, client_id) do nothing;
do $$
begin
  perform test_helpers.ok((select count(*) from public.log_entries where client_id = 'c2000000-0000-4000-8000-000000000001') = 1, 'one row after a repeated submit');
  perform test_helpers.ok((select name from public.log_entries where client_id = 'c2000000-0000-4000-8000-000000000001') = 'Restorano pietūs', 'the original row is untouched');
end $$;

-- 2f. Invalid entries are refused.
do $$
begin
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method) values (gen_random_uuid(), 'brunch', 'x', 'unclear', 'manual')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method) values (gen_random_uuid(), 'pietus', 'x', 'maybe', 'manual')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'telepathy')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method) values (gen_random_uuid(), 'pietus', '', 'unclear', 'manual')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, grams) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', 0)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, grams) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', -5)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, grams) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', 50000)$q$, array['23514', '22003']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, kcal) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', -1)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, kcal) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', 99999)$q$, array['23514', '22003']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, kcal_per100) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', 5000)$q$, array['23514', '22003']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, local_date) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', '1999-12-31')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, local_date) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', null)$q$, array['23502']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, food_id, reference_food_id) values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', 'c0000000-0000-4000-8000-000000000001', '11111111-0000-4000-8000-0000000000f1')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, method, confidence) values (gen_random_uuid(), 'pietus', 'x', 'manual', null)$q$, array['23502']);
end $$;

-- 2g. History does not change when a food is fixed or deleted: the entry keeps its own copy.
insert into public.foods (id, name, kcal_per100, protein_g_per100) values ('c0000000-0000-4000-8000-000000000003', 'Mano sūris', 300, 25);
insert into public.log_entries (id, client_id, local_date, meal, name, confidence, method, food_id, grams, kcal_per100, protein_g_per100)
values ('c1000000-0000-4000-8000-000000000005', 'c2000000-0000-4000-8000-000000000005', '2027-03-03', 'pietus', 'Mano sūris',
        'verified', 'manual', 'c0000000-0000-4000-8000-000000000003', 50, 300, 25);
update public.foods set kcal_per100 = 999.9, name = 'Pakeistas pavadinimas', protein_g_per100 = null
  where id = 'c0000000-0000-4000-8000-000000000003';
do $$
declare e public.log_entries;
begin
  select * into e from public.log_entries where id = 'c1000000-0000-4000-8000-000000000005';
  perform test_helpers.ok(e.kcal = 150 and e.kcal_per100 = 300 and e.protein_g = 12.5 and e.protein_g_per100 = 25 and e.name = 'Mano sūris',
    'a fixed food must not change old entries');
end $$;
update public.foods set deleted_at = now() where id = 'c0000000-0000-4000-8000-000000000003';
do $$
declare e public.log_entries;
begin
  select * into e from public.log_entries where id = 'c1000000-0000-4000-8000-000000000005';
  perform test_helpers.ok(e.kcal = 150 and e.protein_g = 12.5 and e.name = 'Mano sūris' and e.food_id is not null and e.deleted_at is null,
    'a deleted (marked) food must not change or hide old entries');
  perform test_helpers.ok((select kcal from public.day_totals('2027-03-03')) = 150, 'day sum still counts the entry');
  -- the app cannot really delete anything
  perform test_helpers.expect_error($q$delete from public.foods where id = 'c0000000-0000-4000-8000-000000000003'$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.log_entries where id = 'c1000000-0000-4000-8000-000000000005'$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.recipes$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.portions$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.recipe_items$q$, array['42501']);
end $$;

-- 2h. Delete and "Undo" (marks only), twice in a row is harmless.
update public.log_entries set deleted_at = now() where id = 'c1000000-0000-4000-8000-000000000005';
update public.log_entries set deleted_at = now() where id = 'c1000000-0000-4000-8000-000000000005';
do $$
begin
  perform test_helpers.ok((select entries from public.day_totals('2027-03-03')) = 0, 'a deleted entry is not counted');
  perform test_helpers.ok((select kcal from public.day_totals('2027-03-03')) is null, 'and the sum is unknown, not 0');
end $$;
update public.log_entries set deleted_at = null where id = 'c1000000-0000-4000-8000-000000000005';
update public.log_entries set deleted_at = null where id = 'c1000000-0000-4000-8000-000000000005';
do $$
begin
  perform test_helpers.ok((select entries from public.day_totals('2027-03-03')) = 1, 'Undo brings the entry back');
  perform test_helpers.ok((select kcal from public.day_totals('2027-03-03')) = 150, 'with the same values');
  -- identity and ownership cannot be rewritten
  perform test_helpers.expect_error($q$update public.log_entries set user_id = 'dddddddd-0000-4000-8000-00000000000d'$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.log_entries set client_id = gen_random_uuid()$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.foods set user_id = 'dddddddd-0000-4000-8000-00000000000d'$q$, array['42501']);
end $$;

-- 2i. Portions, recipes.
insert into public.portions (id, food_id, label, grams) values ('c3000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', '1 stiklinė', 250);
do $$
begin
  perform test_helpers.ok((select count(*) from public.portions where label = '1 stiklinė') = 1, 'own portion is readable');
  perform test_helpers.ok((select count(*) from public.portions where label = '1 modelio obuolys') = 1, 'shared USDA portion is readable');
  perform test_helpers.expect_error($q$insert into public.portions (food_id, label, grams) values ('c0000000-0000-4000-8000-000000000002', 'x', 0)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.portions (reference_food_id, label, grams) values ('11111111-0000-4000-8000-0000000000f1', 'mano', 10)$q$, array['42501', '23514']);
  perform test_helpers.expect_error($q$insert into public.portions (label, grams) values ('niekieno', 10)$q$, array['42501', '23514']);
end $$;

insert into public.recipes (id, name, servings, final_weight_g) values ('c4000000-0000-4000-8000-000000000001', 'Mano sriuba', 4, 1200);
insert into public.recipe_items (recipe_id, food_id, grams) values ('c4000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 300); -- uses the food marked as deleted
insert into public.recipe_items (recipe_id, reference_food_id, grams) values ('c4000000-0000-4000-8000-000000000001', '11111111-0000-4000-8000-0000000000f1', 200);
insert into public.recipe_items (recipe_id, off_food_id, grams) values ('c4000000-0000-4000-8000-000000000001', '22222222-0000-4000-8000-0000000000f1', 100);
do $$
begin
  perform test_helpers.ok((select count(*) from public.recipe_items) = 3, 'the recipe keeps working although one food is marked as deleted');
  perform test_helpers.expect_error($q$insert into public.recipes (name, servings) values ('x', 0)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.recipe_items (recipe_id, grams) values ('c4000000-0000-4000-8000-000000000001', 10)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.recipe_items (recipe_id, food_id, reference_food_id, grams) values ('c4000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', '11111111-0000-4000-8000-0000000000f1', 10)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.recipe_items (recipe_id, food_id, grams) values ('c4000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003', 0)$q$, array['23514']);
end $$;
-- Changing the recipe later does not change an entry that was made from it.
insert into public.log_entries (id, client_id, local_date, meal, name, confidence, method, recipe_id, grams, kcal_per100)
values ('c1000000-0000-4000-8000-000000000006', 'c2000000-0000-4000-8000-000000000006', '2027-04-04', 'vakariene', 'Mano sriuba', 'estimated', 'manual',
        'c4000000-0000-4000-8000-000000000001', 400, 80);
update public.recipes set name = 'Kita sriuba', servings = 8, final_weight_g = 5000, deleted_at = now() where id = 'c4000000-0000-4000-8000-000000000001';
update public.recipe_items set grams = 1, deleted_at = now() where recipe_id = 'c4000000-0000-4000-8000-000000000001';
do $$
begin
  perform test_helpers.ok((select kcal = 320 and name = 'Mano sriuba' from public.log_entries where id = 'c1000000-0000-4000-8000-000000000006'),
    'an entry made from a recipe keeps its own values when the recipe changes');
end $$;

-- Reference foods: readable, never writable through the API.
do $$
begin
  perform test_helpers.ok((select count(*) from public.reference_foods where id = '11111111-0000-4000-8000-0000000000f1') = 1, 'USDA food is readable');
  perform test_helpers.ok((select count(*) from public.off_foods where id = '22222222-0000-4000-8000-0000000000f1') = 1, 'Open Food Facts food is readable');
  perform test_helpers.expect_error($q$insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch) values ('1', 'x', 'CC0', 'u', 'v', gen_random_uuid())$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.reference_foods set name = 'hacked'$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.reference_foods$q$, array['42501']);
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, license, source_url, source_version, import_batch) values ('4770000000024', 'x', 'ODbL 1.0', 'u', 'v', gen_random_uuid())$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.off_foods set name = 'hacked'$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.off_foods$q$, array['42501']);
end $$;

-- 3. Person D ------------------------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-4000-8000-00000000000d","role":"authenticated"}', true);
set local role authenticated;

insert into public.foods (id, name, kcal_per100) values ('d0000000-0000-4000-8000-000000000001', 'D produktas', 100);
insert into public.recipes (id, name, servings) values ('d4000000-0000-4000-8000-000000000001', 'D receptas', 1);

do $$
declare n integer;
begin
  -- D sees nothing of C's own data, but does see the shared reference foods and portions.
  perform test_helpers.ok((select count(*) from public.foods) = 1, 'D sees only their own food');
  perform test_helpers.ok((select count(*) from public.log_entries) = 0, 'D sees none of the diary of C');
  perform test_helpers.ok((select count(*) from public.recipes) = 1 and (select count(*) from public.recipe_items) = 0, 'D sees none of the recipes of C');
  perform test_helpers.ok((select count(*) from public.portions where user_id is not null) = 0, 'D sees none of the own portions of C');
  perform test_helpers.ok((select count(*) from public.portions where label = '1 modelio obuolys') = 1, 'D does see the shared USDA portion');
  perform test_helpers.ok((select count(*) from public.reference_foods where id = '11111111-0000-4000-8000-0000000000f1') = 1 and (select count(*) from public.off_foods where id = '22222222-0000-4000-8000-0000000000f1') = 1, 'D sees the shared foods');
  perform test_helpers.ok((select entries from public.day_totals('2027-02-02')) = 0, 'day sums of D do not include C');
  perform test_helpers.ok((select kcal from public.day_totals('2027-02-02')) is null, 'and are unknown, not 0');

  -- D cannot change or soft-delete C's rows (the update simply finds nothing).
  update public.log_entries set deleted_at = now() where id = 'c1000000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  perform test_helpers.ok(n = 0, 'D cannot touch the diary of C');
  update public.foods set name = 'hacked' where id = 'c0000000-0000-4000-8000-000000000002';
  get diagnostics n = row_count;
  perform test_helpers.ok(n = 0, 'D cannot touch the foods of C');

  -- D cannot link anything to C's food, recipe or portion's food.
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, food_id)
    values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', 'c0000000-0000-4000-8000-000000000002')$q$, array['23503']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, recipe_id)
    values (gen_random_uuid(), 'pietus', 'x', 'unclear', 'manual', 'c4000000-0000-4000-8000-000000000001')$q$, array['23503']);
  perform test_helpers.expect_error($q$insert into public.portions (food_id, label, grams) values ('c0000000-0000-4000-8000-000000000002', 'svetima', 10)$q$, array['23503']);
  perform test_helpers.expect_error($q$insert into public.recipe_items (recipe_id, food_id, grams) values ('d4000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', 10)$q$, array['23503']);
  perform test_helpers.expect_error($q$insert into public.recipe_items (recipe_id, food_id, grams) values ('c4000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 10)$q$, array['23503']);
end $$;
-- Same client_id as C's is no problem for D (the duplicate rule is per person).
insert into public.log_entries (client_id, local_date, meal, name, confidence, method)
values ('c2000000-0000-4000-8000-000000000001', '2027-02-02', 'pietus', 'D įrašas', 'unclear', 'manual');
do $$
begin
  perform test_helpers.ok((select count(*) from public.log_entries) = 1, 'D has one entry of their own');
end $$;

-- 4. A visitor who is not signed in gets nothing -------------------------------------------------------
reset role;
set local role anon;
do $$
declare t text;
begin
  foreach t in array array['foods', 'portions', 'recipes', 'recipe_items', 'log_entries', 'reference_foods', 'off_foods'] loop
    perform test_helpers.expect_error(format('select count(*) from public.%I', t), array['42501']);
    perform test_helpers.expect_error(format('insert into public.%I default values', t), array['42501']);
  end loop;
  perform test_helpers.expect_error($q$select * from public.day_totals('2027-02-02')$q$, array['42501']);
end $$;
reset role;

-- 5. Every public table has row level security (also catches future tables) ----------------------------
do $$
declare missing text;
begin
  select string_agg(c.relname, ', ') into missing
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if missing is not null then raise exception 'RLS is off for: %', missing; end if;
end $$;

-- 6. Reference foods must carry their source and licence (checked as the importer, i.e. the superuser).
do $$
begin
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, source_url, source_version, import_batch) values ('4770000000031', 'x', 'u', 'v', gen_random_uuid())$q$, array['23502']);
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, license, source_url, source_version, import_batch) values ('4770000000031', 'x', '  ', 'u', 'v', gen_random_uuid())$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, license, source_url, source_version, import_batch) values ('12', 'x', 'ODbL 1.0', 'u', 'v', gen_random_uuid())$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, license, source_url, source_version, import_batch, source) values ('4770000000031', 'x', 'ODbL 1.0', 'u', 'v', gen_random_uuid(), 'usda')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.reference_foods (source_id, name, source_url, source_version, import_batch) values ('7', 'x', 'u', 'v', gen_random_uuid())$q$, array['23502']);
  perform test_helpers.expect_error($q$insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch, source) values ('7', 'x', 'CC0', 'u', 'v', gen_random_uuid(), 'off')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, license, source_url, source_version, import_batch, kcal_per100) values ('4770000000031', 'x', 'ODbL 1.0', 'u', 'v', gen_random_uuid(), -5)$q$, array['23514']);
end $$;

rollback;
\echo 'Model tests: OK'
