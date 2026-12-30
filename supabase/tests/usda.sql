-- Tests of the USDA reference foods (migrations 20261219090000_usda_reference_schema.sql and
-- 20261219090100_usda_reference_data_1.sql). Same runners as model.sql; one transaction, rolled back at the end.
-- (The values themselves are compared with data/usda/foods.csv in supabase/tests/usda.test.mjs.)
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
grant execute on function test_helpers.ok(boolean, text), test_helpers.expect_error(text, text[]) to anon, authenticated;

insert into auth.users (id, email) values ('cccccccc-0000-4000-8000-00000000000c', 'c@example.invalid');

-- 1. The batch is there, once. Running the data migration AGAIN changes nothing and makes no duplicates. ----------
create temp table before_rerun as
  select count(*) as n, md5(string_agg(f::text, E'\n' order by f.source_id)) as h
  from public.reference_foods f where import_batch = '5d1a0000-0000-4000-8000-000000000001';
grant select on before_rerun to authenticated;
create temp table portions_before_rerun as
  select count(*) as n, md5(string_agg(p::text, E'\n' order by p.reference_food_id, p.label)) as h
  from public.portions p where p.user_id is null and p.reference_food_id in (select id from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001');
grant select on portions_before_rerun to authenticated;

do $$
begin
  perform test_helpers.ok((select n from before_rerun) >= 70, 'the USDA batch is loaded');
  perform test_helpers.ok((select count(*) from public.reference_foods where source = 'usda') = (select count(distinct source_id) from public.reference_foods where source = 'usda'), 'one row per USDA food');
end $$;

\ir ../migrations/20261219090100_usda_reference_data_1.sql
\ir ../migrations/20261220090100_usda_reference_data_portions.sql

do $$
begin
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001') = (select n from before_rerun),
    'a repeated import makes no duplicates');
  perform test_helpers.ok((select md5(string_agg(f::text, E'\n' order by f.source_id)) from public.reference_foods f where import_batch = '5d1a0000-0000-4000-8000-000000000001') = (select h from before_rerun),
    'a repeated import gives exactly the same rows');
  -- the shared USDA portions are loaded, and loading them again changes nothing (not even updated_at)
  perform test_helpers.ok((select n from portions_before_rerun) >= 15, 'the shared USDA portions are loaded');
  perform test_helpers.ok((select count(*) from public.portions p where p.user_id is null and p.reference_food_id in (select id from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001')) = (select n from portions_before_rerun), 'a repeated portion import makes no duplicates');
  perform test_helpers.ok((select md5(string_agg(p::text, E'\n' order by p.reference_food_id, p.label)) from public.portions p where p.user_id is null and p.reference_food_id in (select id from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001')) = (select h from portions_before_rerun), 'a repeated portion import gives exactly the same rows');
  perform test_helpers.ok((select grams from public.portions p join public.reference_foods f on f.id = p.reference_food_id where f.name = 'Duona, viso grūdo (kvietinė)' and p.label = 'duonos riekė') = 32, 'a bread slice is 32 g (USDA)');
  -- source, licence, version and a link are on every imported row
  perform test_helpers.ok(not exists (select 1 from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001'
    and (source <> 'usda' or license !~ 'CC0' or source_version !~ '^(SR Legacy|Foundation) ' or source_url !~ '^https://fdc.nal.usda.gov/food-details/')), 'source, licence and version on every row');
  -- the notes are shown in the app: no internal words
  perform test_helpers.ok(not exists (select 1 from public.reference_foods where note ~* '(abejoju|nežinau|savinink|null|usda)'), 'notes have no internal words');
  perform test_helpers.ok(not exists (select 1 from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001' and name = 'Kiaušinis (visas), žalias' and note is not null), 'raw egg has no note');
  -- unknown stays NULL: no imported row has an invented 0 where the source had nothing (shrimp: no fibre in the source)
  perform test_helpers.ok((select fiber_g_per100 is null and carbs_g_per100 is null from public.reference_foods where name = 'Krevetės, virtos'), 'unknown fibre and carbs stay NULL');
  perform test_helpers.ok((select carbs_g_per100 = 0 from public.reference_foods where name = 'Vištienos krūtinėlė, žalia'), 'a known 0 stays 0');
end $$;

-- 2. Search ------------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-00000000000c","role":"authenticated"}', true);
set local role authenticated;

do $$
begin
  perform test_helpers.ok(public.fold_text('Kiaušinis ČĘĖĮŠŲŪŽ ąčęėįšųūž') = 'kiausinis ceeisuuz aceeisuuz', 'fold_text removes Lithuanian letters and case');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('kiausinis') where name = 'Kiaušinis (visas), žalias') = 1, '"kiausinis" finds "Kiaušinis"');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('KIAUŠINIS') where name = 'Kiaušinis (visas), žalias') = 1, '"KIAUŠINIS" finds it too');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('vistienos krutinele') where name like 'Vištienos krūtinėlė%') >= 2, 'several words, no Lithuanian letters');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('krutinele vistienos') where name like 'Vištienos krūtinėlė%') >= 2, 'the order of the words does not matter');
  perform test_helpers.ok((select name from public.search_reference_foods('kiausinis') limit 1) like 'Kiaušinis%', 'names that start with the query come first');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('cheddar') where name = 'Čederio sūris') = 1, 'an alias finds the food');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('zemes riesutu kremas') where name = 'Žemės riešutų sviestas') = 1, '"žemės riešutų kremas" finds peanut butter');
  -- "humusas" used to find a wrong food (a misleading synonym); since stage 1 there is a real hummus, and only that one is found
  perform test_helpers.ok((select count(*) from public.search_reference_foods('humusas')) = 1 and (select count(*) from public.search_reference_foods('humusas') where name like 'Humusas%') = 1, 'a misleading word finds only the real food');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('') ) = 0 and (select count(*) from public.search_reference_foods('   ')) = 0 and (select count(*) from public.search_reference_foods(null)) = 0, 'an empty query finds nothing');
  -- % is a plain character: it finds only names that really contain a percent sign (e.g. "Pienas 2 % riebumo"), not everything
  perform test_helpers.ok((select count(*) from public.search_reference_foods('%', 50)) between 1 and 50
    and not exists (select 1 from public.search_reference_foods('%', 50) where search_text not like '%\%%'), '% is a plain character');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('_')) = 0 and (select count(*) from public.search_reference_foods('\')) = 0, '_ and \ are plain characters');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('a', 3)) = 3 and (select count(*) from public.search_reference_foods('a', 1000)) <= 50, 'the number of rows is limited');
end $$;

-- 3. Nobody can change the table through the API --------------------------------------------------------------
do $$
begin
  perform test_helpers.expect_error($q$update public.reference_foods set kcal_per100 = 1 where name = 'Medus'$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.reference_foods set name = 'hacked'$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.reference_foods where name = 'Medus'$q$, array['42501']);
  perform test_helpers.expect_error($q$insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch) values ('x1', 'x', 'CC0', 'u', 'v', gen_random_uuid())$q$, array['42501']);
  perform test_helpers.ok((select count(*) from public.reference_foods where name = 'Medus') = 1, 'the food is still there and readable');
end $$;

-- 4. Not signed in: nothing -------------------------------------------------------------------------------------
reset role;
set local role anon;
do $$
begin
  perform test_helpers.expect_error($q$select * from public.search_reference_foods('kiausinis')$q$, array['42501']);
  perform test_helpers.expect_error($q$select count(*) from public.reference_foods$q$, array['42501']);
end $$;
reset role;

rollback;
select 'USDA tests OK';
