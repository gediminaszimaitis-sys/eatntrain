-- R2 PR 2c: dish group on diary entries (log_meal, copy_entries). One transaction, rolled back. Made-up people and products.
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
  ('bb600000-0000-4000-8000-0000000000a1', 'dg1@example.invalid'),
  ('bb600000-0000-4000-8000-0000000000a2', 'dg2@example.invalid');

-- columns and rights
do $$
begin
  perform test_helpers.ok(exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'log_entries' and column_name = 'dish_id' and is_nullable = 'YES'), 'dish_id is a nullable column');
  perform test_helpers.ok(exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'log_entries' and column_name = 'dish_name' and is_nullable = 'YES'), 'dish_name is a nullable column');
  perform test_helpers.ok(not has_column_privilege('authenticated', 'public.log_entries', 'dish_id', 'update'), 'a person cannot update dish_id');
  perform test_helpers.ok(not has_column_privilege('authenticated', 'public.log_entries', 'dish_name', 'update'), 'a person cannot update dish_name');
  perform test_helpers.ok(has_column_privilege('authenticated', 'public.log_entries', 'dish_id', 'select'), 'a person can read dish_id');
  perform test_helpers.ok(has_function_privilege('authenticated', 'public.log_meal(uuid,date,text,text,jsonb,text)', 'execute'), 'log_meal for signed-in people');
  perform test_helpers.ok(not has_function_privilege('anon', 'public.log_meal(uuid,date,text,text,jsonb,text)', 'execute'), 'log_meal not for visitors');
  perform test_helpers.ok(not has_function_privilege('anon', 'public.copy_entries(uuid,uuid[],date,text)', 'execute'), 'copy_entries not for visitors');
end $$;

select set_config('request.jwt.claims', '{"sub":"bb600000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  d uuid := 'bb600000-0000-4000-8000-0000000000d1';
  d2 uuid := 'bb600000-0000-4000-8000-0000000000d2';
  c1 uuid := 'bb600000-0000-4000-8000-000000000101';
  c2 uuid := 'bb600000-0000-4000-8000-000000000102';
  c3 uuid := 'bb600000-0000-4000-8000-000000000103';
  c4 uuid := 'bb600000-0000-4000-8000-000000000104';
  c5 uuid := 'bb600000-0000-4000-8000-000000000105';
  b1 uuid := 'bb600000-0000-4000-8000-0000000000c1';
  b2 uuid := 'bb600000-0000-4000-8000-0000000000c2';
  b3 uuid := 'bb600000-0000-4000-8000-0000000000c3';
  b4 uuid := 'bb600000-0000-4000-8000-0000000000c4';
  b5 uuid := 'bb600000-0000-4000-8000-0000000000c5';
  items jsonb; r record; n int; k numeric; ids1 uuid[]; ids2 uuid[]; nd1 uuid; nd2 uuid; plain public.log_entries; cp record;
begin
  items := jsonb_build_array(
    jsonb_build_object('client_id', c1, 'name', 'Salotos', 'grams', 150, 'confidence', 'estimated', 'kcal_per100', 20, 'dish_id', d, 'dish_name', '  Cezario   salotos su vištiena '),
    jsonb_build_object('client_id', c2, 'name', 'Vištiena', 'grams', 100, 'confidence', 'estimated', 'kcal_per100', 165, 'dish_id', d, 'dish_name', 'Cezario salotos su vištiena'),
    jsonb_build_object('client_id', c3, 'name', 'Padažas', 'grams', 30, 'confidence', 'unclear', 'kcal_per100', 400, 'dish_id', d, 'dish_name', 'Cezario salotos su vištiena'));
  select count(*), sum(kcal) into n, k from public.log_meal(b1, '2026-12-20', 'pietus', 'photo', items, 'test-model');
  perform test_helpers.ok(n = 3, 'a dish of 3 components is stored as 3 entries');
  perform test_helpers.ok(k = 30 + 165 + 120, 'server totals as before: 30 + 165 + 120 kcal, got ' || k);
  perform test_helpers.ok((select count(distinct dish_id) from public.log_entries where batch_id = b1) = 1
    and (select dish_id from public.log_entries where client_id = c1) = d, 'the components share the dish id');
  perform test_helpers.ok((select count(distinct dish_name) from public.log_entries where batch_id = b1) = 1
    and (select dish_name from public.log_entries where client_id = c1) = 'Cezario salotos su vištiena', 'the name is cleaned and shared');

  -- the same retry gives the same entries and adds nothing
  select count(*) into n from public.log_meal(b1, '2026-12-20', 'pietus', 'photo', items, 'test-model');
  perform test_helpers.ok(n = 3 and (select count(*) from public.log_entries where batch_id = b1) = 3, 'a retry adds nothing');

  -- a retry with another dish name or id is a conflict
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, '2026-12-20', 'pietus', 'photo', %L::jsonb, 'test-model')$q$, b1,
    jsonb_build_array(jsonb_build_object('client_id', c1, 'name', 'Salotos', 'grams', 150, 'confidence', 'estimated', 'kcal_per100', 20, 'dish_id', d, 'dish_name', 'Kita salotos'))::text), array['PT409']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, '2026-12-20', 'pietus', 'photo', %L::jsonb, 'test-model')$q$, b1,
    jsonb_build_array(jsonb_build_object('client_id', c1, 'name', 'Salotos', 'grams', 150, 'confidence', 'estimated', 'kcal_per100', 20, 'dish_id', d2, 'dish_name', 'Cezario salotos su vištiena'))::text), array['PT409']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, '2026-12-20', 'pietus', 'photo', %L::jsonb, 'test-model')$q$, b1,
    jsonb_build_array(jsonb_build_object('client_id', c1, 'name', 'Salotos', 'grams', 150, 'confidence', 'estimated', 'kcal_per100', 20))::text), array['PT409']);

  -- incomplete or mismatched dishes
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', %L::jsonb)$q$,
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'X', 'grams', 10, 'kcal_per100', 10, 'dish_id', d2))::text), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', %L::jsonb)$q$,
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'X', 'grams', 10, 'kcal_per100', 10, 'dish_name', 'Be numerio'))::text), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', %L::jsonb)$q$,
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'X', 'grams', 10, 'kcal_per100', 10, 'dish_id', d2, 'dish_name', '   '))::text), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', %L::jsonb)$q$,
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'X', 'grams', 10, 'kcal_per100', 10, 'dish_id', d2, 'dish_name', repeat('a', 201)))::text), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual', %L::jsonb)$q$,
    jsonb_build_array(
      jsonb_build_object('client_id', gen_random_uuid(), 'name', 'X', 'grams', 10, 'kcal_per100', 10, 'dish_id', d2, 'dish_name', 'Vienas'),
      jsonb_build_object('client_id', gen_random_uuid(), 'name', 'Y', 'grams', 10, 'kcal_per100', 10, 'dish_id', d2, 'dish_name', 'Kitas'))::text), array['PT400']);
  perform test_helpers.ok(not exists (select 1 from public.log_entries where dish_id = d2), 'rejected calls stored nothing');

  -- a new component may not join an existing dish with another name, day or meal
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), '2026-12-20', 'pietus', 'manual', %L::jsonb)$q$,
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'X', 'grams', 10, 'kcal_per100', 10, 'dish_id', d, 'dish_name', 'Kitas pavadinimas'))::text), array['PT409']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(gen_random_uuid(), '2026-12-21', 'pietus', 'manual', %L::jsonb)$q$,
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'X', 'grams', 10, 'kcal_per100', 10, 'dish_id', d, 'dish_name', 'Cezario salotos su vištiena'))::text), array['PT409']);
  select count(*) into n from public.log_meal(gen_random_uuid(), '2026-12-20', 'pietus', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'Skrebutis', 'grams', 10, 'kcal_per100', 10, 'dish_id', d, 'dish_name', 'Cezario salotos su vištiena')));
  perform test_helpers.ok(n = 1 and (select count(*) from public.log_entries where dish_id = d) = 4, 'a later component can join the same dish, day and meal');

  -- an entry without a dish is as before
  select * into plain from public.log_meal(b2, '2026-12-20', 'pusryciai', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', c4, 'name', 'Duona', 'grams', 50, 'kcal_per100', 250, 'confidence', 'estimated')));
  perform test_helpers.ok(plain.dish_id is null and plain.dish_name is null and plain.kcal = 125, 'an entry without a dish has none and the usual totals');
  select count(*) into n from public.log_meal(b2, '2026-12-20', 'pusryciai', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', c4, 'name', 'Duona', 'grams', 50, 'kcal_per100', 250, 'confidence', 'estimated')));
  perform test_helpers.ok(n = 1, 'its retry works as before');

  -- the person cannot change the dish afterwards
  perform test_helpers.expect_error(format($q$update public.log_entries set dish_name = 'Pakeista' where client_id = %L$q$, c1), array['42501']);
  perform test_helpers.expect_error(format($q$update public.log_entries set dish_id = gen_random_uuid() where client_id = %L$q$, c1), array['42501']);

  -- copying: a NEW dish id, the name kept, the entries without a dish unchanged
  select array_agg(id order by created_at, id) into ids1 from public.log_entries where batch_id = b1;
  select count(*) into n from public.copy_entries(b3, ids1 || (select id from public.log_entries where client_id = c4), '2026-12-22', 'vakariene');
  perform test_helpers.ok(n = 4, 'four entries copied');
  select count(distinct dish_id) into n from public.log_entries where batch_id = b3 and dish_id is not null;
  perform test_helpers.ok(n = 1, 'the copied components share one dish id');
  select dish_id into nd1 from public.log_entries where batch_id = b3 and dish_id is not null limit 1;
  perform test_helpers.ok(nd1 <> d, 'the copy has a NEW dish id');
  perform test_helpers.ok((select count(*) from public.log_entries where batch_id = b3 and dish_name = 'Cezario salotos su vištiena') = 3, 'the copies keep the dish name');
  perform test_helpers.ok((select count(*) from public.log_entries where batch_id = b3 and dish_id is null) = 1, 'the entry without a dish stays without');
  perform test_helpers.ok((select count(*) from public.log_entries where dish_id = d) = 4, 'the source dish is untouched');
  -- repeated call: the same copies, not new ones
  select count(*) into n from public.copy_entries(b3, ids1 || (select id from public.log_entries where client_id = c4), '2026-12-22', 'vakariene');
  perform test_helpers.ok(n = 4 and (select count(*) from public.log_entries where batch_id = b3) = 4, 'a repeated copy adds nothing');
  -- a second copy of the same dish is another dish
  select count(*) into n from public.copy_entries(b4, ids1, '2026-12-23');
  select distinct dish_id into nd2 from public.log_entries where batch_id = b4;
  perform test_helpers.ok(nd2 is not null and nd2 <> nd1 and nd2 <> d, 'every copy call makes its own dish');
  -- only some components copied: a dish of those
  select count(*) into n from public.copy_entries(b5, array[ids1[1], ids1[2]], '2026-12-24');
  perform test_helpers.ok(n = 2 and (select count(distinct dish_id) from public.log_entries where batch_id = b5) = 1, 'partial copy: a dish of the copied components');
end $$;
reset role;

-- another person sees nothing of it, cannot join it
select set_config('request.jwt.claims', '{"sub":"bb600000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n int;
begin
  select count(*) into n from public.log_entries where dish_id is not null;
  perform test_helpers.ok(n = 0, 'another person cannot read the dish entries, saw ' || n);
  -- same dish id of another person is just a new dish of this person (no leak, no conflict)
  select count(*) into n from public.log_meal(gen_random_uuid(), '2026-12-20', 'pietus', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'name', 'X', 'grams', 10, 'kcal_per100', 10,
      'dish_id', 'bb600000-0000-4000-8000-0000000000d1', 'dish_name', 'Mano patiekalas')));
  perform test_helpers.ok(n = 1, 'the other person can use that id for their own dish');
end $$;
reset role;

rollback;
select 'dish_group: OK';
