-- Task 1.9 PR 1: reference_foods got new columns (prep, data_type, common, name_reviewed, food_group, composition) and
-- two indexes (migrations 20270108090000_reference_foods_expand.sql and 20270108090100_reference_data_prep.sql).
-- One transaction, rolled back at the end. Made-up rows only (the 76 real USDA rows come from the earlier migrations).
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

insert into auth.users (id, email) values ('dd190000-0000-4000-8000-0000000000a1', 'rf1@example.invalid');

-- 1. Columns, defaults, indexes ------------------------------------------------------------------------------
do $$
begin
  perform test_helpers.ok((select is_nullable = 'NO' and column_default like '''unknown''%' from information_schema.columns where table_schema = 'public' and table_name = 'reference_foods' and column_name = 'prep'), 'prep: not null, default unknown');
  perform test_helpers.ok((select is_nullable = 'NO' and column_default = 'false' from information_schema.columns where table_schema = 'public' and table_name = 'reference_foods' and column_name = 'common'), 'common: not null, default false');
  perform test_helpers.ok((select is_nullable = 'NO' and column_default = 'false' from information_schema.columns where table_schema = 'public' and table_name = 'reference_foods' and column_name = 'name_reviewed'), 'name_reviewed: not null, default false');
  perform test_helpers.ok((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'reference_foods' and column_name in ('data_type', 'food_group', 'composition') and is_nullable = 'YES') = 3, 'data_type, food_group, composition are nullable');
  perform test_helpers.ok((select data_type from information_schema.columns where table_schema = 'public' and table_name = 'reference_foods' and column_name = 'composition') = 'jsonb', 'composition is jsonb');
  perform test_helpers.ok((select count(*) from pg_indexes where schemaname = 'public' and tablename = 'reference_foods' and indexname in ('reference_foods_search_trgm_idx', 'reference_foods_common_idx', 'reference_foods_prep_idx')) = 3, 'the three new indexes exist');
  perform test_helpers.ok((select indexdef from pg_indexes where indexname = 'reference_foods_search_trgm_idx') ~ 'USING gin \(search_text .*gin_trgm_ops\)', 'the search index is a trigram GIN index on search_text');
  perform test_helpers.ok(exists (select 1 from pg_extension where extname = 'pg_trgm'), 'pg_trgm is installed');
  perform test_helpers.ok((select count(*) from pg_constraint where conrelid = 'public.reference_foods'::regclass and conname in (
    'reference_foods_prep_valid', 'reference_foods_data_type_valid', 'reference_foods_food_group_valid', 'reference_foods_composition_valid', 'reference_foods_composed_valid')) = 5, 'the new checks exist');
  -- what was there before is still there (the source rule is NOT changed)
  perform test_helpers.ok(exists (select 1 from pg_constraint where conrelid = 'public.reference_foods'::regclass and pg_get_constraintdef(oid) like '%source = ''usda''%'), 'the source = usda check is unchanged');
  perform test_helpers.ok(exists (select 1 from pg_proc where proname = 'search_reference_foods') and exists (select 1 from information_schema.columns where table_name = 'reference_foods' and column_name = 'search_text'), 'search_text and search_reference_foods are still there');
end $$;

-- 2. The 76 foods are unchanged and filled in ----------------------------------------------------------------
do $$
begin
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001') = 76, 'exactly the 76 foods (no data was added by this migration)');
  perform test_helpers.ok((select md5(string_agg(source_id, E'\n' order by source_id)) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001') = '9735822ac43d43f33abfbcdd744ef4c0', 'the same 76 USDA numbers');
  -- a sample of values from data/usda/foods.csv (the whole file is compared by usda.test.mjs)
  perform test_helpers.ok((select count(*) from (values
    ('171077', 'Vištienos krūtinėlė, žalia', 120, 22.5, 2.62, 0),
    ('174030', 'Jautienos faršas (apie 10 % riebumo), žalias', 176, 20, 10, 0),
    ('175167', 'Lašiša (auginta), žalia', 208, 20.4, 13.4, 0),
    ('175179', 'Krevetės, žalios', 85, 20.1, 0.51, 0),
    ('171304', 'Graikiškas jogurtas, natūralus, viso pieno', 97, 9, 5, 3.98),
    ('171257', 'Grietinė (apie 19 % riebumo)', 198, 2.44, 19.4, 4.63),
    ('168878', 'Baltieji ryžiai (ilgagrūdžiai), virti', 130, 2.69, 0.28, 27.8),
    ('168484', 'Saldžioji bulvė, virta', 76, 1.37, 0.14, 15.2),
    ('170457', 'Pomidoras', 18, 0.88, 0.2, 2.69),
    ('168462', 'Špinatai, žali', 23, 2.86, 0.39, 1.43),
    ('171688', 'Obuolys (su žieve)', 52, 0.26, 0.17, 11.4),
    ('171705', 'Avokadas', 160, 2, 14.7, 1.83),
    ('169640', 'Medus', 304, 0.3, 0, 82.2)
  ) as s(source_id, name, kcal, protein, fat, carbs)
  join public.reference_foods f on f.source = 'usda' and f.source_id = s.source_id and f.name = s.name
    and f.kcal_per100 = s.kcal and f.protein_g_per100 = s.protein and f.fat_g_per100 = s.fat and f.carbs_g_per100 = s.carbs) = 13, 'names and values of a sample of 13 foods equal data/usda/foods.csv');
  -- backfill
  perform test_helpers.ok(not exists (select 1 from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001' and (data_type is null or not common or not name_reviewed)), 'all 76: data_type set, common, name_reviewed');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001' and data_type = 'foundation') = 1 and (select source_id from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001' and data_type = 'foundation') = '747447', 'only broccoli is Foundation, the rest SR Legacy');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001' and data_type = 'sr_legacy') = 75, '75 foods are SR Legacy');
  perform test_helpers.ok((select count(*) from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001' and prep = 'unknown') = 18, '18 foods do not depend on preparation (prep unknown)');
  perform test_helpers.ok((select prep from public.reference_foods where source_id = '171477') = 'baked' and (select prep from public.reference_foods where source_id = '171793') = 'pan_fried'
    and (select prep from public.reference_foods where source_id = '170440') = 'boiled' and (select prep from public.reference_foods where source_id = '168877') = 'dry'
    and (select prep from public.reference_foods where source_id = '171077') = 'raw' and (select prep from public.reference_foods where source_id = '168409') = 'asis'
    and (select prep from public.reference_foods where source_id = '173709') = 'processed', 'prep of a sample (the whole map is compared with food-states.ts by src/__tests__/reference-foods-prep.test.ts)');
  perform test_helpers.ok(not exists (select 1 from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001' and (food_group is not null or composition is not null)), 'no food group or composition on the 76 yet');
end $$;

-- 3. The checks reject wrong values (as the database owner: the checks apply to everybody) -------------------
do $$
declare
  base text := $q$insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch%s) values ('T-%s', 'Bandymas', 'CC0', 'u', 'v', gen_random_uuid()%s)$q$;
begin
  -- a good row first
  execute format(base, ', prep, data_type, common, name_reviewed, food_group', 'ok1', ', ''deep_fried'', ''fndds'', true, true, ''mėsa''');
  perform test_helpers.ok((select prep = 'deep_fried' and data_type = 'fndds' and common and name_reviewed and food_group = 'mėsa' from public.reference_foods where source_id = 'T-ok1'), 'a good row is stored');
  execute format(base, '', 'ok2', '');
  perform test_helpers.ok((select prep = 'unknown' and data_type is null and not common and not name_reviewed and food_group is null and composition is null from public.reference_foods where source_id = 'T-ok2'), 'a row without the new columns gets the defaults');
  -- prep
  perform test_helpers.expect_error(format(base, ', prep', 'p1', ', ''fried'''), array['23514']);
  perform test_helpers.expect_error(format(base, ', prep', 'p2', ', '''''), array['23514']);
  perform test_helpers.expect_error(format(base, ', prep', 'p3', ', null'), array['23502']);
  -- data_type
  perform test_helpers.expect_error(format(base, ', data_type', 'd1', ', ''usda'''), array['23514']);
  perform test_helpers.expect_error(format(base, ', data_type', 'd2', ', ''off'''), array['23514']);
  -- food_group
  perform test_helpers.expect_error(format(base, ', food_group', 'g1', ', '''''), array['23514']);
  perform test_helpers.expect_error(format(base, ', food_group', 'g2', ', ' || quote_literal(repeat('x', 61))), array['23514']);
  execute format(base, ', food_group', 'g3', ', ' || quote_literal(repeat('x', 60)));
  -- composed dishes: composition is required, an object, small; the id is LT-<slug>
  perform test_helpers.expect_error(format(base, ', data_type', 'c1', ', ''composed'''), array['23514']);
  perform test_helpers.expect_error(format(base, ', data_type, composition', 'LT-c2', ', ''composed'', ''{"items":[]}''::jsonb'), array['23514']);   -- source_id becomes T-LT-c2: not LT-...
  perform test_helpers.expect_error('insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch, data_type, composition) values (''LT-Bad Id'', ''x'', ''c'', ''u'', ''v'', gen_random_uuid(), ''composed'', ''{"items":[]}''::jsonb)', array['23514']);
  perform test_helpers.expect_error('insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch, data_type, composition) values (''LT-c3'', ''x'', ''c'', ''u'', ''v'', gen_random_uuid(), ''composed'', ''[1]''::jsonb)', array['23514']);
  perform test_helpers.expect_error('insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch, data_type, composition) values (''LT-c4'', ''x'', ''c'', ''u'', ''v'', gen_random_uuid(), ''composed'', jsonb_build_object(''assumptions'', repeat(''x'', 4000)))', array['23514']);
  perform test_helpers.expect_error('insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch, data_type, composition) values (''LT-c5'', ''x'', ''c'', ''u'', ''v'', gen_random_uuid(), ''sr_legacy'', ''{"items":[]}''::jsonb)', array['23514']);
  insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch, data_type, composition, prep, food_group)
    values ('LT-test-cepelinai', 'Cepelinai', 'sudaryta iš USDA ingredientų (CC0 1.0)', 'https://fdc.nal.usda.gov/', 'v', gen_random_uuid(), 'composed',
      '{"items":[{"source_id":"170026","grams":300}],"assumptions":"made-up test recipe"}', 'boiled', 'patiekalai');
  perform test_helpers.ok((select source = 'usda' and data_type = 'composed' from public.reference_foods where source_id = 'LT-test-cepelinai'), 'a composed dish keeps source usda');
  -- composition must not sit on a food that is not composed
  perform test_helpers.expect_error('update public.reference_foods set composition = ''{}''::jsonb where source_id = ''T-ok1''', array['23514']);
end $$;

-- 4. The index can be used for a word search over many rows (10 000 made-up rows) -----------------------------
do $$
declare
  t0 timestamptz; ms_idx numeric; ms_seq numeric; plan text := ''; line text; n int;
begin
  insert into public.reference_foods (source_id, name, aliases, license, source_url, source_version, import_batch, prep)
  select 'T-bulk-' || i, 'Bandomasis produktas ' || md5(i::text) || ' ' || md5((i * 7)::text), 'sinonimas ' || md5((i * 13)::text), 'CC0', 'u', 'v',
         '5d1a0000-0000-4000-8000-0000000000f1', 'unknown'
  from generate_series(1, 10000) as i;
  insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch)
  values ('T-bulk-needle', 'Bulvių ' || 'zzqxkv', 'CC0', 'u', 'v', '5d1a0000-0000-4000-8000-0000000000f1');
  analyze public.reference_foods;
  perform test_helpers.ok((select count(*) from public.reference_foods) >= 10076, 'the test table has more than 10 000 rows');

  -- what the planner chooses by itself (with 10 000 short rows a full scan is cheap, so it may well choose that: only reported)
  for line in execute $e$explain select id from public.reference_foods where search_text like '%zzqxkv%'$e$ loop plan := plan || line || E'\n'; end loop;
  raise notice E'default plan for like ''%%zzqxkv%%'':\n%', plan;
  -- can the index serve the query at all? (a full scan switched off, the planner must pick the trigram index)
  set local enable_seqscan = off;
  plan := '';
  for line in execute $e$explain select id from public.reference_foods where search_text like '%zzqxkv%'$e$ loop plan := plan || line || E'\n'; end loop;
  raise notice E'plan without full scan:\n%', plan;
  perform test_helpers.ok(plan like '%reference_foods_search_trgm_idx%', 'the trigram index can serve a word search');
  t0 := clock_timestamp();
  select count(*) into n from public.reference_foods where search_text like '%zzqxkv%';
  ms_idx := extract(epoch from clock_timestamp() - t0) * 1000;
  perform test_helpers.ok(n = 1, 'the rare word finds exactly the needle (through the index)');
  reset enable_seqscan;
  set local enable_bitmapscan = off; set local enable_indexscan = off;
  t0 := clock_timestamp();
  select count(*) into n from public.reference_foods where search_text like '%zzqxkv%';
  ms_seq := extract(epoch from clock_timestamp() - t0) * 1000;
  reset enable_bitmapscan; reset enable_indexscan;
  perform test_helpers.ok(n = 1, 'the rare word finds exactly the needle (full scan)');
  raise notice 'MEASURED on % rows: through the index % ms, full scan % ms', (select count(*) from public.reference_foods), round(ms_idx, 2), round(ms_seq, 2);

  -- the real search function still works with the extra rows, and a typical word finds the real food
  perform test_helpers.ok((select count(*) from public.search_reference_foods('zzqxkv')) = 1, 'search_reference_foods finds the needle among 10 000 rows');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('bulviu zzqxkv')) = 1, 'two words, no Lithuanian letters');
end $$;

-- 5. Still read-only for the API ---------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"dd190000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.reference_foods where source_id = '171077' and prep = 'raw' and common and data_type = 'sr_legacy') = 1, 'a signed-in person can read the new columns');
  perform test_helpers.ok((select count(*) from public.search_reference_foods('vistienos krutinele')) >= 2, 'a signed-in person can still search');
  perform test_helpers.expect_error($q$insert into public.reference_foods (source_id, name, license, source_url, source_version, import_batch, prep) values ('T-api', 'x', 'c', 'u', 'v', gen_random_uuid(), 'raw')$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.reference_foods set prep = 'raw' where source_id = '171077'$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.reference_foods set common = false$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.reference_foods set composition = '{}'::jsonb$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.reference_foods where source_id = '171077'$q$, array['42501']);
end $$;
reset role;
set local role anon;
do $$
begin
  perform test_helpers.expect_error($q$select prep from public.reference_foods$q$, array['42501']);
  perform test_helpers.expect_error($q$select count(*) from public.reference_foods$q$, array['42501']);
end $$;
reset role;

-- 6. The repeatable backfill file: running it again changes nothing, and it never overwrites a value that was set ------------
update public.reference_foods set common = false, name_reviewed = false, prep = 'baked' where source_id = '171077';
\ir ../migrations/20270108090100_reference_data_prep.sql
do $$
begin
  perform test_helpers.ok((select common = false and name_reviewed = false and prep = 'baked' from public.reference_foods where source_id = '171077'), 'running the backfill again does not overwrite values that were changed later');
end $$;
-- but a food put back by an old data migration (data_type empty) is filled in again
update public.reference_foods set data_type = null, common = false, name_reviewed = false, prep = 'unknown' where source_id = '171077';
\ir ../migrations/20270108090100_reference_data_prep.sql
do $$
begin
  perform test_helpers.ok((select common and name_reviewed and prep = 'raw' and data_type = 'sr_legacy' from public.reference_foods where source_id = '171077'), 'a food with empty data_type gets its backfill again');
end $$;

rollback;
select 'reference_foods expand tests OK';
