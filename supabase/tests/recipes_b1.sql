-- R6 B1: recipe_per100, save_recipe, the recipe branch of log_meal, recipes in recent_foods / frequent_foods, rights.
-- One transaction, rolled back. Made-up people and products.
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
create function test_helpers.expect_msg(stmt text, msg text) returns void language plpgsql as $$
declare got text;
begin
  begin
    execute stmt;
  exception when others then
    get stacked diagnostics got = message_text;
    if got = msg then return; end if;
    raise exception 'TEST FAILED: expected the error "%" but got "%": %', msg, got, stmt;
  end;
  raise exception 'TEST FAILED: expected the error "%" but the statement worked: %', msg, stmt;
end $$;
grant execute on function test_helpers.ok(boolean, text), test_helpers.expect_error(text, text[]), test_helpers.expect_msg(text, text) to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('bb800000-0000-4000-8000-0000000000a1', 'rb1@example.invalid'),
  ('bb800000-0000-4000-8000-0000000000a2', 'rb2@example.invalid');

-- a USDA food (fiber unknown on purpose) and an Open Food Facts food
insert into public.reference_foods (id, source_id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, salt_g_per100,
  license, source_url, source_version, import_batch)
values ('bb800000-0000-4000-8000-0000000000c1', 'TEST-RB1', 'Bandomieji ryžiai', 100, 10, 5, 20, null, 1, 'CC0', 'https://example.invalid/r', 'v1',
        'bb800000-0000-4000-8000-0000000000b1');
set local role service_role;
insert into public.off_foods (id, barcode, name, kcal_per100, protein_g_per100, license, source_url, source_version, import_batch)
  values ('bb800000-0000-4000-8000-0000000000f1', '99900000000301', 'Bandomasis sviestas OFF', 400, 1, 'ODbL', 'https://example.invalid/o', 'v1',
          'bb800000-0000-4000-8000-0000000000b1');
reset role;

-- ---------- person 1: foods, a recipe, its values ----------
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  c_ref constant uuid := 'bb800000-0000-4000-8000-0000000000c1';
  c_off constant uuid := 'bb800000-0000-4000-8000-0000000000f1';
  fv uuid := 'bb800000-0000-4000-8000-0000000000e1';   -- own, checked against a label: kcal 200
  fn uuid := 'bb800000-0000-4000-8000-0000000000e2';   -- own, kcal unknown
  fai uuid := 'bb800000-0000-4000-8000-0000000000e3';  -- own, AI guess
  fml uuid := 'bb800000-0000-4000-8000-0000000000e4';  -- own, in ml
  fat uuid := 'bb800000-0000-4000-8000-0000000000e5';  -- own, almost pure fat
  ra uuid := 'bb800000-0000-4000-8000-000000000a01';
  i1 uuid := 'bb800000-0000-4000-8000-000000000a11';
  i2 uuid := 'bb800000-0000-4000-8000-000000000a12';
  i3 uuid := 'bb800000-0000-4000-8000-000000000a13';
  p record;
  r public.recipes;
  n integer;
begin
  insert into public.foods (id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, value_origin)
    values (fv, 'Bandomoji pasta', 200, 4, 2, 40, 1, 'label');
  update public.foods set verification = 'verified' where id = fv;
  insert into public.foods (id, name, kcal_per100, protein_g_per100, value_origin) values (fn, 'Bandomasis padažas', null, 5, 'manual');
  insert into public.foods (id, name, kcal_per100, value_origin) values (fai, 'Bandomasis vertinimas', 80, 'ai_guess');
  insert into public.foods (id, name, kcal_per100, basis, value_origin) values (fml, 'Bandomasis pienas', 45, 'ml', 'manual');
  insert into public.foods (id, name, kcal_per100, fat_g_per100, value_origin) values (fat, 'Bandomieji riebalai', 800, 90, 'manual');

  -- 1. save_recipe creates; the same call again changes nothing more
  select * into r from public.save_recipe(ra, 'Bandomoji sriuba', 4, null, false, null, jsonb_build_array(
    jsonb_build_object('item_id', i1, 'reference_food_id', c_ref, 'grams', 100),
    jsonb_build_object('item_id', i2, 'food_id', fv, 'grams', 200)));
  perform test_helpers.ok(r.id = ra and r.name = 'Bandomoji sriuba' and r.servings = 4 and r.weighed = false, 'save_recipe gives the recipe back');
  perform public.save_recipe(ra, 'Bandomoji sriuba', 4, null, false, null, jsonb_build_array(
    jsonb_build_object('item_id', i1, 'reference_food_id', c_ref, 'grams', 100),
    jsonb_build_object('item_id', i2, 'food_id', fv, 'grams', 200)));
  perform test_helpers.ok((select count(*) from public.recipes) = 1 and (select count(*) from public.recipe_items where deleted_at is null) = 2, 'the same call again: still one recipe and two ingredients');

  -- 2. values: weight is only the sum of the raw ingredients (300 g): an assumption; unknown fiber (one ingredient does not know it) stays null
  select * into p from public.recipe_per100(ra);
  perform test_helpers.ok(p.items = 2 and p.ml_items = 0 and p.weight_g = 300 and p.weight_is_assumed and p.portion_g = 75, 'weight: the sum, an assumption, 75 g a serving');
  perform test_helpers.ok(p.kcal_per100 = 166.7 and p.protein_g_per100 = 6 and p.fat_g_per100 = 3 and p.carbs_g_per100 = 33.333, 'values per 100 g of the dish');
  perform test_helpers.ok(p.fiber_g_per100 is null, 'one ingredient does not know the fiber: the dish does not know it (never a smaller number)');
  perform test_helpers.ok(p.confidence = 'estimated' and not p.values_impossible, 'without a final weight the recipe is at most estimated');

  -- 3. the final weight and the tick: "verified" only when both are there and every ingredient is verified
  perform public.save_recipe(ra, 'Bandomoji sriuba', 4, 250, false, null, jsonb_build_array(
    jsonb_build_object('item_id', i1, 'reference_food_id', c_ref, 'grams', 100), jsonb_build_object('item_id', i2, 'food_id', fv, 'grams', 200)));
  select * into p from public.recipe_per100(ra);
  perform test_helpers.ok(p.weight_g = 250 and not p.weight_is_assumed and p.kcal_per100 = 200 and p.confidence = 'estimated', 'final weight but not weighed: estimated');
  perform public.save_recipe(ra, 'Bandomoji sriuba', 4, 250, true, null, jsonb_build_array(
    jsonb_build_object('item_id', i1, 'reference_food_id', c_ref, 'grams', 100), jsonb_build_object('item_id', i2, 'food_id', fv, 'grams', 200)));
  select * into p from public.recipe_per100(ra);
  perform test_helpers.ok(p.confidence = 'verified' and p.weighed, 'every ingredient verified + final weight + weighed = verified');
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, true, null, '[{"item_id":"%s","food_id":"%s","grams":10}]')$q$, ra, i1, fv), array['PT400']);  -- weighed without a final weight

  -- an Open Food Facts ingredient is never verified; an unchecked own food is estimated; an AI guess is unclear
  perform public.save_recipe(ra, 'Bandomoji sriuba', 4, 250, true, null, jsonb_build_array(
    jsonb_build_object('item_id', i1, 'reference_food_id', c_ref, 'grams', 100), jsonb_build_object('item_id', i2, 'food_id', fv, 'grams', 200),
    jsonb_build_object('item_id', i3, 'off_food_id', c_off, 'grams', 10)));
  select * into p from public.recipe_per100(ra);
  perform test_helpers.ok(p.confidence = 'estimated', 'one Open Food Facts ingredient: not verified');
  perform public.save_recipe(ra, 'Bandomoji sriuba', 4, 250, true, null, jsonb_build_array(
    jsonb_build_object('item_id', i1, 'reference_food_id', c_ref, 'grams', 100), jsonb_build_object('item_id', i2, 'food_id', fv, 'grams', 200),
    jsonb_build_object('item_id', 'bb800000-0000-4000-8000-000000000a14', 'food_id', fai, 'grams', 10)));
  select * into p from public.recipe_per100(ra);
  perform test_helpers.ok(p.confidence = 'unclear', 'an AI guess ingredient makes the recipe unclear');
  perform test_helpers.ok((select count(*) from public.recipe_items where recipe_id = ra and deleted_at is not null) = 1, 'the Open Food Facts ingredient that was not in the list is marked deleted');

  -- 4. editing: grams, a removed ingredient, a new one; a retry; the product of an ingredient cannot change
  perform public.save_recipe(ra, 'Bandomoji sriuba 2', 6, 250, true, 'pastaba', jsonb_build_array(
    jsonb_build_object('item_id', i1, 'reference_food_id', c_ref, 'grams', 150), jsonb_build_object('item_id', i3, 'off_food_id', c_off, 'grams', 20)));
  perform test_helpers.ok((select name from public.recipes where id = ra) = 'Bandomoji sriuba 2' and (select note from public.recipes where id = ra) = 'pastaba', 'the recipe was edited, not copied');
  perform test_helpers.ok((select count(*) from public.recipes) = 1, 'still one recipe after the edit');
  perform test_helpers.ok((select grams from public.recipe_items where id = i1) = 150 and (select deleted_at from public.recipe_items where id = i2) is not null
    and (select deleted_at from public.recipe_items where id = i3) is null, 'edit: grams changed, i2 removed, i3 back');
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":10}]')$q$, ra, i1, fv), array['PT409']);
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":10},{"item_id":"%s","food_id":"%s","grams":5}]')$q$, ra, i1, fv, i1, fv), array['PT400']);  -- the same item twice

  -- 5. what is refused
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[]')$q$, gen_random_uuid()), array['PT400']);  -- empty
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, '  ', 1, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":10}]')$q$, gen_random_uuid(), gen_random_uuid(), fv), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 0, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":10}]')$q$, gen_random_uuid(), gen_random_uuid(), fv), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":0}]')$q$, gen_random_uuid(), gen_random_uuid(), fv), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":10,"kcal":5}]')$q$, gen_random_uuid(), gen_random_uuid(), fv), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[{"item_id":"%s","grams":10}]')$q$, gen_random_uuid(), gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":10}]')$q$, gen_random_uuid(), gen_random_uuid(), gen_random_uuid()), array['PT404']);  -- no such food
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":100}]')$q$, gen_random_uuid(), gen_random_uuid(), fml), array['PT400']);  -- an ingredient in ml
  perform test_helpers.ok((select count(*) from public.recipes) = 1, 'nothing was left behind by the refused calls');

  -- 6. null in one ingredient: only that value is unknown
  perform public.save_recipe('bb800000-0000-4000-8000-000000000a02', 'Bandomasis troškinys', 2, 400, false, null, jsonb_build_array(
    jsonb_build_object('item_id', gen_random_uuid(), 'reference_food_id', c_ref, 'grams', 200), jsonb_build_object('item_id', gen_random_uuid(), 'food_id', fn, 'grams', 100)));
  select * into p from public.recipe_per100('bb800000-0000-4000-8000-000000000a02');
  perform test_helpers.ok(p.kcal_per100 is null and p.protein_g_per100 = 6.25, 'kcal unknown in one ingredient: the dish kcal is null (not a number from the rest); protein is known: (20+5)*100/400');

  -- 7. a deleted own food still counts (history rule); a deleted ingredient row does not
  update public.foods set deleted_at = now() where id = fv;
  perform public.save_recipe('bb800000-0000-4000-8000-000000000a03', 'Bandomasis patiekalas', 1, null, false, null, jsonb_build_array(
    jsonb_build_object('item_id', 'bb800000-0000-4000-8000-000000000a31', 'reference_food_id', c_ref, 'grams', 100)));
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":10}]')$q$, gen_random_uuid(), gen_random_uuid(), fv), array['PT404']);  -- a deleted food cannot be added
  update public.foods set deleted_at = null where id = fv;

  -- 8. an empty recipe (every ingredient deleted in the table) has no values and cannot be logged
  update public.recipe_items set deleted_at = now() where recipe_id = 'bb800000-0000-4000-8000-000000000a03';
  select * into p from public.recipe_per100('bb800000-0000-4000-8000-000000000a03');
  perform test_helpers.ok(p.items = 0 and p.kcal_per100 is null and p.confidence = 'unclear', 'an empty recipe: nothing known');
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"bb800000-0000-4000-8000-000000000a03","grams":100}]')$q$, gen_random_uuid()), array['PT400']);

  -- 9. impossible values (more fat in the dish than the dish weighs) are refused when logging
  perform public.save_recipe('bb800000-0000-4000-8000-000000000a04', 'Neįmanomas', 1, 100, false, null, jsonb_build_array(
    jsonb_build_object('item_id', gen_random_uuid(), 'food_id', fat, 'grams', 1000)));
  select * into p from public.recipe_per100('bb800000-0000-4000-8000-000000000a04');
  perform test_helpers.ok(p.values_impossible, 'the flag is set');
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"bb800000-0000-4000-8000-000000000a04","grams":100}]')$q$, gen_random_uuid()), array['PT400']);

  -- a recipe that does not exist, a deleted one
  perform test_helpers.expect_error(format($q$select * from public.recipe_per100(%L)$q$, gen_random_uuid()), array['PT404']);
  perform test_helpers.expect_error('select * from public.recipe_per100(null)', array['PT404']);
  update public.recipes set deleted_at = now() where id = 'bb800000-0000-4000-8000-000000000a04';
  perform test_helpers.expect_error($q$select * from public.recipe_per100('bb800000-0000-4000-8000-000000000a04')$q$, array['PT404']);
  perform test_helpers.expect_error($q$select public.save_recipe('bb800000-0000-4000-8000-000000000a04', 'x', 1, null, false, null, '[{"item_id":"bb800000-0000-4000-8000-000000000a99","food_id":"bb800000-0000-4000-8000-0000000000e5","grams":10}]')$q$, array['PT404']);
end $$;

-- ---------- person 1: logging a recipe ----------
do $$
declare
  ra uuid := 'bb800000-0000-4000-8000-000000000a01';
  i1 uuid := 'bb800000-0000-4000-8000-000000000a11';
  i3 uuid := 'bb800000-0000-4000-8000-000000000a13';
  c_ref constant uuid := 'bb800000-0000-4000-8000-0000000000c1';
  fv uuid := 'bb800000-0000-4000-8000-0000000000e1';
  b uuid := gen_random_uuid();
  cid uuid := gen_random_uuid();
  e public.log_entries;
  e2 public.log_entries;
  t date := public.vilnius_today();
  p record;
begin
  -- the recipe: rice 100 g + pasta 200 g, final weight 250 g, weighed, 5 servings (50 g each): everything verified
  perform public.save_recipe(ra, 'Bandomoji sriuba', 5, 250, true, null, jsonb_build_array(
    jsonb_build_object('item_id', i1, 'reference_food_id', c_ref, 'grams', 100), jsonb_build_object('item_id', 'bb800000-0000-4000-8000-000000000a12', 'food_id', fv, 'grams', 200)));

  -- by grams: the values come from the server; the claim too
  select * into e from public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', cid, 'recipe_id', ra, 'grams', 150, 'note', 'mano pastaba')));
  perform test_helpers.ok(e.recipe_id = ra and e.name = 'Bandomoji sriuba' and e.grams = 150 and e.basis = 'g' and e.ml is null, 'entry: recipe, name, grams');
  perform test_helpers.ok(e.kcal_per100 = 200 and e.kcal = 300 and e.protein_g_per100 = 7.2, 'entry: values per 100 g of the dish and the total (150 g x 200 / 100)');
  perform test_helpers.ok(e.fiber_g_per100 is null and e.fiber_g is null, 'entry: unknown stays null');
  perform test_helpers.ok(e.confidence = 'verified' and e.note = 'mano pastaba' and e.portion_label is null, 'entry: verified by the server, only the person''s note');

  -- a retry gives the same entry; editing the recipe in between changes neither the retry nor the old entry
  perform public.save_recipe(ra, 'Bandomoji sriuba', 5, 400, true, null, jsonb_build_array(
    jsonb_build_object('item_id', i1, 'reference_food_id', c_ref, 'grams', 100), jsonb_build_object('item_id', 'bb800000-0000-4000-8000-000000000a12', 'food_id', fv, 'grams', 200)));
  select * into e2 from public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', cid, 'recipe_id', ra, 'grams', 150, 'note', 'mano pastaba')));
  perform test_helpers.ok(e2.id = e.id and e2.kcal_per100 = 200, 'a retry after the recipe was edited: the same entry');
  perform test_helpers.ok((select count(*) from public.log_entries where recipe_id = ra) = 1, 'no second entry');
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, %L, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":160}]')$q$, b, t, cid, ra), array['PT409']);  -- the same client_id with another amount

  -- by servings: the weight of a serving comes from the recipe (400 g / 5 = 80 g), the label says "porcija"
  select * into e from public.log_meal(gen_random_uuid(), t, 'vakariene', 'manual', jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'recipe_id', ra, 'portion_count', 1.5)));
  perform test_helpers.ok(e.grams = 120 and e.portion_label = 'porcija' and e.portion_count = 1.5 and e.kcal_per100 = 125 and e.kcal = 150, 'servings: 1.5 x 80 g = 120 g, the new final weight');
  perform test_helpers.ok(e.note is null and e.confidence = 'verified', 'weight known: no assumption note');

  -- without a final weight the weight of a serving is an assumption: said in the note, never verified
  perform public.save_recipe('bb800000-0000-4000-8000-000000000a05', 'Be svorio', 2, null, false, null, jsonb_build_array(
    jsonb_build_object('item_id', gen_random_uuid(), 'reference_food_id', c_ref, 'grams', 300)));
  select * into p from public.recipe_per100('bb800000-0000-4000-8000-000000000a05');
  perform test_helpers.ok(p.weight_g = 300 and p.weight_is_assumed and p.portion_g = 150, 'preview: the weight is an assumption (the confirmation shows it)');
  select * into e from public.log_meal(gen_random_uuid(), t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'recipe_id', 'bb800000-0000-4000-8000-000000000a05', 'portion_count', 1, 'note', 'viena')));
  perform test_helpers.ok(e.grams = 150 and e.confidence = 'estimated' and e.note like 'viena Receptas be galutinio svorio%' and e.note like '%300 g%', 'portions without a final weight: the assumption is written in the note, estimated');
  select * into e from public.log_meal(gen_random_uuid(), t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'recipe_id', 'bb800000-0000-4000-8000-000000000a05', 'grams', 100)));
  perform test_helpers.ok(e.note like 'Receptas be galutinio svorio%' and e.grams = 100, 'by grams too: the values per 100 g rest on the assumed weight');

  -- the claim, the name and the values are never taken from the caller; units and mixes are refused
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":100,"confidence":"verified"}]')$q$, gen_random_uuid(), ra), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":100,"name":"kitas"}]')$q$, gen_random_uuid(), ra), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":100,"kcal_per100":1}]')$q$, gen_random_uuid(), ra), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","ml":100}]')$q$, gen_random_uuid(), ra), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":100,"portion_count":1}]')$q$, gen_random_uuid(), ra), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s"}]')$q$, gen_random_uuid(), ra), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","food_id":"%s","grams":100}]')$q$, gen_random_uuid(), ra, fv), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","portion_id":"%s","grams":100}]')$q$, gen_random_uuid(), ra, gen_random_uuid()), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":100}]')$q$, gen_random_uuid(), gen_random_uuid()), array['PT404']);

  -- a recipe with an ingredient that is in ml now: unknown values, never grams x 100 ml values; the entry says it
  perform public.save_recipe('bb800000-0000-4000-8000-000000000a06', 'Su ml', 1, 200, false, null, jsonb_build_array(
    jsonb_build_object('item_id', gen_random_uuid(), 'reference_food_id', c_ref, 'grams', 100),
    jsonb_build_object('item_id', 'bb800000-0000-4000-8000-000000000a61', 'off_food_id', 'bb800000-0000-4000-8000-0000000000f1', 'grams', 100)));
  select * into p from public.recipe_per100('bb800000-0000-4000-8000-000000000a06');
  perform test_helpers.ok(p.kcal_per100 = 250 and p.ml_items = 0, 'before the change the Open Food Facts food counts as grams: (100 + 400) kcal / 200 g');
end $$;
reset role;

-- the Open Food Facts food is now sold per 100 ml (only the server may change that)
set local role service_role;
update public.off_foods set basis = 'ml', serving_g = null, package_ml = 330 where id = 'bb800000-0000-4000-8000-0000000000f1';
reset role;
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  p record;
  e public.log_entries;
  t date := public.vilnius_today();
begin
  select * into p from public.recipe_per100('bb800000-0000-4000-8000-000000000a06');
  perform test_helpers.ok(p.ml_items = 1 and p.kcal_per100 is null and p.protein_g_per100 is null and p.confidence = 'unclear',
    'an ingredient in ml: its values are unknown (null), not 100 g x 100 ml values; the warning count is 1; the recipe is unclear');
  select * into e from public.log_meal(gen_random_uuid(), t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'recipe_id', 'bb800000-0000-4000-8000-000000000a06', 'grams', 100)));
  perform test_helpers.ok(e.kcal is null and e.kcal_per100 is null and e.confidence = 'unclear' and e.note like '%ml%', 'the entry: unknown values, unclear, the note says an ingredient is in ml');
  -- the ingredient cannot be re-saved either (an ingredient in ml)
  perform test_helpers.expect_error($q$select public.save_recipe('bb800000-0000-4000-8000-000000000a07', 'x', 1, null, false, null, '[{"item_id":"bb800000-0000-4000-8000-000000000a71","off_food_id":"bb800000-0000-4000-8000-0000000000f1","grams":10}]')$q$, array['PT400']);
end $$;

reset role;
-- one transaction = one now(): put the 150 g entry an hour back so that "the last one" is clear
update public.log_entries set created_at = now() - interval '1 hour' where grams = 150 and recipe_id = 'bb800000-0000-4000-8000-000000000a01';
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
-- ---------- recent_foods / frequent_foods: a recipe has its name and the last amount; planned days do not count ----------
do $$
declare
  ra uuid := 'bb800000-0000-4000-8000-000000000a01';
  r record;
  t date := public.vilnius_today();
begin
  select * into r from public.recent_foods(50) where kind = 'recipe' and product_id = ra;
  perform test_helpers.ok(r.name = 'Bandomoji sriuba' and r.last_grams = 120 and r.last_portion_label = 'porcija' and r.last_portion_count = 1.5 and r.product_basis = 'g' and r.last_basis = 'g',
    'recent: the recipe with its name and the last amount (120 g = 1.5 servings)');
  perform test_helpers.ok(r.times_logged = 2, 'recent: two entries of the recipe today');
  select * into r from public.frequent_foods(60, 50) where kind = 'recipe' and product_id = ra;
  perform test_helpers.ok(r.name = 'Bandomoji sriuba' and r.times_logged = 2 and r.last_grams = 120, 'frequent: the same');
  -- a plan for tomorrow does not count
  perform public.log_meal(gen_random_uuid(), t + 1, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'recipe_id', ra, 'grams', 999)));
  select * into r from public.recent_foods(50) where kind = 'recipe' and product_id = ra;
  perform test_helpers.ok(r.last_grams = 120 and r.times_logged = 2, 'recent: a planned entry of a recipe does not count');
  select * into r from public.frequent_foods(60, 50) where kind = 'recipe' and product_id = ra;
  perform test_helpers.ok(r.last_grams = 120 and r.times_logged = 2, 'frequent: the same');
  -- a recipe that was only planned is not listed
  perform public.log_meal(gen_random_uuid(), t + 2, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'recipe_id', 'bb800000-0000-4000-8000-000000000a02', 'grams', 100)));
  perform test_helpers.ok(not exists (select 1 from public.recent_foods(50) where product_id = 'bb800000-0000-4000-8000-000000000a02')
    and not exists (select 1 from public.frequent_foods(60, 50) where product_id = 'bb800000-0000-4000-8000-000000000a02'), 'a recipe only planned is not listed');
end $$;
reset role;

-- ---------- clear errors for amounts; a retry of a recipe that is gone ----------
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  ra uuid := 'bb800000-0000-4000-8000-000000000a01';   -- 5 servings, final weight 400 g (edited above): a serving is 80 g
  fv uuid := 'bb800000-0000-4000-8000-0000000000e1';
  fat uuid := 'bb800000-0000-4000-8000-0000000000e5';
  c_ref constant uuid := 'bb800000-0000-4000-8000-0000000000c1';
  rd uuid := 'bb800000-0000-4000-8000-000000000a21';
  re uuid := 'bb800000-0000-4000-8000-000000000a22';
  rf uuid := 'bb800000-0000-4000-8000-000000000a23';
  rg uuid := 'bb800000-0000-4000-8000-000000000a24';
  ig uuid := 'bb800000-0000-4000-8000-000000000a25';
  c1 uuid := gen_random_uuid();
  c2 uuid := gen_random_uuid();
  c3 uuid := gen_random_uuid();
  c4 uuid := gen_random_uuid();
  c5 uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  t date := public.vilnius_today();
  e public.log_entries;
  n integer;
begin
  -- 1. portion_count and grams: clear errors instead of a check constraint
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","portion_count":0}]')$q$, gen_random_uuid(), ra), 'portion_count_out_of_range');
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","portion_count":-1}]')$q$, gen_random_uuid(), ra), 'portion_count_out_of_range');
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","portion_count":1000.5}]')$q$, gen_random_uuid(), ra), 'portion_count_out_of_range');
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","portion_count":0.004}]')$q$, gen_random_uuid(), ra), 'portion_count_out_of_range');  -- rounds to 0.00
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":0}]')$q$, gen_random_uuid(), ra), 'grams_out_of_range');
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":-5}]')$q$, gen_random_uuid(), ra), 'grams_out_of_range');
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":0.04}]')$q$, gen_random_uuid(), ra), 'grams_out_of_range');  -- rounds to 0.0
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":20000.1}]')$q$, gen_random_uuid(), ra), 'amount_too_large');
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","portion_count":1000}]')$q$, gen_random_uuid(), ra), 'amount_too_large');  -- 1000 x 80 g
  select * into e from public.log_meal(gen_random_uuid(), t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'recipe_id', ra, 'portion_count', 0.01)));
  perform test_helpers.ok(e.portion_count = 0.01 and e.grams = 0.8, 'the smallest serving count is allowed');
  perform test_helpers.ok((select count(*) from public.log_entries where recipe_id = ra and grams = 0.8) = 1, 'only the good call wrote something');

  -- save_recipe: servings and weights are checked as the column keeps them
  perform test_helpers.expect_msg(format($q$select public.save_recipe(%L, 'x', 0.001, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":10}]')$q$, gen_random_uuid(), gen_random_uuid(), fv), 'servings_out_of_range');
  perform test_helpers.expect_msg(format($q$select public.save_recipe(%L, 'x', 1000.006, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":10}]')$q$, gen_random_uuid(), gen_random_uuid(), fv), 'servings_out_of_range');
  perform test_helpers.expect_msg(format($q$select public.save_recipe(%L, 'x', 1, 0.04, false, null, '[{"item_id":"%s","food_id":"%s","grams":10}]')$q$, gen_random_uuid(), gen_random_uuid(), fv), 'final_weight_out_of_range');
  perform test_helpers.expect_msg(format($q$select public.save_recipe(%L, 'x', 1, null, false, null, '[{"item_id":"%s","food_id":"%s","grams":0.04}]')$q$, gen_random_uuid(), gen_random_uuid(), fv), 'grams_out_of_range');
  perform test_helpers.ok((select servings from public.save_recipe(gen_random_uuid(), 'riba', 0.005, null, false, null, jsonb_build_array(
    jsonb_build_object('item_id', gen_random_uuid(), 'food_id', fv, 'grams', 10)))) = 0.01, 'servings 0.005 is kept as 0.01 (rounded, allowed)');

  -- 2. a retry of a recipe that is gone: the entry that is there, not an error. No final weight: the entry carries the "assumed weight" note.
  perform public.save_recipe(rd, 'Dingstantis', 2, null, false, null, jsonb_build_array(jsonb_build_object('item_id', gen_random_uuid(), 'reference_food_id', c_ref, 'grams', 100)));
  select * into e from public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', c1, 'recipe_id', rd, 'grams', 70)));
  perform test_helpers.ok(e.note like 'Receptas be galutinio svorio%', 'the entry carries the note about the assumed weight');
  perform public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', c2, 'recipe_id', rd, 'portion_count', 1.5)));
  update public.recipes set deleted_at = now() where id = rd;
  select * into e from public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', c1, 'recipe_id', rd, 'grams', 70)));
  perform test_helpers.ok(e.client_id = c1 and e.grams = 70 and e.recipe_id = rd, 'deleted recipe, retry by grams: the same entry');
  select * into e from public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', c2, 'recipe_id', rd, 'portion_count', 1.5)));
  perform test_helpers.ok(e.client_id = c2 and e.portion_count = 1.5 and e.portion_label = 'porcija', 'deleted recipe, retry by servings: the same entry');
  perform test_helpers.ok((select count(*) from public.log_entries where recipe_id = rd) = 2, 'no new entry');
  -- not the same request: still an error
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, %L, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":71}]')$q$, b, t, c1, rd), array['PT409']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, %L, 'vakariene', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":70}]')$q$, b, t, c1, rd), array['PT409']);
  -- a new client_id of the deleted recipe is a real error
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), %L, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":70}]')$q$, t, gen_random_uuid(), rd), array['PT404']);
  -- the amount is still checked on a retry
  perform test_helpers.expect_msg(format($q$select * from public.log_meal(%L, %L, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":0}]')$q$, b, t, c1, rd), 'grams_out_of_range');

  -- an emptied recipe
  perform public.save_recipe(re, 'Ištuštintas', 1, 300, true, null, jsonb_build_array(jsonb_build_object('item_id', gen_random_uuid(), 'reference_food_id', c_ref, 'grams', 100)));
  perform public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', c3, 'recipe_id', re, 'grams', 50, 'note', 'mano')));
  update public.recipe_items set deleted_at = now() where recipe_id = re;
  select * into e from public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', c3, 'recipe_id', re, 'grams', 50, 'note', 'mano')));
  perform test_helpers.ok(e.client_id = c3 and e.note = 'mano', 'emptied recipe: retry gives the same entry');
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), %L, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":50}]')$q$, t, gen_random_uuid(), re), array['PT400']);

  -- a recipe that became impossible
  perform public.save_recipe(rf, 'Taps neįmanomas', 1, 2000, false, null, jsonb_build_array(jsonb_build_object('item_id', ig, 'food_id', fat, 'grams', 1000)));
  perform public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', c4, 'recipe_id', rf, 'portion_count', 1)));
  perform public.save_recipe(rf, 'Taps neįmanomas', 1, 100, false, null, jsonb_build_array(jsonb_build_object('item_id', ig, 'food_id', fat, 'grams', 1000)));
  perform test_helpers.ok((select values_impossible from public.recipe_per100(rf)), 'the recipe is now impossible');
  select * into e from public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', c4, 'recipe_id', rf, 'portion_count', 1)));
  perform test_helpers.ok(e.client_id = c4 and e.portion_count = 1, 'impossible recipe: retry gives the same entry');
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), %L, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","portion_count":1}]')$q$, t, gen_random_uuid(), rf), array['PT400']);

  -- a retry of a batch: the gone recipe's entry and a normal entry in one call
  select count(*) into n from public.log_meal(b, t, 'pietus', 'manual', jsonb_build_array(
    jsonb_build_object('client_id', c1, 'recipe_id', rd, 'grams', 70), jsonb_build_object('client_id', c3, 'recipe_id', re, 'grams', 50, 'note', 'mano')));
  perform test_helpers.ok(n = 2, 'a batch retry returns both entries');
end $$;
reset role;

-- ---------- person 2 sees and changes nothing of person 1 ----------
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  ra uuid := 'bb800000-0000-4000-8000-000000000a01';
begin
  perform test_helpers.ok((select count(*) from public.recipes) = 0 and (select count(*) from public.recipe_items) = 0, 'the other person sees no recipe');
  perform test_helpers.expect_error(format($q$select * from public.recipe_per100(%L)$q$, ra), array['PT404']);
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'mano', 1, null, false, null, '[{"item_id":"%s","reference_food_id":"bb800000-0000-4000-8000-0000000000c1","grams":10}]')$q$, ra, gen_random_uuid()), array['PT409']);
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'mano', 1, null, false, null, '[{"item_id":"bb800000-0000-4000-8000-000000000a11","reference_food_id":"bb800000-0000-4000-8000-0000000000c1","grams":10}]')$q$, gen_random_uuid()), array['PT409']);  -- the id of an ingredient of somebody else
  perform test_helpers.expect_error(format($q$select public.save_recipe(%L, 'mano', 1, null, false, null, '[{"item_id":"%s","food_id":"bb800000-0000-4000-8000-0000000000e1","grams":10}]')$q$, gen_random_uuid(), gen_random_uuid()), array['PT404']);  -- a food of somebody else
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', '[{"client_id":"%s","recipe_id":"%s","grams":100}]')$q$, gen_random_uuid(), ra), array['PT404']);
  perform test_helpers.ok(not exists (select 1 from public.recent_foods(50)) and not exists (select 1 from public.frequent_foods(60, 50)), 'the other person has no recent or frequent foods');
  perform test_helpers.ok((select count(*) from public.log_entries) = 0, 'nothing was written for the other person');
end $$;
reset role;
select set_config('request.jwt.claims', '', true);

-- ---------- rights ----------
do $$
begin
  perform test_helpers.ok(not has_function_privilege('anon', 'public.recipe_per100(uuid)', 'execute') and has_function_privilege('authenticated', 'public.recipe_per100(uuid)', 'execute'), 'recipe_per100: signed-in only');
  perform test_helpers.ok(not has_function_privilege('anon', 'public.save_recipe(uuid, text, numeric, numeric, boolean, text, jsonb)', 'execute')
    and has_function_privilege('authenticated', 'public.save_recipe(uuid, text, numeric, numeric, boolean, text, jsonb)', 'execute'), 'save_recipe: signed-in only');
  perform test_helpers.ok(not exists (select 1 from information_schema.routine_privileges where routine_schema = 'public'
    and routine_name in ('recipe_per100', 'save_recipe') and grantee = 'PUBLIC'), 'no PUBLIC rights');
  perform test_helpers.ok(has_column_privilege('authenticated', 'public.recipes', 'weighed', 'update'), 'weighed may be updated');
end $$;

rollback;
