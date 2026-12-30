-- Task 1.9 PR 3: migration 20270109091000_composed_estimated_cap.sql. A composed dish (reference food with data_type 'composed') is
-- NEVER "verified": log_meal stores 'estimated' when 'verified' is sent, and recipe_per100 counts such an ingredient as 'estimated'.
-- 'estimated' and 'unclear' stay as they are; every other food can still be 'verified'. One transaction, rolled back. All made up.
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

insert into auth.users (id, email) values ('ca900000-0000-4000-8000-0000000000a1', 'cap1@example.invalid');

-- a normal USDA-like food and a composed dish (made up), as the importer (superuser)
insert into public.reference_foods (id, source_id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, salt_g_per100,
  license, source_url, source_version, import_batch, data_type, prep)
values ('ca900000-0000-4000-8000-0000000000c1', 'TEST-CAP1', 'Bandomieji ryžiai (paprasti)', 100, 10, 5, 20, 1, 1, 'CC0', 'https://example.invalid/r', 'v1',
        'ca900000-0000-4000-8000-0000000000b1', 'sr_legacy', 'boiled');
insert into public.reference_foods (id, source_id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, salt_g_per100,
  license, source_url, source_version, import_batch, data_type, prep, composition)
values ('ca900000-0000-4000-8000-0000000000c2', 'LT-test-cap', 'Bandomasis patiekalas', 150, 8, 6, 15, 2, 1, 'sudaryta iš USDA ingredientų (CC0 1.0)', 'https://example.invalid/d', 'v1',
        'ca900000-0000-4000-8000-0000000000b1', 'composed', 'boiled',
        '{"items":[{"source_id":"TEST-CAP1","grams":100}],"assumptions":"made-up test recipe for the cap test"}');
insert into public.portions (id, reference_food_id, label, grams) values ('ca900000-0000-4000-8000-0000000000d1', 'ca900000-0000-4000-8000-0000000000c2', 'bandomoji porcija', 250);

select set_config('request.jwt.claims', '{"sub":"ca900000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

-- 1. log_meal: the claim of a composed dish is capped; the claim of a normal food is not --------------------------------
create temp table cap1 as
select * from public.log_meal(
  'ca900000-0000-4000-8000-0000000000e1', '2027-06-01', 'pietus', 'manual',
  '[
    {"client_id":"ca900000-0000-4000-8000-000000000001","reference_food_id":"ca900000-0000-4000-8000-0000000000c2","confidence":"verified","grams":200},
    {"client_id":"ca900000-0000-4000-8000-000000000002","reference_food_id":"ca900000-0000-4000-8000-0000000000c2","confidence":"estimated","grams":200},
    {"client_id":"ca900000-0000-4000-8000-000000000003","reference_food_id":"ca900000-0000-4000-8000-0000000000c2","confidence":"unclear","grams":200},
    {"client_id":"ca900000-0000-4000-8000-000000000004","reference_food_id":"ca900000-0000-4000-8000-0000000000c1","confidence":"verified","grams":200},
    {"client_id":"ca900000-0000-4000-8000-000000000005","reference_food_id":"ca900000-0000-4000-8000-0000000000c2","confidence":"verified","portion_id":"ca900000-0000-4000-8000-0000000000d1","portion_count":1}
  ]');
grant select on cap1 to authenticated;
do $$
begin
  perform test_helpers.ok((select confidence from cap1 where client_id = 'ca900000-0000-4000-8000-000000000001') = 'estimated', 'a composed dish sent as verified is stored as estimated');
  perform test_helpers.ok((select confidence from cap1 where client_id = 'ca900000-0000-4000-8000-000000000002') = 'estimated', 'estimated stays estimated');
  perform test_helpers.ok((select confidence from cap1 where client_id = 'ca900000-0000-4000-8000-000000000003') = 'unclear', 'unclear stays unclear (never raised)');
  perform test_helpers.ok((select confidence from cap1 where client_id = 'ca900000-0000-4000-8000-000000000004') = 'verified', 'a normal USDA food can still be verified');
  perform test_helpers.ok((select confidence from cap1 where client_id = 'ca900000-0000-4000-8000-000000000005') = 'estimated' and (select grams from cap1 where client_id = 'ca900000-0000-4000-8000-000000000005') = 250, 'a composed dish by portion is capped too');
  perform test_helpers.ok((select count(*) from public.log_entries where confidence = 'verified') = 1, 'in the diary only the normal food is verified');
  -- the values come from the database as before
  perform test_helpers.ok((select kcal_per100 = 150 and kcal = 300 from cap1 where client_id = 'ca900000-0000-4000-8000-000000000001'), 'values copied and totalled as before');
  -- a retry with the same content (still "verified" in the request) is the same entry, not a conflict, and makes no new row
  perform test_helpers.ok((select count(*) from public.log_meal('ca900000-0000-4000-8000-0000000000e1', '2027-06-01', 'pietus', 'manual',
    '[{"client_id":"ca900000-0000-4000-8000-000000000001","reference_food_id":"ca900000-0000-4000-8000-0000000000c2","confidence":"verified","grams":200}]')) = 1
    and (select count(*) from public.log_entries) = 5, 'a retry gives the same entry and no new row');
  -- the rules of the claim are not loosened: a missing or invalid claim is still refused
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-01', 'pietus', 'manual', '[{"client_id":"ca900000-0000-4000-8000-000000000009","reference_food_id":"ca900000-0000-4000-8000-0000000000c2","grams":10}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-06-01', 'pietus', 'manual', '[{"client_id":"ca900000-0000-4000-8000-000000000009","reference_food_id":"ca900000-0000-4000-8000-0000000000c2","confidence":"great","grams":10}]')$q$, array['PT400']);
end $$;

-- 2. recipe_per100: a composed ingredient makes the recipe at most "estimated" ----------------------------------------
do $$
declare
  ra constant uuid := 'ca900000-0000-4000-8000-000000000a01';
  rb constant uuid := 'ca900000-0000-4000-8000-000000000a02';
  p record;
begin
  -- only normal foods, final weight and weighed: verified (as before)
  perform public.save_recipe(ra, 'Bandomoji sriuba', 2, 250, true, null, jsonb_build_array(
    jsonb_build_object('item_id', 'ca900000-0000-4000-8000-000000000a11', 'reference_food_id', 'ca900000-0000-4000-8000-0000000000c1', 'grams', 200)));
  select * into p from public.recipe_per100(ra);
  perform test_helpers.ok(p.confidence = 'verified', 'a recipe of normal foods, weighed, is still verified');
  -- with a composed ingredient: estimated, whatever else is verified
  perform public.save_recipe(rb, 'Bandomoji sriuba su patiekalu', 2, 250, true, null, jsonb_build_array(
    jsonb_build_object('item_id', 'ca900000-0000-4000-8000-000000000a12', 'reference_food_id', 'ca900000-0000-4000-8000-0000000000c1', 'grams', 100),
    jsonb_build_object('item_id', 'ca900000-0000-4000-8000-000000000a13', 'reference_food_id', 'ca900000-0000-4000-8000-0000000000c2', 'grams', 100)));
  select * into p from public.recipe_per100(rb);
  perform test_helpers.ok(p.confidence = 'estimated' and not p.values_impossible and p.kcal_per100 is not null, 'a recipe with a composed ingredient is at most estimated');
  -- logging that recipe: the entry is estimated as well
  perform test_helpers.ok((select confidence from public.log_meal('ca900000-0000-4000-8000-0000000000e2', '2027-06-01', 'pietus', 'manual',
    '[{"client_id":"ca900000-0000-4000-8000-000000000011","recipe_id":"ca900000-0000-4000-8000-000000000a02","portion_count":1}]')) = 'estimated', 'logging that recipe gives an estimated entry');
  perform test_helpers.ok((select confidence from public.log_meal('ca900000-0000-4000-8000-0000000000e3', '2027-06-01', 'pietus', 'manual',
    '[{"client_id":"ca900000-0000-4000-8000-000000000012","recipe_id":"ca900000-0000-4000-8000-000000000a01","portion_count":1}]')) = 'verified', 'logging the recipe of normal foods can still be verified');
end $$;

-- 3. Rights are as before ----------------------------------------------------------------------------------------------
reset role;
do $$
begin
  perform test_helpers.ok(has_function_privilege('authenticated', 'public.log_meal(uuid, date, text, text, jsonb, text)', 'execute')
    and has_function_privilege('authenticated', 'public.recipe_per100(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.log_meal(uuid, date, text, text, jsonb, text)', 'execute')
    and not has_function_privilege('anon', 'public.recipe_per100(uuid)', 'execute'), 'only signed-in people can call the two functions');
  perform test_helpers.ok((select not prosecdef from pg_proc where oid = 'public.log_meal(uuid, date, text, text, jsonb, text)'::regprocedure)
    and (select not prosecdef from pg_proc where oid = 'public.recipe_per100(uuid)'::regprocedure), 'both are still security invoker');
  perform test_helpers.ok((select count(*) from pg_proc where proname in ('log_meal', 'recipe_per100') and pronamespace = 'public'::regnamespace) = 2, 'no second copy of either function (same signatures)');
end $$;

rollback;
