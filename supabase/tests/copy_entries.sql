-- R7: copy_entries / copy_preview. One transaction, rolled back. Made-up people, products and entries.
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
  ('bb500000-0000-4000-8000-0000000000a1', 'cp1@example.invalid'),
  ('bb500000-0000-4000-8000-0000000000a2', 'cp2@example.invalid');

set local role service_role;
insert into public.off_foods (id, barcode, name, kcal_per100, carbs_g_per100, license, source_url, source_version, import_batch, basis, package_ml)
  values ('bb500000-0000-4000-8000-0000000000f1', '99900000000501', 'Bandomasis gėrimas OFF', 42, 10.6, 'ODbL', 'https://example.invalid/1', 'v1',
          'bb500000-0000-4000-8000-0000000000b1', 'ml', 330);
reset role;

select set_config('request.jwt.claims', '{"sub":"bb500000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  fg uuid := 'bb500000-0000-4000-8000-0000000000e1';
  fm uuid := 'bb500000-0000-4000-8000-0000000000e2';
  fgone uuid := 'bb500000-0000-4000-8000-0000000000e3';
  off uuid := 'bb500000-0000-4000-8000-0000000000f1';
  ref uuid;
  s1 uuid := 'bb500000-0000-4000-8000-000000000101';   -- own food, photo with AI fields
  s2 uuid := 'bb500000-0000-4000-8000-000000000102';   -- free text, whole-portion values only, no grams
  s3 uuid := 'bb500000-0000-4000-8000-000000000103';   -- USDA with portion and note
  s4 uuid := 'bb500000-0000-4000-8000-000000000104';   -- own drink in ml
  s5 uuid := 'bb500000-0000-4000-8000-000000000105';   -- OFF drink in ml (its unit changes later)
  s6 uuid := 'bb500000-0000-4000-8000-000000000106';   -- product later deleted
  s7 uuid := 'bb500000-0000-4000-8000-000000000107';   -- deleted entry
  all_ids uuid[];
  b1 uuid := 'bb500000-0000-4000-8000-0000000000c1';
  b2 uuid := 'bb500000-0000-4000-8000-0000000000c2';
  b3 uuid := 'bb500000-0000-4000-8000-0000000000c3';
  b4 uuid := 'bb500000-0000-4000-8000-0000000000c4';
  r record; c public.log_entries; o public.log_entries; n int; n_before int; ids_first uuid[]; ids_again uuid[];
begin
  insert into public.foods (id, name, kcal_per100, protein_g_per100) values (fg, 'Bandomoji duona', 250, 8);
  insert into public.foods (id, name, basis, kcal_per100, package_ml) values (fm, 'Bandomoji kola', 'ml', 42, 330);
  insert into public.foods (id, name, kcal_per100) values (fgone, 'Bandomasis sausainis', 480);
  select id into ref from public.reference_foods order by id limit 1;

  insert into public.log_entries (id, client_id, local_date, eaten_at, meal, method, name, food_id, confidence, grams, kcal_per100, protein_g_per100,
                                  ai_model, ai_grams_estimate, ai_eaten_fraction, created_at)
    values (s1, gen_random_uuid(), '2026-12-19', '2026-12-19 08:30+02', 'pusryciai', 'photo', 'Bandomoji duona', fg, 'unclear', 150, 250, 8,
            'test-model', 200, 0.75, '2026-12-19 08:31+02');
  insert into public.log_entries (id, client_id, local_date, meal, method, name, confidence, kcal, protein_g, note, created_at)
    values (s2, gen_random_uuid(), '2026-12-19', 'pusryciai', 'manual', 'Kava restorane', 'unclear', 650, 30, 'apie', '2026-12-19 08:32+02');
  insert into public.log_entries (id, client_id, local_date, meal, method, name, reference_food_id, confidence, grams, portion_label, portion_count,
                                  kcal_per100, fat_g_per100, note, created_at)
    values (s3, gen_random_uuid(), '2026-12-19', 'pusryciai', 'manual', 'Bandomasis USDA', ref, 'verified', 120, 'riekė', 2, 90, 1.5, 'su sviestu', '2026-12-19 08:33+02');
  insert into public.log_entries (id, client_id, local_date, meal, method, name, food_id, confidence, basis, ml, kcal_per100, carbs_g_per100, created_at)
    values (s4, gen_random_uuid(), '2026-12-19', 'pusryciai', 'manual', 'Bandomoji kola', fm, 'estimated', 'ml', 330, 42, 10.6, '2026-12-19 08:34+02');
  insert into public.log_entries (id, client_id, local_date, meal, method, name, off_food_id, confidence, basis, ml, kcal_per100, created_at)
    values (s5, gen_random_uuid(), '2026-12-19', 'pusryciai', 'barcode', 'Bandomasis gėrimas OFF', off, 'estimated', 'ml', 250, 42, '2026-12-19 08:35+02');
  insert into public.log_entries (id, client_id, local_date, meal, method, name, food_id, confidence, grams, kcal_per100, created_at)
    values (s6, gen_random_uuid(), '2026-12-19', 'pusryciai', 'manual', 'Bandomasis sausainis', fgone, 'estimated', 30, 480, '2026-12-19 08:36+02');
  insert into public.log_entries (id, client_id, local_date, meal, method, name, confidence, kcal, deleted_at)
    values (s7, gen_random_uuid(), '2026-12-19', 'pusryciai', 'manual', 'Ištrintas', 'estimated', 100, now());
  update public.foods set deleted_at = now() where id = fgone;
  all_ids := array[s1, s2, s3, s4, s5, s6];

end $$;
reset role;

-- the OFF product changes unit after a refresh of its copy (server write)
set local role service_role;
update public.off_foods set basis = 'g', package_ml = null, serving_g = 330, kcal_per100 = 44 where id = 'bb500000-0000-4000-8000-0000000000f1';
reset role;
select set_config('request.jwt.claims', '{"sub":"bb500000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  fg uuid := 'bb500000-0000-4000-8000-0000000000e1';
  fm uuid := 'bb500000-0000-4000-8000-0000000000e2';
  fgone uuid := 'bb500000-0000-4000-8000-0000000000e3';
  off uuid := 'bb500000-0000-4000-8000-0000000000f1';
  ref uuid;
  s1 uuid := 'bb500000-0000-4000-8000-000000000101';   -- own food, photo with AI fields
  s2 uuid := 'bb500000-0000-4000-8000-000000000102';   -- free text, whole-portion values only, no grams
  s3 uuid := 'bb500000-0000-4000-8000-000000000103';   -- USDA with portion and note
  s4 uuid := 'bb500000-0000-4000-8000-000000000104';   -- own drink in ml
  s5 uuid := 'bb500000-0000-4000-8000-000000000105';   -- OFF drink in ml (its unit changes later)
  s6 uuid := 'bb500000-0000-4000-8000-000000000106';   -- product later deleted
  s7 uuid := 'bb500000-0000-4000-8000-000000000107';   -- deleted entry
  all_ids uuid[];
  b1 uuid := 'bb500000-0000-4000-8000-0000000000c1';
  b2 uuid := 'bb500000-0000-4000-8000-0000000000c2';
  b3 uuid := 'bb500000-0000-4000-8000-0000000000c3';
  b4 uuid := 'bb500000-0000-4000-8000-0000000000c4';
  r record; c public.log_entries; o public.log_entries; n int; n_before int; ids_first uuid[]; ids_again uuid[];
begin
  select id into ref from public.reference_foods order by id limit 1;
  all_ids := array[s1, s2, s3, s4, s5, s6];

  -- preview: what is found, what will lose its link
  select count(*) into n from public.copy_preview(all_ids || s7) where can_copy;
  perform test_helpers.ok(n = 6, 'preview: six found, the deleted one is not');
  perform test_helpers.ok((select can_copy from public.copy_preview(array[s7])) = false, 'a deleted entry is not found');
  perform test_helpers.ok((select link_cut from public.copy_preview(array[s5])) = true, 'preview: the OFF entry with a changed unit loses its link');
  perform test_helpers.ok((select count(*) from public.copy_preview(all_ids) where link_cut) = 1, 'preview: only that one');
  perform test_helpers.ok((select source_id from public.copy_preview(array[s2, s1]) limit 1) = s2, 'preview keeps the order asked');

  -- the copy, keeping each entry in its own meal (a whole day to another day)
  select count(*) into n_before from public.log_entries;
  select array_agg(id order by created_at, id) into ids_first from public.copy_entries(b1, all_ids, '2026-12-20');
  perform test_helpers.ok(array_length(ids_first, 1) = 6, 'six copies');
  perform test_helpers.ok((select count(*) from public.log_entries) = n_before + 6, 'six rows were added, nothing else');
  perform test_helpers.ok((select count(*) from public.log_entries where batch_id = b1 and method = 'copy' and local_date = '2026-12-20'
    and meal = 'pusryciai' and eaten_at is null and deleted_at is null) = 6, 'copies: method copy, the chosen day, own meal, eaten_at empty');

  -- values are the entry's own copy
  select * into o from public.log_entries where id = s1;
  select * into c from public.log_entries where batch_id = b1 and name = 'Bandomoji duona';
  perform test_helpers.ok(c.food_id = fg and c.grams = 150 and c.basis = 'g' and c.kcal_per100 = 250 and c.kcal = o.kcal and c.protein_g = o.protein_g and c.confidence = 'unclear',
    'own food: link, grams, per 100, sums and confidence are kept');
  perform test_helpers.ok(c.ai_model = 'test-model' and c.ai_grams_estimate = 200 and c.ai_eaten_fraction = 0.75, 'the AI fields are kept');
  perform test_helpers.ok(c.id <> o.id and c.client_id <> o.client_id and c.created_at > o.created_at, 'a new row');

  -- whole-portion values without grams stay exactly the same
  select * into c from public.log_entries where batch_id = b1 and name = 'Kava restorane';
  perform test_helpers.ok(c.grams is null and c.food_id is null and c.kcal = 650 and c.protein_g = 30 and c.note = 'apie' and c.confidence = 'unclear',
    'free text without grams: same sums, note and confidence');
  select * into c from public.log_entries where batch_id = b1 and name = 'Bandomasis USDA';
  perform test_helpers.ok(c.reference_food_id = ref and c.grams = 120 and c.portion_label = 'riekė' and c.portion_count = 2 and c.note = 'su sviestu' and c.confidence = 'verified',
    'USDA entry: portion, note and confidence');
  select * into c from public.log_entries where batch_id = b1 and name = 'Bandomoji kola';
  perform test_helpers.ok(c.basis = 'ml' and c.ml = 330 and c.grams is null and c.food_id = fm, 'ml entry stays in ml');
  -- the OFF entry whose product now is in grams: copied without the link
  select * into c from public.log_entries where batch_id = b1 and name = 'Bandomasis gėrimas OFF';
  perform test_helpers.ok(c.off_food_id is null and c.basis = 'ml' and c.ml = 250 and c.kcal_per100 = 42 and c.kcal = 105, 'OFF entry with a changed unit: no link, name, values and amount stay');
  -- the entry of a deleted product keeps the link
  select * into c from public.log_entries where batch_id = b1 and name = 'Bandomasis sausainis';
  perform test_helpers.ok(c.food_id = fgone and c.grams = 30 and c.kcal_per100 = 480, 'deleted product: copied with the old values');
  -- the sums of the day match
  perform test_helpers.ok((select sum(kcal) from public.log_entries where batch_id = b1) =
    (select sum(kcal) from public.log_entries where id = any (all_ids)), 'sums of the copy equal the sums of the source');
  -- the order of the day is kept
  perform test_helpers.ok((select array_agg(name order by created_at, id) from public.log_entries where batch_id = b1) =
    (select array_agg(name order by created_at, id) from public.log_entries where id = any (all_ids)), 'order kept');

  -- a later change of the source or of its product does not change the copy
  update public.foods set kcal_per100 = 999 where id = fg;
  update public.log_entries set grams = 10 where id = s1;
  perform test_helpers.ok((select kcal_per100 from public.log_entries where batch_id = b1 and food_id = fg) = 250
    and (select grams from public.log_entries where batch_id = b1 and food_id = fg) = 150, 'a later change does not touch the copy');
  update public.log_entries set grams = 150 where id = s1;

  -- retry: the same batch gives the same copies, no duplicates
  select array_agg(id order by created_at, id) into ids_again from public.copy_entries(b1, all_ids, '2026-12-20');
  perform test_helpers.ok(ids_again = ids_first, 'retry returns the same copies');
  perform test_helpers.ok((select count(*) from public.log_entries where batch_id = b1) = 6, 'no duplicates after a retry');
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(%L, %L, '2026-12-21')$q$, b1, all_ids), array['PT409']);
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(%L, %L, '2026-12-20', 'vakariene')$q$, b1, all_ids), array['PT409']);
  -- a retry still works when a source was deleted in the meantime
  update public.log_entries set deleted_at = now() where id = s6;
  perform test_helpers.ok((select count(*) from public.copy_entries(b1, all_ids, '2026-12-20')) = 6, 'retry works even if a source was deleted after the first call');
  update public.log_entries set deleted_at = null where id = s6;

  -- a new batch makes new copies; a target meal puts everything into it; the future is allowed
  perform test_helpers.ok((select count(*) from public.copy_entries(b2, all_ids, '2027-01-05', 'vakariene')) = 6, 'new batch, new copies');
  perform test_helpers.ok((select count(*) from public.log_entries where batch_id = b2 and meal = 'vakariene' and local_date = '2027-01-05') = 6, 'the target meal and a day in the future');
  -- copy into a meal that already has entries adds to it
  perform test_helpers.ok((select count(*) from public.copy_entries(b3, array[s1], '2027-01-05', 'vakariene')) = 1, 'added to a meal that has entries');
  perform test_helpers.ok((select count(*) from public.log_entries where local_date = '2027-01-05' and meal = 'vakariene' and deleted_at is null) = 7, 'seven in that meal now');
  -- a copy of a copy
  perform test_helpers.ok((select count(*) from public.copy_entries(b4, (select array_agg(id) from public.log_entries where batch_id = b3), '2027-01-06')) = 1, 'a copy can be copied');

  -- undo: the batch is deleted, nothing else
  update public.log_entries set deleted_at = now() where batch_id = b2 and deleted_at is null;
  perform test_helpers.ok((select count(*) from public.log_entries where batch_id = b2 and deleted_at is null) = 0, 'the undone copies are deleted');
  perform test_helpers.ok((select count(*) from public.log_entries where id = any (all_ids) and deleted_at is null) = 6
    and (select count(*) from public.log_entries where batch_id = b1 and deleted_at is null) = 6, 'sources and other copies are untouched');

  -- refusals write nothing
  select count(*) into n_before from public.log_entries;
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(gen_random_uuid(), %L, '2026-12-20')$q$, array[s1, s7]), array['PT404']);    -- a deleted source
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(gen_random_uuid(), %L, '2026-12-20')$q$, array[s1, gen_random_uuid()]), array['PT404']);
  perform test_helpers.expect_error($q$select * from public.copy_entries(gen_random_uuid(), array[]::uuid[], '2026-12-20')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.copy_entries(gen_random_uuid(), null, '2026-12-20')$q$, array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(gen_random_uuid(), %L, '2026-12-20')$q$, array[s1, s1]), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(gen_random_uuid(), %L, '2026-12-20', 'brunch')$q$, array[s1]), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(gen_random_uuid(), %L, null)$q$, array[s1]), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(null, %L, '2026-12-20')$q$, array[s1]), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(gen_random_uuid(), %L, '1999-01-01')$q$, array[s1]), array['23514']);
  perform test_helpers.expect_error(format($q$select * from public.copy_entries(gen_random_uuid(), (select array_agg(gen_random_uuid()) from generate_series(1, 61)), '2026-12-20')$q$), array['PT400']);
  perform test_helpers.ok((select count(*) from public.log_entries) = n_before, 'all refusals changed nothing');

  -- the rules of the new method: AI fields stay forbidden for the others
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, method, name, confidence, kcal, ai_model, ai_grams_estimate) values (gen_random_uuid(), 'pietus', 'manual', 'x', 'estimated', 1, 'm', 100)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, method, name, confidence, kcal) values (gen_random_uuid(), 'pietus', 'unknown', 'x', 'estimated', 1)$q$, array['23514']);
end $$;
reset role;

-- the other person: sees nothing, copies nothing
select set_config('request.jwt.claims', '{"sub":"bb500000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.log_entries) = 0, 'the other person sees no entries');
  perform test_helpers.expect_error($q$select * from public.copy_entries(gen_random_uuid(), array['bb500000-0000-4000-8000-000000000101']::uuid[], '2026-12-20')$q$, array['PT404']);
  perform test_helpers.ok((select can_copy from public.copy_preview(array['bb500000-0000-4000-8000-000000000101']::uuid[])) = false, 'preview does not find another person''s entry');
  perform test_helpers.ok((select count(*) from public.log_entries) = 0, 'and nothing was written');
end $$;
reset role;

-- rights: signed-in people only
do $$
begin
  perform test_helpers.ok(has_function_privilege('authenticated', 'public.copy_entries(uuid,uuid[],date,text)', 'execute')
    and has_function_privilege('authenticated', 'public.copy_preview(uuid[])', 'execute'), 'signed-in people may call them');
  perform test_helpers.ok(not has_function_privilege('anon', 'public.copy_entries(uuid,uuid[],date,text)', 'execute')
    and not has_function_privilege('anon', 'public.copy_preview(uuid[])', 'execute'), 'visitors may not');
  perform test_helpers.ok(not exists (select 1 from pg_proc p, lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.proname in ('copy_entries', 'copy_preview') and a.grantee = 0), 'PUBLIC has no right on them');
end $$;
select set_config('request.jwt.claims', '', true);
set local role authenticated;
select test_helpers.expect_error($q$select * from public.copy_entries(gen_random_uuid(), array[gen_random_uuid()], '2026-12-20')$q$, array['PT401', '42501']);
select test_helpers.expect_error($q$select * from public.copy_preview(array[gen_random_uuid()])$q$, array['PT401', '42501']);
reset role;

rollback;
select 'copy_entries: OK';
