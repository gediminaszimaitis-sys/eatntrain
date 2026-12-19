-- Daily targets as the app saves them (src/data/targets.ts): UPDATE the row of the day, else INSERT with an explicit user_id;
-- a second INSERT for the same day is a unique violation (the app then updates). One transaction, rolled back. Made-up people.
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
  ('bb000000-0000-4000-8000-0000000000a1', 'tg1@example.invalid'),
  ('bb000000-0000-4000-8000-0000000000a2', 'tg2@example.invalid');
insert into public.targets (user_id, valid_from, kcal, protein_g, fat_g, carbs_g, water_ml, reason) values
  ('bb000000-0000-4000-8000-0000000000a1', '2026-01-01', 2300, 150, 75, 250, 2000, 'Pradinis tikslas'),
  ('bb000000-0000-4000-8000-0000000000a2', '2026-01-01', 1900, 110, 60, 210, 2000, 'Pradinis tikslas');

select set_config('request.jwt.claims', '{"sub":"bb000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare r public.targets;
begin
  -- a new day: INSERT with user_id (it has no default), the other columns carried over by the app
  insert into public.targets (user_id, valid_from, kcal, protein_g, fat_g, carbs_g, water_ml, reason)
    values ('bb000000-0000-4000-8000-0000000000a1', '2090-06-01', 2100, 140.5, 75, 250, 2000, 'ranka') returning * into r;
  perform test_helpers.ok(r.kcal = 2100 and r.fat_g = 75 and r.water_ml = 2000, 'the new row carries fat, carbs and water over');
  -- the second INSERT for the same day is a unique violation (the app catches it and updates)
  perform test_helpers.expect_error($q$insert into public.targets (user_id, valid_from, kcal) values ('bb000000-0000-4000-8000-0000000000a1', '2090-06-01', 2000)$q$, array['23505']);
  -- the UPDATE the app makes: kcal, protein_g, reason only
  update public.targets set kcal = 2000, protein_g = null, reason = 'ranka' where id = r.id;
  perform test_helpers.ok((select kcal from public.targets where id = r.id) = 2000 and (select protein_g from public.targets where id = r.id) is null and (select fat_g from public.targets where id = r.id) = 75, 'the update changes only what it names');
  -- the day before still has the old target (latest valid_from <= day)
  perform test_helpers.ok((select kcal from public.targets where valid_from <= '2090-05-31' order by valid_from desc limit 1) = 2300, 'earlier days keep the old target');
  -- limits and ownership
  perform test_helpers.expect_error($q$insert into public.targets (user_id, valid_from, kcal) values ('bb000000-0000-4000-8000-0000000000a1', '2090-09-01', 20)$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.targets (user_id, valid_from, kcal) values ('bb000000-0000-4000-8000-0000000000a2', '2090-09-01', 2000)$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.targets set user_id = 'bb000000-0000-4000-8000-0000000000a2' where valid_from = '2090-06-01'$q$, array['42501']);
  perform test_helpers.ok((select count(*) from public.targets where user_id <> 'bb000000-0000-4000-8000-0000000000a1') = 0, 'only own rows are visible');
end $$;
reset role;

rollback;
\echo 'targets tests: OK'
