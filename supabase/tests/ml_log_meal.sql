-- (the days are counted back from today: recent_foods / frequent_foods skip days that have not come yet)
-- 1.3b PR 2: log_meal in millilitres, the retry rule, recent_foods / frequent_foods with the new columns and their rights.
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
  ('bb300000-0000-4000-8000-0000000000a1', 'mlm1@example.invalid'),
  ('bb300000-0000-4000-8000-0000000000a2', 'mlm2@example.invalid');

set local role service_role;
insert into public.off_foods (id, barcode, name, kcal_per100, carbs_g_per100, license, source_url, source_version, import_batch, basis, package_ml)
  values ('bb300000-0000-4000-8000-0000000000f1', '99900000000103', 'Bandomasis gėrimas OFF', 42, 10.6, 'ODbL', 'https://example.invalid/1', 'v1',
          'bb300000-0000-4000-8000-0000000000b1', 'ml', 330);
insert into public.off_foods (id, barcode, name, kcal_per100, license, source_url, source_version, import_batch)
  values ('bb300000-0000-4000-8000-0000000000f2', '99900000000110', 'Bandomasis sausainis OFF', 480, 'ODbL', 'https://example.invalid/2', 'v1',
          'bb300000-0000-4000-8000-0000000000b1');
reset role;

select set_config('request.jwt.claims', '{"sub":"bb300000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  fm uuid := 'bb300000-0000-4000-8000-0000000000e1';
  fg uuid := 'bb300000-0000-4000-8000-0000000000e2';
  batch uuid := 'bb300000-0000-4000-8000-0000000000c0';
  e public.log_entries; e2 public.log_entries; r record; t_before record; t_after record; ref uuid; n int;
begin
  insert into public.foods (id, name, basis, kcal_per100, carbs_g_per100, package_ml) values (fm, 'Bandomoji kola', 'ml', 42, 10.6, 330);
  insert into public.foods (id, name, kcal_per100) values (fg, 'Bandomoji duona', 250);
  select id into ref from public.reference_foods limit 1;

  -- a grams entry first: the sums of its day must not change by anything below
  select * into e from public.log_meal(batch, (public.vilnius_today() - 9), 'pusryciai', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000101', 'food_id', fg, 'grams', 120, 'confidence', 'estimated')));
  perform test_helpers.ok(e.basis = 'g' and e.grams = 120 and e.ml is null and e.kcal = 300, 'a grams item is logged as before');
  select * into t_before from public.day_totals((public.vilnius_today() - 9));

  -- A. own food in ml
  select * into e from public.log_meal(batch, (public.vilnius_today() - 8), 'uzkandziai', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000102', 'food_id', fm, 'ml', 250, 'confidence', 'verified')));
  perform test_helpers.ok(e.basis = 'ml' and e.ml = 250 and e.grams is null and e.kcal = 105 and e.carbs_g = 26.5, format('own ml food: 250 ml = %s kcal, %s g carbs', e.kcal, e.carbs_g));
  perform test_helpers.ok(e.confidence = 'estimated', 'an unchecked own food stays capped at estimated');

  -- B. the unit is checked, nothing is written for a wrong one, nothing is converted
  select count(*) into n from public.log_entries;
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000111', 'food_id', %L, 'grams', 250, 'confidence', 'estimated')))$q$, batch, fm), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000112', 'food_id', %L, 'ml', 250, 'confidence', 'estimated')))$q$, batch, fg), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000113', 'reference_food_id', %L, 'ml', 250, 'confidence', 'estimated')))$q$, batch, ref), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000114', 'off_food_id', 'bb300000-0000-4000-8000-0000000000f1', 'grams', 250, 'confidence', 'estimated')))$q$, batch), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000115', 'off_food_id', 'bb300000-0000-4000-8000-0000000000f2', 'ml', 250, 'confidence', 'estimated')))$q$, batch), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000116', 'food_id', %L, 'ml', 250, 'grams', 250, 'confidence', 'estimated')))$q$, batch, fm), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000117', 'food_id', %L, 'confidence', 'estimated')))$q$, batch, fm), array['PT400']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000118', 'food_id', %L, 'ml', 0, 'confidence', 'estimated')))$q$, batch, fm), array['23514']);
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000119', 'food_id', %L, 'ml', 250, 'portion_count', 2, 'confidence', 'estimated')))$q$, batch, fm), array['PT400']);
  perform test_helpers.ok((select count(*) from public.log_entries) = n, 'a refused item writes nothing');

  -- C. OFF in ml; the claim is at most estimated; the copy has the OFF values
  select * into e from public.log_meal(batch, (public.vilnius_today() - 7), 'uzkandziai', 'barcode',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000103', 'off_food_id', 'bb300000-0000-4000-8000-0000000000f1', 'ml', 330, 'confidence', 'verified')));
  perform test_helpers.ok(e.basis = 'ml' and e.ml = 330 and e.kcal = 138.6 and e.confidence = 'estimated' and e.off_food_id is not null, 'OFF ml: 330 ml = 138.6 kcal, estimated');

  -- D. free text: either unit, values are per that unit
  select * into e from public.log_meal(batch, (public.vilnius_today() - 6), 'uzkandziai', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000104', 'name', 'Laisvas gėrimas', 'ml', 200, 'kcal_per100', 50)));
  perform test_helpers.ok(e.basis = 'ml' and e.ml = 200 and e.kcal = 100 and e.confidence = 'unclear', 'free text in ml');
  select * into e from public.log_meal(batch, (public.vilnius_today() - 6), 'uzkandziai', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000105', 'name', 'Laisvas maistas', 'grams', 200, 'kcal_per100', 50)));
  perform test_helpers.ok(e.basis = 'g' and e.grams = 200 and e.kcal = 100, 'free text in grams as before');
  -- the AI grams estimate stays an audit number for an ml item (it is never the amount)
  select * into e from public.log_meal(batch, (public.vilnius_today() - 5), 'pietus', 'photo',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000106', 'food_id', fm, 'ml', 300, 'ai_grams_estimate', 280, 'confidence', 'estimated')));
  perform test_helpers.ok(e.ml = 300 and e.ai_grams_estimate = 280 and e.grams is null, 'the AI grams estimate is kept apart from the ml amount');

  -- E. retries: the same item again gives back the same entry; a different amount is a conflict
  select * into e from public.log_entries where client_id = 'bb300000-0000-4000-8000-000000000102';
  select * into e2 from public.log_meal(batch, (public.vilnius_today() - 8), 'uzkandziai', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000102', 'food_id', fm, 'ml', 250, 'confidence', 'verified')));
  perform test_helpers.ok(e2.id = e.id and (select count(*) from public.log_entries where client_id = e.client_id) = 1, 'a retry in ml returns the same entry');
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'uzkandziai', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000102', 'food_id', %L, 'ml', 300, 'confidence', 'verified')))$q$, batch, fm), array['PT409']);
  -- the same client_id with the other unit is a conflict as well (not silently the same entry)
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 8), 'uzkandziai', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000102', 'name', 'x', 'grams', 250)))$q$, batch), array['PT409']);
  -- an old grams retry works exactly as before
  select * into e from public.log_entries where client_id = 'bb300000-0000-4000-8000-000000000101';
  select * into e2 from public.log_meal(batch, (public.vilnius_today() - 9), 'pusryciai', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000101', 'food_id', fg, 'grams', 120, 'confidence', 'estimated')));
  perform test_helpers.ok(e2.id = e.id, 'a grams retry returns the same entry');

  -- F. the sums of the grams day are exactly as before
  select * into t_after from public.day_totals((public.vilnius_today() - 9));
  perform test_helpers.ok(t_after.kcal = t_before.kcal and t_after.entries = t_before.entries and t_after.kcal_known = t_before.kcal_known, 'the grams day sums are unchanged');
end $$;
reset role;

-- G. a retry after the OFF product changed its unit (the server rewrote it in grams): the SAME entry comes back, no unit_mismatch
set local role service_role;
update public.off_foods set basis = 'g', package_ml = null, serving_g = 330 where id = 'bb300000-0000-4000-8000-0000000000f1';
reset role;
select set_config('request.jwt.claims', '{"sub":"bb300000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  batch uuid := 'bb300000-0000-4000-8000-0000000000c0';
  e public.log_entries; e2 public.log_entries;
begin
  select * into e from public.log_entries where client_id = 'bb300000-0000-4000-8000-000000000103';
  select * into e2 from public.log_meal(batch, (public.vilnius_today() - 7), 'uzkandziai', 'barcode',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000103', 'off_food_id', 'bb300000-0000-4000-8000-0000000000f1', 'ml', 330, 'confidence', 'verified')));
  perform test_helpers.ok(e2.id = e.id and e2.basis = 'ml' and e2.ml = 330 and e2.kcal = 138.6, 'a retry after the product changed unit returns the same entry');
  -- a NEW item for the product in its new unit (grams) works, in ml it is refused
  perform test_helpers.expect_error(format($q$select * from public.log_meal(%L, (public.vilnius_today() - 7), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000121', 'off_food_id', 'bb300000-0000-4000-8000-0000000000f1', 'ml', 100, 'confidence', 'estimated')))$q$, batch), array['PT400']);
  select * into e2 from public.log_meal(batch, (public.vilnius_today() - 7), 'pietus', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000122', 'off_food_id', 'bb300000-0000-4000-8000-0000000000f1', 'grams', 100, 'confidence', 'estimated')));
  perform test_helpers.ok(e2.basis = 'g' and e2.grams = 100, 'a new item follows the new unit');

end $$;
reset role;
-- all rows of one transaction have the same clock: give them an order by day (and a late one for the OFF entry in grams)
update public.log_entries set created_at = timestamptz '2031-03-01 00:00:00+00' + (local_date - (public.vilnius_today() - 9)) * interval '1 hour'
  + (case when client_id = 'bb300000-0000-4000-8000-000000000122' then interval '1 minute' else interval '0' end);
select set_config('request.jwt.claims', '{"sub":"bb300000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare r record;
begin
  -- H. recent_foods / frequent_foods: the first ten columns as before, three new ones at the end
  perform test_helpers.ok((select string_agg(a.attname, ',' order by a.attnum) from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
      lateral (select attname, attnum from (select unnest(p.proargnames) as attname, generate_series(1, array_length(p.proargnames, 1)) as attnum) z where attnum > coalesce(p.pronargs, 0)) a
    where n.nspname = 'public' and p.proname = 'recent_foods') = 'kind,product_id,name,last_grams,last_portion_label,last_portion_count,last_meal,last_local_date,last_logged_at,times_logged,last_ml,last_basis,product_basis',
    'recent_foods: the old ten columns first, three new at the end');
  select * into r from public.recent_foods(50) where product_id = 'bb300000-0000-4000-8000-0000000000e1';
  perform test_helpers.ok(r.last_basis = 'ml' and r.last_ml = 300 and r.last_grams is null and r.product_basis = 'ml', 'recent: an ml food shows its last ml and unit');
  select * into r from public.recent_foods(50) where product_id = 'bb300000-0000-4000-8000-0000000000e2';
  perform test_helpers.ok(r.last_basis = 'g' and r.last_grams = 120 and r.last_ml is null and r.product_basis = 'g', 'recent: a grams food as before');
  select * into r from public.recent_foods(50) where product_id = 'bb300000-0000-4000-8000-0000000000f1';
  perform test_helpers.ok(r.last_basis = 'g' and r.last_grams = 100 and r.product_basis = 'g', 'recent: the OFF food was last logged in grams after its unit changed');
  select * into r from public.frequent_foods(60, 50) where product_id = 'bb300000-0000-4000-8000-0000000000e1';
  perform test_helpers.ok(r.last_basis = 'ml' and r.product_basis = 'ml' and r.times_logged = 2, 'frequent: unit columns and the count');
end $$;
reset role;

-- I. rights of the food lists and of log_meal: signed-in people only (not visitors, not PUBLIC)
do $$
begin
  perform test_helpers.ok(has_function_privilege('authenticated', 'public.recent_foods(integer)', 'execute')
    and has_function_privilege('authenticated', 'public.frequent_foods(integer,integer)', 'execute')
    and has_function_privilege('authenticated', 'public.log_meal(uuid,date,text,text,jsonb,text)', 'execute'), 'signed-in people can call the functions');
  perform test_helpers.ok(not has_function_privilege('anon', 'public.recent_foods(integer)', 'execute')
    and not has_function_privilege('anon', 'public.frequent_foods(integer,integer)', 'execute')
    and not has_function_privilege('anon', 'public.log_meal(uuid,date,text,text,jsonb,text)', 'execute'), 'visitors cannot call the functions');
  perform test_helpers.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
      lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where n.nspname = 'public' and p.proname in ('recent_foods', 'frequent_foods', 'log_meal') and a.grantee = 0), 'PUBLIC has no right on the functions');
end $$;

-- J. the other person sees none of it
select set_config('request.jwt.claims', '{"sub":"bb300000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.recent_foods(50)) = 0 and (select count(*) from public.frequent_foods(60, 50)) = 0, 'another person has empty lists');
  perform test_helpers.expect_error($q$select * from public.log_meal('bb300000-0000-4000-8000-0000000000c9', (public.vilnius_today() - 8), 'pietus', 'manual', jsonb_build_array(jsonb_build_object('client_id', 'bb300000-0000-4000-8000-000000000131', 'food_id', 'bb300000-0000-4000-8000-0000000000e1', 'ml', 100, 'confidence', 'estimated')))$q$, array['PT404']);
end $$;
reset role;

rollback;
select 'ml_log_meal: OK';
