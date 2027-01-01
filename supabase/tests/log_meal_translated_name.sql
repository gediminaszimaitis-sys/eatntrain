-- 1.3c diary name: log_meal stores the Lithuanian name (off_foods.name_lt_auto) of an Open Food Facts product when there is one
-- (migration 20270111090000_log_meal_translated_name.sql). One transaction, rolled back (no diary row is left). Made-up people and products.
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


insert into auth.users (id, email) values ('bb400000-0000-4000-8000-0000000000a1', 'dn1@example.invalid');

-- made-up products (inserted as the importer): 1 translated, 2 not translated, 3 translated = original, 4 blank translation, 5 translated LATER, 6 ml product translated
insert into public.off_foods (id, barcode, name, basis, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, salt_g_per100, license, source_url, source_version, import_batch, name_lt_auto, name_lt_auto_at)
  values ('bb400000-0000-4000-8000-0000000000f1', '4770000400011', 'Milk', 'g', 64, 3.3, 3.6, 4.8, 0.1, 'ODbL 1.0', 'https://example.invalid/4770000400011', 'v1', 'bb400000-0000-4000-8000-0000000000b1', 'Pienas', now());
insert into public.off_foods (id, barcode, name, basis, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, salt_g_per100, license, source_url, source_version, import_batch, name_lt_auto, name_lt_auto_at)
  values ('bb400000-0000-4000-8000-0000000000f2', '4770000400028', 'Plain cracker', 'g', 64, 3.3, 3.6, 4.8, 0.1, 'ODbL 1.0', 'https://example.invalid/4770000400028', 'v1', 'bb400000-0000-4000-8000-0000000000b1', null, null);
insert into public.off_foods (id, barcode, name, basis, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, salt_g_per100, license, source_url, source_version, import_batch, name_lt_auto, name_lt_auto_at)
  values ('bb400000-0000-4000-8000-0000000000f3', '4770000400035', 'Pienas', 'g', 64, 3.3, 3.6, 4.8, 0.1, 'ODbL 1.0', 'https://example.invalid/4770000400035', 'v1', 'bb400000-0000-4000-8000-0000000000b1', 'Pienas', now());
insert into public.off_foods (id, barcode, name, basis, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, salt_g_per100, license, source_url, source_version, import_batch, name_lt_auto, name_lt_auto_at)
  values ('bb400000-0000-4000-8000-0000000000f4', '4770000400042', 'Orange juice', 'g', 64, 3.3, 3.6, 4.8, 0.1, 'ODbL 1.0', 'https://example.invalid/4770000400042', 'v1', 'bb400000-0000-4000-8000-0000000000b1', 'Sultys', now());
insert into public.off_foods (id, barcode, name, basis, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, salt_g_per100, license, source_url, source_version, import_batch, name_lt_auto, name_lt_auto_at)
  values ('bb400000-0000-4000-8000-0000000000f5', '4770000400059', 'Yogurt', 'g', 64, 3.3, 3.6, 4.8, 0.1, 'ODbL 1.0', 'https://example.invalid/4770000400059', 'v1', 'bb400000-0000-4000-8000-0000000000b1', null, null);
insert into public.off_foods (id, barcode, name, basis, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, salt_g_per100, license, source_url, source_version, import_batch, name_lt_auto, name_lt_auto_at)
  values ('bb400000-0000-4000-8000-0000000000f6', '4770000400066', 'Cola', 'ml', 64, 3.3, 3.6, 4.8, 0.1, 'ODbL 1.0', 'https://example.invalid/4770000400066', 'v1', 'bb400000-0000-4000-8000-0000000000b1', 'Kola', now());
-- a blank name cannot be stored (a check refuses it); drop that check INSIDE this rolled-back test so the function's own blank guard is exercised
alter table public.off_foods drop constraint off_foods_name_lt_auto_check;
update public.off_foods set name_lt_auto = '   ' where id = 'bb400000-0000-4000-8000-0000000000f4';
update public.off_foods set name_lt_auto = '  Pienas su tarpais  ' where id = 'bb400000-0000-4000-8000-0000000000f3';
insert into public.reference_foods (id, source_id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, salt_g_per100,
  license, source_url, source_version, import_batch, data_type, prep)
values ('bb400000-0000-4000-8000-0000000000c1', 'TEST-DN1', 'Bandomieji ryžiai', 100, 10, 5, 20, 1, 1, 'CC0', 'https://example.invalid/r', 'v1',
        'bb400000-0000-4000-8000-0000000000b1', 'sr_legacy', 'boiled');
insert into public.foods (id, user_id, name, basis, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, salt_g_per100)
values ('bb400000-0000-4000-8000-0000000000d1', 'bb400000-0000-4000-8000-0000000000a1', 'Mano sumuštinis', 'g', 200, 8, 9, 22, 1);

select set_config('request.jwt.claims', '{"sub":"bb400000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

do $$
declare r public.log_entries; r2 public.log_entries; r0 public.log_entries; n integer;
begin
  -- (a) translated name is stored
  select * into r from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000001","off_food_id":"bb400000-0000-4000-8000-0000000000f1","confidence":"estimated","grams":50}]'::jsonb);
  perform test_helpers.ok(r.name = 'Pienas', '(a) the entry has the Lithuanian name');
  perform test_helpers.ok(r.off_food_id = 'bb400000-0000-4000-8000-0000000000f1' and r.food_id is null and r.reference_food_id is null and r.method = 'barcode', '(f) still points to the OFF row only');
  perform test_helpers.ok(r.kcal_per100 = 64 and r.protein_g_per100 = 3.3 and r.fat_g_per100 = 3.6 and r.carbs_g_per100 = 4.8 and r.salt_g_per100 = 0.1
    and r.fiber_g_per100 is null and r.sugar_g_per100 is null and r.basis = 'g' and r.grams = 50 and r.ml is null and r.confidence = 'estimated'
    and abs(r.kcal - 32) < 0.01, '(f) values, unit, amount and confidence are copied as before');
  -- (b) no translation: the original
  select * into r0 from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000002","off_food_id":"bb400000-0000-4000-8000-0000000000f2","confidence":"estimated","grams":50}]'::jsonb);
  perform test_helpers.ok(r0.name = 'Plain cracker', '(b) no translation: the original name');
  perform test_helpers.ok(r0.kcal_per100 = r.kcal_per100 and r0.protein_g_per100 = r.protein_g_per100 and r0.basis = r.basis and r0.confidence = r.confidence
    and r0.method = r.method and r0.kcal = r.kcal, '(f) an untranslated product gets the same values/unit/confidence');
  -- (c) equal to the original
  perform test_helpers.ok((select name from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000003","off_food_id":"bb400000-0000-4000-8000-0000000000f3","confidence":"estimated","grams":10}]'::jsonb)) = 'Pienas su tarpais', '(c) a padded translation is stored trimmed');
  reset role;
  update public.off_foods set name_lt_auto = null, name_lt_auto_at = null where id = 'bb400000-0000-4000-8000-0000000000f3';
  update public.off_foods set name_lt_auto = 'Pienas', name_lt_auto_at = now() where id = 'bb400000-0000-4000-8000-0000000000f3';
  set local role authenticated;
  perform test_helpers.ok((select name from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000004","off_food_id":"bb400000-0000-4000-8000-0000000000f3","confidence":"estimated","grams":10}]'::jsonb)) = 'Pienas', '(c) translation equal to the original: the same name');
  -- (d) blank
  perform test_helpers.ok((select name from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000005","off_food_id":"bb400000-0000-4000-8000-0000000000f4","confidence":"estimated","grams":50}]'::jsonb)) = 'Orange juice', '(d) a blank translation: the original');
  -- ml product
  select * into r2 from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000006","off_food_id":"bb400000-0000-4000-8000-0000000000f6","confidence":"estimated","ml":200}]'::jsonb);
  perform test_helpers.ok(r2.name = 'Kola' and r2.basis = 'ml' and r2.ml = 200 and r2.grams is null, '(f) an ml product: translated name, ml stays ml');
  -- a client-supplied name is still refused
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000007","off_food_id":"bb400000-0000-4000-8000-0000000000f1","confidence":"estimated","grams":50,"name":"Kitas"}]')$q$, array['PT400']);

  -- (e) an entry logged BEFORE the name existed keeps its name; later entries use it
  select * into r0 from public.log_meal(r0.batch_id, '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000008","off_food_id":"bb400000-0000-4000-8000-0000000000f5","confidence":"estimated","grams":50}]'::jsonb);
  perform test_helpers.ok(r0.name = 'Yogurt', '(e) before the translation: the original');
  reset role;
  update public.off_foods set name_lt_auto = 'Jogurtas', name_lt_auto_at = now() where id = 'bb400000-0000-4000-8000-0000000000f5';
  set local role authenticated;
  perform test_helpers.ok((select name from public.log_entries where id = r0.id) = 'Yogurt', '(e) the old entry is not changed');
  perform test_helpers.ok((select name from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000009","off_food_id":"bb400000-0000-4000-8000-0000000000f5","confidence":"estimated","grams":50}]'::jsonb)) = 'Jogurtas', '(e) a new entry uses the translation');

  -- (g) a retry of an already saved entry (same client_id, same content), also after the translation arrived: the same entry, no second row
  select * into r2 from public.log_meal(r0.batch_id, '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000008","off_food_id":"bb400000-0000-4000-8000-0000000000f5","confidence":"estimated","grams":50}]'::jsonb);
  perform test_helpers.ok(r2.id = r0.id and r2.name = 'Yogurt', '(g) the retry gives back the saved entry (original name, no conflict)');
  select * into r2 from public.log_meal(r.batch_id, '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000001","off_food_id":"bb400000-0000-4000-8000-0000000000f1","confidence":"estimated","grams":50}]'::jsonb);
  perform test_helpers.ok(r2.id = r.id and r2.name = 'Pienas', '(g) a retry of a translated entry gives back the same entry');
  select count(*) into n from public.log_entries where client_id in ('c4000000-0000-4000-8000-000000000001', 'c4000000-0000-4000-8000-000000000008');
  perform test_helpers.ok(n = 2, '(g) no second row from the retries');
  -- a retry with DIFFERENT content is still a conflict
  perform test_helpers.expect_error($q$select * from public.log_meal((select batch_id from public.log_entries where client_id = 'c4000000-0000-4000-8000-000000000008'), '2027-09-01', 'pietus', 'barcode', '[{"client_id":"c4000000-0000-4000-8000-000000000008","off_food_id":"bb400000-0000-4000-8000-0000000000f5","confidence":"estimated","grams":51}]')$q$, array['PT409']);

  -- (h) reference and own branches unchanged
  select * into r2 from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'manual', '[{"client_id":"c4000000-0000-4000-8000-00000000000a","reference_food_id":"bb400000-0000-4000-8000-0000000000c1","confidence":"verified","grams":100}]'::jsonb);
  perform test_helpers.ok(r2.name = 'Bandomieji ryžiai' and r2.confidence = 'verified' and r2.reference_food_id is not null and r2.kcal_per100 = 100, '(h) reference food as before');
  select * into r2 from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'manual', '[{"client_id":"c4000000-0000-4000-8000-00000000000b","food_id":"bb400000-0000-4000-8000-0000000000d1","confidence":"estimated","grams":100}]'::jsonb);
  perform test_helpers.ok(r2.name = 'Mano sumuštinis' and r2.food_id is not null and r2.kcal_per100 = 200, '(h) own food as before');
  select * into r2 from public.log_meal(gen_random_uuid(), '2027-09-01', 'pietus', 'manual', '[{"client_id":"c4000000-0000-4000-8000-00000000000c","name":"Laisvas tekstas","confidence":"unclear","grams":80,"kcal_per100":120}]'::jsonb);
  perform test_helpers.ok(r2.name = 'Laisvas tekstas' and r2.kcal_per100 = 120, '(h) free text as before');
end $$;

-- (i) rights and shape as before
reset role;
do $$
begin
  perform test_helpers.ok(has_function_privilege('authenticated', 'public.log_meal(uuid, date, text, text, jsonb, text)', 'execute')
    and not has_function_privilege('anon', 'public.log_meal(uuid, date, text, text, jsonb, text)', 'execute')
    and not has_function_privilege('public', 'public.log_meal(uuid, date, text, text, jsonb, text)', 'execute'), '(i) only signed-in people can call log_meal');
  perform test_helpers.ok((select not prosecdef and prolang = (select oid from pg_language where lanname = 'plpgsql') and provolatile = 'v' and proconfig = array['search_path=""']
    from pg_proc where oid = 'public.log_meal(uuid, date, text, text, jsonb, text)'::regprocedure), '(i) security invoker, plpgsql, volatile, search_path empty');
  perform test_helpers.ok((select count(*) from pg_proc where proname = 'log_meal' and pronamespace = 'public'::regnamespace) = 1, '(i) one log_meal only');
end $$;

rollback;
