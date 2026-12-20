-- 1.3 PR B: Open Food Facts in the diary (log_meal with off_food_id), who may write off_foods, and the limit on asking OFF.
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
grant execute on function test_helpers.ok(boolean, text), test_helpers.expect_error(text, text[]) to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('bb200000-0000-4000-8000-0000000000a1', 'off1@example.invalid'),
  ('bb200000-0000-4000-8000-0000000000a2', 'off2@example.invalid');

-- A. who may write off_foods -------------------------------------------------------------------------------------------
set local role service_role;
do $$
begin
  insert into public.off_foods (id, barcode, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, salt_g_per100, license, source_url, source_version, import_batch)
    values ('bb200000-0000-4000-8000-0000000000f1', '4770000100016', 'Bandomasis sausainis', 480, 6, 20, 65, 0.8, 'ODbL 1.0', 'https://world.openfoodfacts.org/product/4770000100016', 'api 3.6', gen_random_uuid());
  update public.off_foods set name = 'Bandomasis sausainis (naujas)', kcal_per100 = 481 where barcode = '4770000100016';
  perform test_helpers.ok((select kcal_per100 from public.off_foods where barcode = '4770000100016') = 481, 'the server role can refresh a row');
  perform test_helpers.expect_error($q$delete from public.off_foods where barcode = '4770000100016'$q$, array['42501']);
  -- value_marks: an object, small
  perform test_helpers.ok((select value_marks from public.off_foods where barcode = '4770000100016') = '{}'::jsonb, 'marks start empty');
  update public.off_foods set value_marks = '{"salt": "<", "kcal": "from_kj"}' where barcode = '4770000100016';
  perform test_helpers.ok((select value_marks ->> 'salt' from public.off_foods where barcode = '4770000100016') = '<', 'marks are kept');
  perform test_helpers.expect_error($q$update public.off_foods set value_marks = '["<"]' where barcode = '4770000100016'$q$, array['23514']);
  perform test_helpers.expect_error($q$update public.off_foods set value_marks = null where barcode = '4770000100016'$q$, array['23502']);
  perform test_helpers.expect_error(format($q$update public.off_foods set value_marks = '{"salt": "%s"}' where barcode = '4770000100016'$q$, repeat('x', 400)), array['23514']);
  -- a row the database would refuse is refused for the server role as well
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, sugar_g_per100, carbs_g_per100, license, source_url, source_version, import_batch) values ('4770000100023', 'x', 50, 10, 'ODbL 1.0', 'u', 'v', gen_random_uuid())$q$, array['23514']);
end $$;
reset role;

select set_config('request.jwt.claims', '{"sub":"bb200000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.off_foods where barcode = '4770000100016') = 1, 'a signed-in person can read off_foods');
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, license, source_url, source_version, import_batch) values ('4770000100030', 'x', 'ODbL 1.0', 'u', 'v', gen_random_uuid())$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.off_foods set name = 'hacked'$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.off_foods$q$, array['42501']);
  -- the limit table is closed to the app
  perform test_helpers.expect_error($q$select * from public.off_calls$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.off_calls set called_at = now()$q$, array['42501']);
  perform test_helpers.expect_error($q$select public.off_take_slot('bb200000-0000-4000-8000-0000000000a1', '4770000100016')$q$, array['42501']);
end $$;
reset role;

set local role anon;
select test_helpers.expect_error($q$select * from public.off_foods$q$, array['42501']);
select test_helpers.expect_error($q$select * from public.off_calls$q$, array['42501']);
select test_helpers.expect_error($q$select public.off_take_slot('bb200000-0000-4000-8000-0000000000a1', '4770000100016')$q$, array['42501']);
reset role;

-- B. log_meal with off_food_id ------------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"bb200000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare r public.log_entries; r2 public.log_entries; r3 public.log_entries;
begin
  select * into r from public.log_meal('b5000000-0000-4000-8000-000000000001', '2027-08-01', 'pietus', 'barcode',
    '[{"client_id":"c5000000-0000-4000-8000-000000000001","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"verified","grams":50}]'::jsonb);
  perform test_helpers.ok(r.off_food_id = 'bb200000-0000-4000-8000-0000000000f1' and r.food_id is null and r.reference_food_id is null, 'the entry points to the OFF row');
  perform test_helpers.ok(r.name = 'Bandomasis sausainis (naujas)' and r.kcal_per100 = 481 and r.protein_g_per100 = 6 and r.salt_g_per100 = 0.8, 'name and values are copied from off_foods');
  perform test_helpers.ok(r.fiber_g_per100 is null and r.sugar_g_per100 is null, 'an unknown value stays null (not 0)');
  perform test_helpers.ok(r.confidence = 'estimated' and r.method = 'barcode', '"verified" is lowered to "estimated"');
  perform test_helpers.ok(abs(r.kcal - 240.5) < 0.01, 'kcal = per100 * grams / 100');
  select * into r2 from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'manual',
    '[{"client_id":"c5000000-0000-4000-8000-000000000002","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"unclear","grams":10}]'::jsonb);
  perform test_helpers.ok(r2.confidence = 'unclear', 'a lower claim stays as it is');

  -- refused shapes
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-000000000003","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"estimated","grams":50,"kcal_per100":1}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-000000000004","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"estimated","grams":50,"name":"Kitas"}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-000000000005","off_food_id":"bb200000-0000-4000-8000-0000000000f1","reference_food_id":"bb200000-0000-4000-8000-0000000000f2","confidence":"estimated","grams":50}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-000000000006","off_food_id":"bb200000-0000-4000-8000-0000000000f1","food_id":"bb200000-0000-4000-8000-0000000000f3","confidence":"estimated","grams":50}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-000000000007","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"estimated"}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-000000000008","off_food_id":"bb200000-0000-4000-8000-0000000000f1","grams":50}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-000000000009","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"estimated","portion_count":2,"grams":50}]')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-00000000000a","off_food_id":"bb200000-0000-4000-8000-0000000000ee","confidence":"estimated","grams":50}]')$q$, array['PT404']);
  perform test_helpers.expect_error($q$select * from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-00000000000b","off_food_id":"not-a-uuid","confidence":"estimated","grams":50}]')$q$, array['22P02']);

  -- the SAME call again after the OFF copy was refreshed (name and values changed): the same entry, not a conflict
  perform set_config('test.first_id', r.id::text, true);
end $$;
reset role;

set local role service_role;
update public.off_foods set name = 'Bandomasis sausainis (dar naujesnis)', kcal_per100 = 500, protein_g_per100 = null, imported_at = now() + interval '1 day' where barcode = '4770000100016';
reset role;

select set_config('request.jwt.claims', '{"sub":"bb200000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare r public.log_entries; r4 public.log_entries;
begin
  select * into r from public.log_meal('b5000000-0000-4000-8000-000000000001', '2027-08-01', 'pietus', 'barcode',
    '[{"client_id":"c5000000-0000-4000-8000-000000000001","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"verified","grams":50}]'::jsonb);
  perform test_helpers.ok(r.id = current_setting('test.first_id')::uuid, 'a repeat after a refreshed OFF copy is the same entry');
  perform test_helpers.ok(r.kcal_per100 = 481 and r.name = 'Bandomasis sausainis (naujas)', 'and it keeps the values of the time of logging');
  perform test_helpers.ok((select count(*) from public.log_entries where client_id = 'c5000000-0000-4000-8000-000000000001') = 1, 'one row');
  -- a real difference (other grams) is still a conflict
  perform test_helpers.expect_error($q$select * from public.log_meal('b5000000-0000-4000-8000-000000000001', '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-000000000001","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"verified","grams":60}]')$q$, array['PT409']);
  -- a new entry gets the refreshed values
  select * into r4 from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode',
    '[{"client_id":"c5000000-0000-4000-8000-0000000000d1","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"estimated","grams":100}]'::jsonb);
  perform test_helpers.ok(r4.kcal_per100 = 500 and r4.protein_g_per100 is null, 'a later entry uses the refreshed copy (unknown stays null)');
  -- a repeat of an entry that points to an off row but is sent as a plain own-food / name entry is a conflict, not "the same"
  perform test_helpers.expect_error($q$select * from public.log_meal('b5000000-0000-4000-8000-000000000001', '2027-08-01', 'pietus', 'barcode', '[{"client_id":"c5000000-0000-4000-8000-000000000001","name":"Bandomasis sausainis","confidence":"unclear","grams":50}]')$q$, array['PT409']);
end $$;
reset role;

-- another person: the OFF table is shared, the entries are not
select set_config('request.jwt.claims', '{"sub":"bb200000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
declare r public.log_entries;
begin
  select * into r from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode',
    '[{"client_id":"c5000000-0000-4000-8000-0000000000e1","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"estimated","grams":30}]'::jsonb);
  perform test_helpers.ok(r.user_id = 'bb200000-0000-4000-8000-0000000000a2', 'another person can log the same OFF product');
  perform test_helpers.ok((select count(*) from public.log_entries where client_id = 'c5000000-0000-4000-8000-000000000001') = 0, 'and does not see the first person''s entries');
  -- the first person's client_id used by the second person is a new entry of theirs, not the first person's
  select * into r from public.log_meal(gen_random_uuid(), '2027-08-01', 'pietus', 'barcode',
    '[{"client_id":"c5000000-0000-4000-8000-000000000001","off_food_id":"bb200000-0000-4000-8000-0000000000f1","confidence":"estimated","grams":50}]'::jsonb);
  perform test_helpers.ok(r.user_id = 'bb200000-0000-4000-8000-0000000000a2', 'client_id is per person');
end $$;
reset role;

-- C. the limit on asking OFF ---------------------------------------------------------------------------------------------
set local role service_role;
do $$
declare r jsonb; i integer; a uuid := 'bb200000-0000-4000-8000-0000000000a1'; b uuid := 'bb200000-0000-4000-8000-0000000000a2';
begin
  perform test_helpers.ok((select count(*) from public.off_calls) = 14, 'the ring has 14 places');
  -- bad arguments and settings are refused, never trusted
  perform test_helpers.expect_error($q$select public.off_take_slot(null, '4770000100016')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select public.off_take_slot('bb200000-0000-4000-8000-0000000000a1', '12; drop table x')$q$, array['PT400']);
  perform test_helpers.expect_error($q$select public.off_take_slot('bb200000-0000-4000-8000-0000000000a1', '4770000100016', 15)$q$, array['PT400']);
  perform test_helpers.expect_error($q$select public.off_take_slot('bb200000-0000-4000-8000-0000000000a1', '4770000100016', 10, 0)$q$, array['PT400']);

  -- the shared limit: 10 places, the 11th is refused with the time to wait (the person limit is set high so only the shared one counts)
  for i in 1..10 loop
    r := public.off_take_slot(case when i % 2 = 0 then a else b end, '47700001' || lpad(i::text, 5, '0'), 10, 14, 5);
    perform test_helpers.ok((r ->> 'ok')::boolean, format('place %s is given', i));
  end loop;
  r := public.off_take_slot(a, '4770000199999', 10, 14, 5);
  perform test_helpers.ok(not (r ->> 'ok')::boolean and r ->> 'reason' = 'global' and (r ->> 'retry_after')::int between 1 and 60, 'the 11th request in a minute is refused: ' || r::text);
  perform test_helpers.ok((select count(*) from public.off_calls where called_at > now() - interval '1 minute') = 10, 'a refused request leaves no trace');

  -- places run out of the minute: after 61 seconds all are free again (the ring is reused, not extended)
  update public.off_calls set called_at = called_at - interval '61 seconds';
  r := public.off_take_slot(a, '4770000199999', 10, 14, 5);
  perform test_helpers.ok((r ->> 'ok')::boolean, 'after the minute there is room again');
  perform test_helpers.ok((select count(*) from public.off_calls) = 14, 'the table did not grow');

  -- the limit per person
  update public.off_calls set called_at = '1970-01-01', user_id = null, barcode = null;
  for i in 1..3 loop
    r := public.off_take_slot(a, '47700002' || lpad(i::text, 5, '0'), 10, 3, 5);
    perform test_helpers.ok((r ->> 'ok')::boolean, 'person place ' || i);
  end loop;
  r := public.off_take_slot(a, '4770000299999', 10, 3, 5);
  perform test_helpers.ok(not (r ->> 'ok')::boolean and r ->> 'reason' = 'user', 'the 4th request of one person is refused: ' || r::text);
  r := public.off_take_slot(b, '4770000299999', 10, 3, 5);
  perform test_helpers.ok((r ->> 'ok')::boolean, 'another person still has places');

  -- the same person asking for the same code again within a few seconds
  r := public.off_take_slot(a, '4770000200001', 10, 14, 5);
  perform test_helpers.ok(not (r ->> 'ok')::boolean and r ->> 'reason' = 'repeat', 'the same code again at once is refused: ' || r::text);
  r := public.off_take_slot(b, '4770000200001', 10, 14, 5);
  perform test_helpers.ok((r ->> 'ok')::boolean, 'another person may ask for that code');
  update public.off_calls set called_at = called_at - interval '6 seconds' where user_id = a;
  r := public.off_take_slot(a, '4770000200001', 10, 14, 5);
  perform test_helpers.ok((r ->> 'ok')::boolean, 'after the few seconds the same code may be asked again');

  -- a person who is deleted leaves the ring as it is (the place stays, without a person)
  perform test_helpers.ok((select count(*) from public.off_calls) = 14, 'still 14 places');
end $$;
reset role;

rollback;
\echo 'off_foods tests: OK'
