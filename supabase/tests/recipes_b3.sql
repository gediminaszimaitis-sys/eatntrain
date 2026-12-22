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
  ('bb810000-0000-4000-8000-0000000000a1', 'rb3a@example.invalid'),
  ('bb810000-0000-4000-8000-0000000000a2', 'rb3b@example.invalid');

select set_config('request.jwt.claims', '{"sub":"bb810000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  fv uuid := 'bb810000-0000-4000-8000-0000000000e1';
  ra uuid := 'bb810000-0000-4000-8000-000000000a01';
  i1 uuid := 'bb810000-0000-4000-8000-000000000a11';
  b1 uuid := 'bb810000-0000-4000-8000-0000000000c1';
  b2 uuid := 'bb810000-0000-4000-8000-0000000000c2';
  b3 uuid := 'bb810000-0000-4000-8000-0000000000c3';
  e public.log_entries;
  src uuid;
  c public.log_entries;
  n integer;
begin
  insert into public.foods (id, name, kcal_per100, protein_g_per100, value_origin) values (fv, 'Bandomoji pasta', 200, 4, 'manual');
  perform public.save_recipe(ra, 'Bandomoji sriuba', 4, 300, true, null, jsonb_build_array(jsonb_build_object('item_id', i1, 'food_id', fv, 'grams', 300)));
  select * into e from public.log_meal(b1, null, 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'recipe_id', ra, 'portion_count', 1.5)));
  src := e.id;
  perform set_config('test.src', src::text, true);
  perform test_helpers.ok(e.recipe_id = ra and e.kcal is not null, 'the recipe entry is made');

  -- 1. copy while the recipe is alive: the link and the stored values come along
  select * into c from public.copy_entries(b2, array[src], '2026-12-21') limit 1;
  perform test_helpers.ok(c.recipe_id = ra and c.method = 'copy' and c.grams = e.grams and c.kcal = e.kcal and c.protein_g = e.protein_g
    and c.portion_label is not distinct from e.portion_label and c.portion_count is not distinct from e.portion_count and c.local_date = '2026-12-21', 'copy keeps the recipe link, the amount and the stored values');
  perform test_helpers.ok((select can_copy from public.copy_preview(array[src])) and not (select link_cut from public.copy_preview(array[src])), 'preview: copyable, link not cut');

  -- 2. the recipe is deleted and later edited: the old entry still copies with its OWN stored values
  update public.recipes set deleted_at = now() where id = ra;
  update public.log_entries set kcal_per100 = kcal_per100 where id = src;
  select * into c from public.copy_entries(b3, array[src], '2026-12-22') limit 1;
  perform test_helpers.ok(c.kcal = e.kcal and c.grams = e.grams and c.protein_g = e.protein_g, 'after the recipe is deleted the copy still has the stored values');
  select count(*) into n from public.log_entries where batch_id = b3;
  perform test_helpers.ok(n = 1, 'one copy only');
end $$;
reset role;

-- another person sees none of it
select set_config('request.jwt.claims', '{"sub":"bb810000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select can_copy from public.copy_preview(array[current_setting('test.src')::uuid])) = false, 'another person finds nothing to copy');
end $$;
reset role;

rollback;
