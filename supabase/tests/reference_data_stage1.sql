-- Task 1.9 PR 3: the stage 1 data migrations (20270109090100..04_reference_data_stage1_NN.sql and ..._composed.sql):
-- 762 USDA foods and 32 composed Lithuanian dishes added to the shared food table. Runs on top of ALL migrations.
-- One transaction, rolled back at the end. Nothing here needs a person: reference foods are shared, read-only data.
-- Counts are taken by import batch (5d1a...0001 = the 76 old foods, ...0101..0104 = stage 1, ...0105 = composed), so the
-- fictional seed rows of other tests do not matter.
\set ON_ERROR_STOP on
begin;

create schema test_helpers;
grant usage on schema test_helpers to anon, authenticated;
create function test_helpers.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'TEST FAILED: %', msg; end if;
end $$;
grant execute on function test_helpers.ok(boolean, text) to anon, authenticated;

insert into auth.users (id, email) values ('dd190000-0000-4000-8000-0000000000b1', 'rf2@example.invalid');

create temp table before_rerun as
  select count(*) as n, md5(string_agg(f::text, E'\n' order by f.source_id)) as h
  from public.reference_foods f where import_batch::text like '5d1a0000-0000-4000-8000-0000000001%' or import_batch = '5d1a0000-0000-4000-8000-000000000001';
grant select on before_rerun to authenticated;

-- 1. Counts ------------------------------------------------------------------------------------------------------
do $$
begin
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001') = 76, 'the 76 old foods are still 76');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000101' and '5d1a0000-0000-4000-8000-000000000104') = 762, '762 stage 1 USDA foods');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000105') = 32, '32 composed dishes');
  perform test_helpers.ok((select n from before_rerun) = 76 + 762 + 32, 'in total 76 + 762 + 32 = 870 foods');
  perform test_helpers.ok((select count(distinct source_id) from public.reference_foods where source = 'usda') = (select count(*) from public.reference_foods where source = 'usda'), 'unique source_id');
  -- the batches are 150-250 rows each
  perform test_helpers.ok((select min(c) >= 150 and max(c) <= 250 from (select count(*) as c from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000101' and '5d1a0000-0000-4000-8000-000000000104' group by import_batch) x), 'each USDA batch has 150-250 rows');
end $$;

-- 2. The 76 old foods are exactly as they were (columns of the first migrations, prep, data_type, common, name_reviewed) -------
do $$
begin
  perform test_helpers.ok((select md5(string_agg(source_id, E'\n' order by source_id)) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001') = '9735822ac43d43f33abfbcdd744ef4c0', 'the ids of the 76 foods are the same');
  perform test_helpers.ok((select md5(string_agg(concat_ws('|', source_id, name, name_en, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100, sat_fat_g_per100,
      salt_g_per100, extra_nutrients, aliases, note, doubtful, carbs_by_difference_g_per100, energy_field, source_version, source_url, license, import_batch, prep, data_type, common, name_reviewed), E'\n' order by source_id))
    from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001') = '63fa489262392db26c4bd7d7452987d8', 'every value of the 76 foods is the same as before the stage 1 files');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001' and food_group is null and composition is null) = 76, 'the 76 got no food group or composition');
end $$;

-- 3. Every new row is complete -----------------------------------------------------------------------------------
do $$
begin
  perform test_helpers.ok(not exists (select 1 from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000101' and '5d1a0000-0000-4000-8000-000000000105'
    and (prep is null or data_type is null or food_group is null or btrim(food_group) = '' or source <> 'usda' or char_length(aliases) > 500)), 'prep, data_type, food_group set on every new row; source usda');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000101' and '5d1a0000-0000-4000-8000-000000000104' and data_type in ('foundation', 'sr_legacy', 'fndds')) = 762, 'USDA rows: foundation, sr_legacy or fndds');
  perform test_helpers.ok(not exists (select 1 from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000101' and '5d1a0000-0000-4000-8000-000000000104'
    and (license <> 'CC0 1.0 (USDA FoodData Central, public domain)' or source_url !~ '^https://fdc.nal.usda.gov/food-details/[0-9]+/nutrients$' or source_version !~ '^(Foundation|SR Legacy|FNDDS) ' or composition is not null)), 'licence, link and version of every USDA row');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000101' and '5d1a0000-0000-4000-8000-000000000104' and kcal_per100 is not null and protein_g_per100 is not null and fat_g_per100 is not null and carbs_g_per100 is not null) = 762, 'the four core values are known for every new USDA food');
  -- the table check per100_valid is part of the table: the rows are in, so none of them breaks it (shown once more here)
  perform test_helpers.ok(not exists (select 1 from public.reference_foods where not public.per100_valid(kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100, sat_fat_g_per100, salt_g_per100)), 'no row breaks per100_valid');
  -- common: 171 stage 1 + 18 composed + the 76 old
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000101' and '5d1a0000-0000-4000-8000-000000000104' and common) = 171, '171 common stage 1 foods');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000105' and common) = 18, '18 common composed dishes');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001' and common) = 76
    and (select count(*) from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000001' and '5d1a0000-0000-4000-8000-000000000105' and common) = 265, '265 common foods in all (the AI list stays short)');
end $$;

-- 4. Names: 55 checked by the owner, exact; the rest not checked -------------------------------------------------------
create temp table owner_names (source_id text, name text);
insert into owner_names values
    ('172181', 'Varškė liesa, biri'),
    ('172182', 'Grūdėta varškė, 2 %'),
    ('172179', 'Grūdėta varškė, riebi'),
    ('167697', 'Pasukos'),
    ('171630', 'Šaltiena (kiaulienos)'),
    ('170204', 'Pastrama (rūkyta jautiena)'),
    ('172951', 'Mėsos konservai (kiaulienos)'),
    ('173859', 'Čorizo dešra, žalia'),
    ('171775', 'Jautienos nugarinė (stripas), žalia'),
    ('168733', 'Jautienos pilvo dalis, kepta ant grotelių'),
    ('168696', 'Jautienos kumpio kepsnys, keptas orkaitėje'),
    ('169488', 'Jautienos krūtinė, troškinta'),
    ('168222', 'Kiaulienos šlaunis, žalia'),
    ('168223', 'Kiaulienos šlaunis, kepta orkaitėje'),
    ('171964', 'Juodadėmė menkė, žalia'),
    ('174198', 'Juodadėmė menkė, kepta orkaitėje'),
    ('174199', 'Juodadėmė menkė, rūkyta'),
    ('175129', 'Atlanto polakas, žalias'),
    ('174237', 'Atlanto polakas, keptas orkaitėje'),
    ('173725', 'Aliaskos polakas, žalias'),
    ('171997', 'Starkis, keptas orkaitėje'),
    ('171953', 'Seliava, žalia'),
    ('171954', 'Seliava, rūkyta'),
    ('173711', 'Sykas, žalias'),
    ('173703', 'Durklažuvė, žalia'),
    ('174220', 'Šukutės, žalios'),
    ('171975', 'Moliuskai, virti'),
    ('2707181', 'Įdaryti kiaušiniai'),
    ('171242', 'Gruyère sūris'),
    ('172684', 'Ruginė duona, šviesi'),
    ('172673', 'Chalė (kiaušininė duona)'),
    ('172761', 'Angliška bandelė, kvietinė'),
    ('172753', 'Sluoksniuotas pyragaitis su cinamonu'),
    ('172740', 'Macai'),
    ('171867', 'Arbatiniai sausainiai'),
    ('174956', 'Imbieriniai sausainiai'),
    ('174940', 'Keksas'),
    ('168874', 'Kvinoja, sausa'),
    ('168917', 'Kvinoja, virta'),
    ('173900', 'Ryžių manų kruopos, sausos'),
    ('168905', 'Kiniški traškūs makaronai'),
    ('170390', 'Pak choi kopūstas'),
    ('168454', 'Griežčiai'),
    ('168424', 'Kaliaropė'),
    ('169298', 'Spagečių moliūgas, žalias'),
    ('168580', 'Gluosninės kreivabudės, žalios'),
    ('168576', 'Jalapeño paprika'),
    ('170092', 'Bulvių blyneliai (JAV tipo)'),
    ('170048', 'Bulvių kroketai, šaldyti, kepti orkaitėje'),
    ('169941', 'Persimonas'),
    ('2706962', 'Kebabas lavaše'),
    ('2708763', 'Ravioliai su mėsa, virti'),
    ('2708949', 'Makaronų apkepas su varške'),
    ('2706551', 'Įdaryta žuvis (gefilte)'),
    ('2708720', 'Virtiniai su įdaru');
do $$
begin
  perform test_helpers.ok((select count(*) from owner_names) = 55, 'the owner decided 55 names');
  perform test_helpers.ok((select count(*) from owner_names o join public.reference_foods f on f.source = 'usda' and f.source_id = o.source_id and f.name = o.name and f.name_reviewed and f.data_type <> 'composed') = 55, 'the 55 names are exactly as decided, and name_reviewed');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000101' and '5d1a0000-0000-4000-8000-000000000104' and name_reviewed) = 55, 'only those 55 stage 1 names are marked as checked');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch between '5d1a0000-0000-4000-8000-000000000101' and '5d1a0000-0000-4000-8000-000000000104' and not name_reviewed) = 707, 'the other 707 stage 1 names are "nepatikrintas pavadinimas"');
  -- "rūgpienis" is not a synonym of buttermilk
  perform test_helpers.ok((select public.fold_text(aliases || ' ' || name) not like '%rugpien%' from public.reference_foods where source_id = '167697'), 'Pasukos has no "rūgpienis" in its name or synonyms');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('rugpienis')) = 0, 'a search for "rūgpienis" finds no food');
  -- the corrected strip steak: USDA says raw
  perform test_helpers.ok((select name = 'Jautienos nugarinė (stripas), žalia' and prep = 'raw' from public.reference_foods where source_id = '171775'), 'strip steak: named raw, prep raw');
  -- alternatives that were proposed stay as synonyms
  perform test_helpers.ok((select count(*) from public.search_reference_foods('koldunai') where source_id = '2708763') = 1, '"koldūnai" is still a synonym of the meat ravioli');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('biri varske') where source_id = '172181') = 1, 'an alternative name of the dry curd is a synonym');
end $$;

-- 5. Composed dishes ---------------------------------------------------------------------------------------------
do $$
begin
  perform test_helpers.ok((select count(*) from public.reference_foods where data_type = 'composed' and import_batch = '5d1a0000-0000-4000-8000-000000000105') = 32, '32 composed dishes');
  perform test_helpers.ok(not exists (select 1 from public.reference_foods where data_type = 'composed' and import_batch = '5d1a0000-0000-4000-8000-000000000105' and
    (composition is null or jsonb_array_length(composition -> 'items') < 1 or char_length(composition ->> 'assumptions') < 20 or source_id !~ '^LT-[a-z0-9-]+$'
     or license <> 'sudaryta iš USDA ingredientų (CC0 1.0)' or source <> 'usda' or name_en is not null or note is null)), 'composed rows: composition with items and assumptions, LT- id, licence');
  -- every ingredient is a food in the base
  perform test_helpers.ok(not exists (
    select 1 from public.reference_foods c, jsonb_array_elements(c.composition -> 'items') as i
    where c.data_type = 'composed' and c.import_batch = '5d1a0000-0000-4000-8000-000000000105'
      and (not exists (select 1 from public.reference_foods x where x.source = 'usda' and x.source_id = i ->> 'source_id' and x.data_type <> 'composed')
           or (i ->> 'grams')::numeric <= 0)), 'every ingredient of every composed dish is a real food of the base, with grams above 0');
  perform test_helpers.ok((select count(*) from public.reference_foods where data_type <> 'composed' and composition is not null) = 0, 'only composed dishes have a composition');
end $$;

-- 6. Search finds the foods by names with and without Lithuanian letters -----------------------------------------------
do $$
begin
  perform test_helpers.ok((select count(*) from public.search_reference_foods('bulvytes fri') where name like 'Bulvytės fri%' and data_type = 'fndds') >= 1, '"bulvytes fri" finds the fries (FNDDS)');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('cepelinai') where source_id = 'LT-cepelinai') = 1, '"cepelinai" finds the composed dish');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('varske') where name ilike '%varškė%') >= 3, '"varske" finds curd foods');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('kefyras') where name like 'Kefyras%') >= 1, '"kefyras" finds kefir');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('saltibarsciai') where source_id = 'LT-saltibarsciai') = 1, '"saltibarsciai" finds the dish');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('KEFYRAS')) >= 1, 'capital letters do not matter');
end $$;

-- 7. Applying the files again changes nothing and makes no duplicates ------------------------------------------------
\ir ../migrations/20270109090100_reference_data_stage1_01.sql
\ir ../migrations/20270109090101_reference_data_stage1_02.sql
\ir ../migrations/20270109090102_reference_data_stage1_03.sql
\ir ../migrations/20270109090103_reference_data_stage1_04.sql
\ir ../migrations/20270109090104_reference_data_stage1_composed.sql
do $$
begin
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch::text like '5d1a0000-0000-4000-8000-0000000001%' or import_batch = '5d1a0000-0000-4000-8000-000000000001') = (select n from before_rerun), 'a repeat makes no duplicates');
  perform test_helpers.ok((select md5(string_agg(f::text, E'\n' order by f.source_id)) from public.reference_foods f where f.import_batch::text like '5d1a0000-0000-4000-8000-0000000001%' or f.import_batch = '5d1a0000-0000-4000-8000-000000000001') = (select h from before_rerun), 'a repeat gives exactly the same rows');
end $$;

-- 8. Still read-only for the API: a signed-in person cannot change the new rows ----------------------------------------
select set_config('request.jwt.claims', '{"sub":"dd190000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.reference_foods where data_type = 'composed') >= 32, 'a signed-in person can read the composed dishes');
  begin
    update public.reference_foods set name = 'x' where source_id = 'LT-cepelinai';
    raise exception 'TEST FAILED: the API changed a food';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
