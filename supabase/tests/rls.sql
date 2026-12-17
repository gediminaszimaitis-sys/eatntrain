-- Row level security tests. Works on Supabase's local database (GitHub Actions) and, with
-- supabase/tests/support/plain-postgres.sql applied first, on a plain Postgres.
-- Everything happens in one transaction that is rolled back at the end.
\set ON_ERROR_STOP on
begin;

-- Two made-up people (not the seed ones, so this test does not depend on the seed).
insert into auth.users (id, email) values
  ('cccccccc-0000-4000-8000-00000000000c', 'c@example.invalid'),
  ('dddddddd-0000-4000-8000-00000000000d', 'd@example.invalid'),
  ('ffffffff-0000-4000-8000-00000000000f', 'f@example.invalid'); -- exists, has no profile yet
insert into public.profiles (user_id, height_cm) values
  ('cccccccc-0000-4000-8000-00000000000c', 170),
  ('dddddddd-0000-4000-8000-00000000000d', 180);
insert into public.targets (user_id, valid_from, kcal) values
  ('cccccccc-0000-4000-8000-00000000000c', '2026-01-01', 2000),
  ('dddddddd-0000-4000-8000-00000000000d', '2026-01-01', 2500);

-- 1. Every table in the public schema has row level security on (also catches future tables).
do $$
declare missing text;
begin
  select string_agg(c.relname, ', ') into missing
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if missing is not null then raise exception 'RLS is off for: %', missing; end if;
end $$;

-- 2. An unknown value stays NULL, it is never turned into 0.
do $$
begin
  if (select count(*) from public.profiles where user_id = 'cccccccc-0000-4000-8000-00000000000c'
      and birth_year is null and sex is null and activity is null) <> 1 then
    raise exception 'unknown profile values must be NULL';
  end if;
end $$;

-- 3. A visitor who is not signed in gets nothing.
set local role anon;
do $$
begin
  begin
    perform count(*) from public.profiles;
    raise exception 'anon could read profiles';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from public.targets;
    raise exception 'anon could read targets';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.profiles (user_id) values ('cccccccc-0000-4000-8000-00000000000c');
    raise exception 'anon could insert';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 4. Person C sees and changes only their own rows.
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-00000000000c","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n int;
begin
  if (select count(*) from public.profiles) <> 1 then raise exception 'C must see exactly one profile'; end if;
  if (select count(*) from public.profiles where user_id = 'dddddddd-0000-4000-8000-00000000000d') <> 0 then
    raise exception 'C can see the profile of D';
  end if;
  if (select count(*) from public.targets) <> 1 then raise exception 'C must see exactly one target'; end if;
  if (select kcal from public.targets) <> 2000 then raise exception 'C sees the wrong target'; end if;

  -- cannot create rows for D
  begin
    insert into public.profiles (user_id) values ('ffffffff-0000-4000-8000-00000000000f');
    raise exception 'C created a profile for someone else';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.targets (user_id, valid_from, kcal) values ('dddddddd-0000-4000-8000-00000000000d', '2026-02-01', 1);
    raise exception 'C created a target for D';
  exception when insufficient_privilege then null; end;

  -- changing D's rows touches nothing
  update public.profiles set height_cm = 1 where user_id = 'dddddddd-0000-4000-8000-00000000000d';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'C changed the profile of D'; end if;
  update public.targets set kcal = 1000 where user_id = 'dddddddd-0000-4000-8000-00000000000d';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'C changed the target of D'; end if;

  -- own rows can be changed
  update public.profiles set height_cm = 171 where user_id = 'cccccccc-0000-4000-8000-00000000000c';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'C cannot change their own profile'; end if;
  update public.targets set kcal = 2100 where user_id = 'cccccccc-0000-4000-8000-00000000000c';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'C cannot change their own target'; end if;

  -- cannot hand a row over to D, and cannot delete anything
  begin
    update public.profiles set user_id = 'dddddddd-0000-4000-8000-00000000000d' where user_id = 'cccccccc-0000-4000-8000-00000000000c';
    raise exception 'C handed the profile to D';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.profiles;
    raise exception 'C could delete profiles';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.targets;
    raise exception 'C could delete targets';
  exception when insufficient_privilege then null; end;

  -- values are checked
  begin
    insert into public.targets (user_id, valid_from, kcal) values ('cccccccc-0000-4000-8000-00000000000c', '2026-03-01', 0);
    raise exception 'a target of 0 kcal was accepted';
  exception when check_violation then null; end;
  begin
    insert into public.profiles (user_id) values ('cccccccc-0000-4000-8000-00000000000c');
    raise exception 'a second profile was accepted';
  exception when unique_violation then null; end;
end $$;
reset role;

-- 5. Person D sees only D's data, even though C changed theirs.
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-4000-8000-00000000000d","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.profiles) <> 1 or (select height_cm from public.profiles) <> 180 then
    raise exception 'D sees wrong profile data';
  end if;
  if (select kcal from public.targets) <> 2500 then raise exception 'D sees wrong target data'; end if;
end $$;
reset role;

-- 6. A signed-in person without a matching user id sees nothing.
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-00000000000e","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if (select count(*) from public.profiles) <> 0 or (select count(*) from public.targets) <> 0 then
    raise exception 'a stranger can see data';
  end if;
end $$;
reset role;

rollback;
\echo RLS tests: OK
