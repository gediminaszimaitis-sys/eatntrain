-- 1.3b PR 1: millilitres next to grams. One transaction, rolled back. Made-up people and foods.
-- Checks: the unit rules (basis / grams / ml), the whole-portion values in ml, that grams entries and day sums are exactly as before,
-- the guards (unit never changes, unit must match the food, no portions for ml foods), the rights and row level security.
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
  ('bb200000-0000-4000-8000-0000000000a1', 'ml1@example.invalid'),
  ('bb200000-0000-4000-8000-0000000000a2', 'ml2@example.invalid');

-- a made-up Open Food Facts drink and an OFF food in grams (the server role writes them)
set local role service_role;
insert into public.off_foods (id, barcode, name, kcal_per100, license, source_url, source_version, import_batch, basis, package_ml)
  values ('bb200000-0000-4000-8000-0000000000f1', '99900000000011', 'Bandomasis gėrimas', 42, 'ODbL', 'https://example.invalid/1', 'v1',
          'bb200000-0000-4000-8000-0000000000b1', 'ml', 330);
insert into public.off_foods (id, barcode, name, kcal_per100, license, source_url, source_version, import_batch)
  values ('bb200000-0000-4000-8000-0000000000f2', '99900000000028', 'Bandomasis sausainis', 480, 'ODbL', 'https://example.invalid/2', 'v1',
          'bb200000-0000-4000-8000-0000000000b1');
reset role;

select set_config('request.jwt.claims', '{"sub":"bb200000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  fg public.foods; fm public.foods; e public.log_entries; t record; before_t record; ref uuid; n int;
begin
  insert into public.foods (name, kcal_per100) values ('Bandomoji duona', 250) returning * into fg;
  insert into public.foods (id, name, basis, kcal_per100, carbs_g_per100, package_ml, serving_ml)
    values ('bb200000-0000-4000-8000-0000000000e1', 'Bandomoji kola', 'ml', 42, 10.6, 330, 250) returning * into fm;
  perform test_helpers.ok(fg.basis = 'g' and fg.package_ml is null, 'a food starts in grams');
  perform test_helpers.ok(fm.basis = 'ml' and fm.package_ml = 330, 'a food in ml keeps its pack size');

  -- A. grams entries are as before; the day sum is the same as before the change (made-up numbers: 250 kcal per 100 g, 120 g = 300)
  insert into public.log_entries (client_id, local_date, meal, name, food_id, confidence, method, grams, kcal_per100)
    values ('bb200000-0000-4000-8000-000000000c01', '2031-01-01', 'pusryciai', 'Duona', fg.id, 'estimated', 'manual', 120, 250) returning * into e;
  perform test_helpers.ok(e.basis = 'g' and e.ml is null and e.kcal = 300, 'a grams entry: unit g, no ml, kcal 300');
  select * into before_t from public.day_totals('2031-01-01');
  perform test_helpers.ok(before_t.entries = 1 and before_t.kcal = 300 and before_t.kcal_known = 1, 'day sum of the grams day');

  -- B. an ml entry: values per 100 ml times ml / 100
  insert into public.log_entries (client_id, local_date, meal, name, food_id, confidence, method, basis, ml, kcal_per100, carbs_g_per100)
    values ('bb200000-0000-4000-8000-000000000c02', '2031-01-02', 'uzkandziai', 'Kola', fm.id, 'estimated', 'manual', 'ml', 330, 42, 10.6) returning * into e;
  perform test_helpers.ok(e.basis = 'ml' and e.ml = 330 and e.grams is null, 'an ml entry: unit ml, ml 330, no grams');
  perform test_helpers.ok(e.kcal = 138.6 and e.carbs_g = 34.98, format('an ml entry counts per 100 ml: %s kcal, %s g carbs', e.kcal, e.carbs_g));
  select * into t from public.day_totals('2031-01-02');
  perform test_helpers.ok(t.kcal = 138.6 and t.entries = 1, 'day sum of the ml day');
  select * into t from public.day_totals('2031-01-01');
  perform test_helpers.ok(t.kcal = before_t.kcal and t.entries = before_t.entries, 'the grams day is exactly as before after an ml entry exists');

  -- an ml entry with the amount not known: allowed, values stay unknown (null, never 0)
  insert into public.log_entries (client_id, local_date, meal, name, food_id, confidence, method, basis, kcal_per100)
    values ('bb200000-0000-4000-8000-000000000c03', '2031-01-03', 'uzkandziai', 'Kola', fm.id, 'unclear', 'manual', 'ml', 42) returning * into e;
  perform test_helpers.ok(e.ml is null and e.kcal is null, 'an unknown ml amount leaves the whole-portion kcal unknown (null)');

  -- C. the rules between unit and amount
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, basis, grams, kcal_per100)
    values ('bb200000-0000-4000-8000-000000000c11', 'pietus', 'x', 'unclear', 'manual', 'ml', 100, 42)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, ml, kcal_per100)
    values ('bb200000-0000-4000-8000-000000000c12', 'pietus', 'x', 'unclear', 'manual', 100, 42)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, basis, ml, grams)
    values ('bb200000-0000-4000-8000-000000000c13', 'pietus', 'x', 'unclear', 'manual', 'ml', 100, 100)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, basis, ml)
    values ('bb200000-0000-4000-8000-000000000c14', 'pietus', 'x', 'unclear', 'manual', 'l', 100)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, confidence, method, basis, ml)
    values ('bb200000-0000-4000-8000-000000000c15', 'pietus', 'x', 'unclear', 'manual', 'ml', 20001)$q$, array['23514']);

  -- D. the unit must match the food (no silent 1 ml = 1 g)
  perform test_helpers.expect_error(format($q$insert into public.log_entries (client_id, meal, name, food_id, confidence, method, grams, kcal_per100)
    values ('bb200000-0000-4000-8000-000000000c21', 'pietus', 'x', %L, 'unclear', 'manual', 100, 42)$q$, fm.id), array['PT400']);
  perform test_helpers.expect_error(format($q$insert into public.log_entries (client_id, meal, name, food_id, confidence, method, basis, ml, kcal_per100)
    values ('bb200000-0000-4000-8000-000000000c22', 'pietus', 'x', %L, 'unclear', 'manual', 'ml', 100, 250)$q$, fg.id), array['PT400']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, off_food_id, confidence, method, grams)
    values ('bb200000-0000-4000-8000-000000000c23', 'pietus', 'x', 'bb200000-0000-4000-8000-0000000000f1', 'unclear', 'manual', 100)$q$, array['PT400']);
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, off_food_id, confidence, method, basis, ml)
    values ('bb200000-0000-4000-8000-000000000c24', 'pietus', 'x', 'bb200000-0000-4000-8000-0000000000f2', 'unclear', 'manual', 'ml', 100)$q$, array['PT400']);
  insert into public.log_entries (client_id, meal, name, off_food_id, confidence, method, basis, ml, kcal_per100)
    values ('bb200000-0000-4000-8000-000000000c25', 'pietus', 'OFF gėrimas', 'bb200000-0000-4000-8000-0000000000f1', 'estimated', 'manual', 'ml', 200, 42) returning * into e;
  perform test_helpers.ok(e.kcal = 84, 'an OFF drink in ml: 200 ml of 42 kcal per 100 ml = 84');
  select id into ref from public.reference_foods limit 1;
  perform test_helpers.expect_error(format($q$insert into public.log_entries (client_id, meal, name, reference_food_id, confidence, method, basis, ml)
    values ('bb200000-0000-4000-8000-000000000c26', 'pietus', 'x', %L, 'unclear', 'manual', 'ml', 100)$q$, ref), array['PT400']);
  -- a free-text entry (no food) may be in either unit
  insert into public.log_entries (client_id, meal, name, confidence, method, basis, ml, kcal)
    values ('bb200000-0000-4000-8000-000000000c27', 'pietus', 'Laisvas tekstas ml', 'unclear', 'manual', 'ml', 150, 60) returning * into e;
  perform test_helpers.ok(e.kcal = 60 and e.ml = 150, 'a free-text ml entry keeps a typed total');

  -- E. the unit of an entry never changes; the amount in ml can be corrected and the values follow
  select * into e from public.log_entries where client_id = 'bb200000-0000-4000-8000-000000000c02';
  perform test_helpers.expect_error(format($q$update public.log_entries set basis = 'g' where id = %L$q$, e.id), array['42501']);
  update public.log_entries set ml = 500 where id = e.id returning * into e;
  perform test_helpers.ok(e.ml = 500 and e.kcal = 210, format('correcting ml 330 -> 500 recounts kcal (%s)', e.kcal));
  perform test_helpers.expect_error(format($q$update public.log_entries set grams = 100 where id = %L$q$, e.id), array['23514']);
  perform test_helpers.expect_error(format($q$update public.log_entries set ml = 0 where id = %L$q$, e.id), array['23514']);
  -- the soft delete and its undo do not touch the unit
  update public.log_entries set deleted_at = now() where id = e.id;
  update public.log_entries set deleted_at = null where id = e.id returning * into e;
  perform test_helpers.ok(e.basis = 'ml' and e.ml = 500 and e.kcal = 210, 'delete and undo keep unit, amount and values');
  -- the entry points to a food: an old entry keeps its own copy even if the food changes
  update public.foods set kcal_per100 = 99 where id = fm.id;
  select * into e from public.log_entries where id = e.id;
  perform test_helpers.ok(e.kcal_per100 = 42 and e.kcal = 210, 'a food correction does not change the entry');

  -- F. foods: the unit never changes (no right, and a trigger as the second lock); the pack size may be corrected
  perform test_helpers.expect_error(format($q$update public.foods set basis = 'g' where id = %L$q$, fm.id), array['42501']);
  update public.foods set package_ml = 500, serving_ml = 200 where id = fm.id returning * into fm;
  perform test_helpers.ok(fm.package_ml = 500 and fm.serving_ml = 200, 'the pack size can be corrected');
  perform test_helpers.expect_error(format($q$update public.foods set package_ml = 1 where id = %L$q$, fg.id), array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, package_ml) values ('x', 330)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, basis) values ('x', 'cl')$q$, array['23514']);

  -- G. no portions (grams) and no recipe items for an ml food
  perform test_helpers.expect_error(format($q$insert into public.portions (food_id, label, grams) values (%L, 'stiklinė', 250)$q$, fm.id), array['PT400']);
  insert into public.portions (food_id, label, grams) values (fg.id, 'riekė', 40);
  insert into public.recipes (id, name, servings) values ('bb200000-0000-4000-8000-0000000000d1', 'Bandomasis receptas', 1);
  perform test_helpers.expect_error(format($q$insert into public.recipe_items (recipe_id, food_id, grams) values ('bb200000-0000-4000-8000-0000000000d1', %L, 100)$q$, fm.id), array['PT400']);
  perform test_helpers.expect_error($q$insert into public.recipe_items (recipe_id, off_food_id, grams) values ('bb200000-0000-4000-8000-0000000000d1', 'bb200000-0000-4000-8000-0000000000f1', 100)$q$, array['PT400']);
  insert into public.recipe_items (recipe_id, food_id, grams) values ('bb200000-0000-4000-8000-0000000000d1', fg.id, 100);

  -- H. off_foods: nobody signed in can write; the unit fields are consistent
  perform test_helpers.expect_error($q$update public.off_foods set basis = 'g', package_ml = null where id = 'bb200000-0000-4000-8000-0000000000f1'$q$, array['42501']);
end $$;
reset role;

-- OFF: the server role may change the unit (in one write with the values); an ml product has no gram serving
set local role service_role;
do $$
begin
  perform test_helpers.expect_error($q$update public.off_foods set package_ml = 330 where id = 'bb200000-0000-4000-8000-0000000000f2'$q$, array['23514']);
  perform test_helpers.expect_error($q$update public.off_foods set serving_g = 100 where id = 'bb200000-0000-4000-8000-0000000000f1'$q$, array['23514']);
  update public.off_foods set basis = 'g', package_ml = null, serving_g = 330, kcal_per100 = 44 where id = 'bb200000-0000-4000-8000-0000000000f1';
  perform test_helpers.ok((select basis from public.off_foods where id = 'bb200000-0000-4000-8000-0000000000f1') = 'g', 'the server may change the unit of an OFF product');
  update public.off_foods set basis = 'ml', package_ml = 330, serving_g = null, kcal_per100 = 42 where id = 'bb200000-0000-4000-8000-0000000000f1';
end $$;
reset role;

-- I. row level security: the other person sees none of it
select set_config('request.jwt.claims', '{"sub":"bb200000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.log_entries where basis = 'ml') = 0, 'another person sees no ml entries');
  perform test_helpers.ok((select count(*) from public.foods where basis = 'ml') = 0, 'another person sees no ml foods');
  perform test_helpers.ok((select entries from public.day_totals('2031-01-02')) = 0, 'another person has an empty day');
  -- and cannot point an entry at someone else's ml food (the foreign key on food and person stops it)
  perform test_helpers.expect_error($q$insert into public.log_entries (client_id, meal, name, food_id, confidence, method, basis, ml)
    values ('bb200000-0000-4000-8000-000000000c31', 'pietus', 'x', 'bb200000-0000-4000-8000-0000000000e1', 'unclear', 'manual', 'ml', 100)$q$, array['23503']);
end $$;
reset role;

rollback;
select 'ml_unit: OK';
