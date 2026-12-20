-- 1.3b PR 4a: move_food_barcode moves a code between two own products in one step. One transaction, rolled back. Made-up people and products.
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
  ('bb400000-0000-4000-8000-0000000000a1', 'mv1@example.invalid'),
  ('bb400000-0000-4000-8000-0000000000a2', 'mv2@example.invalid');

select set_config('request.jwt.claims', '{"sub":"bb400000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  old_id uuid := 'bb400000-0000-4000-8000-0000000000e1';
  new_id uuid := 'bb400000-0000-4000-8000-0000000000e2';
  third uuid := 'bb400000-0000-4000-8000-0000000000e3';
  gone uuid := 'bb400000-0000-4000-8000-0000000000e4';
begin
  insert into public.foods (id, name, barcode, kcal_per100) values (old_id, 'Kola (g)', '99900000000400', 42);
  insert into public.foods (id, name, basis, kcal_per100) values (new_id, 'Kola (ml)', 'ml', 42);
  insert into public.foods (id, name, barcode, kcal_per100) values (third, 'Kitas', '99900000000417', 10);
  insert into public.foods (id, name, kcal_per100, deleted_at) values (gone, 'Ištrintas', 10, now());

  -- refusals change nothing
  perform test_helpers.expect_error(format($q$select public.move_food_barcode(%L, %L)$q$, old_id, old_id), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.move_food_barcode(%L, %L)$q$, new_id, old_id), array['PT409']);   -- the old one has no code
  perform test_helpers.expect_error(format($q$select public.move_food_barcode(%L, %L)$q$, old_id, third), array['PT409']);    -- the target has a code
  perform test_helpers.expect_error(format($q$select public.move_food_barcode(%L, %L)$q$, old_id, gone), array['PT404']);     -- a deleted target
  perform test_helpers.expect_error(format($q$select public.move_food_barcode(%L, %L)$q$, old_id, gen_random_uuid()), array['PT404']);
  perform test_helpers.ok((select barcode from public.foods where id = old_id) = '99900000000400' and (select barcode from public.foods where id = new_id) is null,
    'after the refusals the code is still on the old product');

  -- the move: the code leaves the old and arrives at the new in one step; nothing else changes
  perform public.move_food_barcode(old_id, new_id);
  perform test_helpers.ok((select barcode from public.foods where id = old_id) is null, 'the old product has no code any more');
  perform test_helpers.ok((select barcode from public.foods where id = new_id) = '99900000000400', 'the new product has the code');
  perform test_helpers.ok((select count(*) from public.foods where barcode = '99900000000400' and deleted_at is null) = 1, 'exactly one product has the code');
  perform test_helpers.ok((select name from public.foods where id = old_id) = 'Kola (g)' and (select deleted_at from public.foods where id = old_id) is null and (select basis from public.foods where id = new_id) = 'ml',
    'nothing else changed (the old product is not deleted, the new one stays in ml)');
  -- moving it again from the old one is refused (it has no code now)
  perform test_helpers.expect_error(format($q$select public.move_food_barcode(%L, %L)$q$, old_id, new_id), array['PT409']);
end $$;
reset role;

-- the other person can neither move nor see it
select set_config('request.jwt.claims', '{"sub":"bb400000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.expect_error($q$select public.move_food_barcode('bb400000-0000-4000-8000-0000000000e2', 'bb400000-0000-4000-8000-0000000000e3')$q$, array['PT404']);
  perform test_helpers.ok((select count(*) from public.foods) = 0, 'the other person sees no products');
end $$;
reset role;

-- rights: signed-in people only
do $$
begin
  perform test_helpers.ok(has_function_privilege('authenticated', 'public.move_food_barcode(uuid,uuid)', 'execute'), 'signed-in people may call it');
  perform test_helpers.ok(not has_function_privilege('anon', 'public.move_food_barcode(uuid,uuid)', 'execute'), 'visitors may not');
  perform test_helpers.ok(not exists (select 1 from pg_proc p, lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.proname = 'move_food_barcode' and a.grantee = 0), 'PUBLIC has no right on it');
end $$;
-- a visitor without a session: refused
select set_config('request.jwt.claims', '', true);
set local role authenticated;
select test_helpers.expect_error($q$select public.move_food_barcode(gen_random_uuid(), gen_random_uuid())$q$, array['PT401', '42501']);
reset role;

rollback;
select 'move_barcode: OK';
