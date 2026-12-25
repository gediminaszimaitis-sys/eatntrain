-- 1.4b PR 1: Apple Health import: measurements.source/external_key, health_import_keys, create_health_key, revoke_health_key, health_import.
-- One transaction, rolled back. Made-up people. (Keys are made-up too: key_hash is a made-up 64-character hex text.)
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
  ('bb800000-0000-4000-8000-0000000000a1', 'hi1@example.invalid'),
  ('bb800000-0000-4000-8000-0000000000a2', 'hi2@example.invalid');

-- rights
do $$
begin
  perform test_helpers.ok(exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'health_import_keys' and c.relrowsecurity), 'keys: row level security on');
  perform test_helpers.ok(not has_table_privilege('anon', 'public.health_import_keys', 'select'), 'keys: visitors cannot read');
  perform test_helpers.ok(not has_table_privilege('authenticated', 'public.health_import_keys', 'insert') and not has_table_privilege('authenticated', 'public.health_import_keys', 'update')
    and not has_table_privilege('authenticated', 'public.health_import_keys', 'delete'), 'keys: people cannot write the table directly');
  perform test_helpers.ok(not has_column_privilege('authenticated', 'public.health_import_keys', 'key_hash', 'select'), 'keys: the hash cannot be read by people');
  perform test_helpers.ok(has_column_privilege('authenticated', 'public.health_import_keys', 'key_id', 'select') and has_column_privilege('authenticated', 'public.health_import_keys', 'last_used_at', 'select'), 'keys: the other columns can');
  perform test_helpers.ok(not has_table_privilege('service_role', 'public.health_import_keys', 'select') and not has_table_privilege('service_role', 'public.measurements', 'select')
    and not has_table_privilege('service_role', 'public.measurements', 'insert') and not has_table_privilege('service_role', 'public.measurements', 'delete'), 'the server role has no rights on the tables');
  perform test_helpers.ok(not has_column_privilege('service_role', 'public.measurements', 'amount', 'select') and not has_column_privilege('service_role', 'public.health_import_keys', 'key_hash', 'select'), 'the server role cannot read amounts or hashes');
  perform test_helpers.ok(has_function_privilege('service_role', 'public.health_import(text,text,jsonb)', 'execute'), 'service_role runs health_import');
  perform test_helpers.ok(not has_function_privilege('authenticated', 'public.health_import(text,text,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.health_import(text,text,jsonb)', 'execute'), 'people and visitors cannot run health_import');
  perform test_helpers.ok(has_function_privilege('authenticated', 'public.create_health_key(text,text,text)', 'execute')
    and has_function_privilege('authenticated', 'public.revoke_health_key(uuid)', 'execute'), 'people make and revoke keys');
  perform test_helpers.ok(not has_function_privilege('anon', 'public.create_health_key(text,text,text)', 'execute')
    and not has_function_privilege('anon', 'public.revoke_health_key(uuid)', 'execute'), 'visitors cannot');
  perform test_helpers.ok(not has_column_privilege('authenticated', 'public.measurements', 'source', 'update') and not has_column_privilege('authenticated', 'public.measurements', 'external_key', 'update'), 'people cannot relabel rows');
  perform test_helpers.ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('create_health_key','revoke_health_key','health_import') and p.prosecdef and exists (select 1 from unnest(p.proconfig) c where c = 'search_path=""')) = 3, 'the three functions are security definer with an empty search_path');
end $$;

-- ===== person 1: keys =====
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  h1 text := repeat('a', 64);
  h2 text := repeat('b', 64);
  r jsonb;
  r2 jsonb;
  n int;
begin
  r := public.create_health_key('AbCd1234', h1, 'Mano iPhone');
  perform test_helpers.ok(r ->> 'key_id' = 'AbCd1234' and r ->> 'label' = 'Mano iPhone' and r ->> 'revoked_at' is null and r ? 'id' and not (r ? 'key_hash'), 'a key is made (the hash is not returned)');
  -- retry: the same call returns the same row, nothing is revoked
  r2 := public.create_health_key('AbCd1234', h1, 'Mano iPhone');
  perform test_helpers.ok(r2 ->> 'id' = r ->> 'id' and r2 ->> 'revoked_at' is null, 'a retry returns the same row');
  select count(*) into n from public.health_import_keys where revoked_at is null;
  perform test_helpers.ok(n = 1, 'one active key');
  -- the same key_id with another hash is not "the same call"
  perform test_helpers.expect_error(format($q$select public.create_health_key('AbCd1234', %L, null)$q$, h2), array['PT409']);
  -- a new key revokes the old one
  r2 := public.create_health_key('ZyXw_987', h2, null);
  perform test_helpers.ok(r2 ->> 'label' is null and r2 ->> 'revoked_at' is null, 'the second key is active');
  select count(*) into n from public.health_import_keys where revoked_at is null;
  perform test_helpers.ok(n = 1, 'still one active key');
  perform test_helpers.ok((select revoked_at is not null from public.health_import_keys where key_id = 'AbCd1234'), 'the old key was revoked');
  -- a retry of the FIRST key now returns it as it is (revoked), and does not revoke the new one
  r := public.create_health_key('AbCd1234', h1, 'Mano iPhone');
  perform test_helpers.ok(r ->> 'revoked_at' is not null, 'a late retry of the old key shows it revoked');
  perform test_helpers.ok((select revoked_at is null from public.health_import_keys where key_id = 'ZyXw_987'), 'the new key is untouched by that retry');
  -- validations
  perform test_helpers.expect_error($q$select public.create_health_key('short', repeat('a', 64), null)$q$, array['PT400']);
  perform test_helpers.expect_error($q$select public.create_health_key('has space', repeat('a', 64), null)$q$, array['PT400']);
  perform test_helpers.expect_error($q$select public.create_health_key(null, repeat('a', 64), null)$q$, array['PT400']);
  perform test_helpers.expect_error($q$select public.create_health_key('Valid_k1', repeat('A', 64), null)$q$, array['PT400']);
  perform test_helpers.expect_error($q$select public.create_health_key('Valid_k1', repeat('a', 63), null)$q$, array['PT400']);
  perform test_helpers.expect_error($q$select public.create_health_key('Valid_k1', null, null)$q$, array['PT400']);
  perform test_helpers.expect_error(format($q$select public.create_health_key('Valid_k1', %L, %L)$q$, h1, repeat('x', 61)), array['PT400']);
  perform test_helpers.ok((select count(*) from public.health_import_keys) = 2, 'bad calls made nothing');
  -- reading: the safe columns work, the hash and "select *" do not
  perform test_helpers.ok((select count(*) from (select id, key_id, label, created_at, last_used_at, revoked_at from public.health_import_keys) q) = 2, 'a person reads their keys');
  perform test_helpers.expect_error($q$select key_hash from public.health_import_keys$q$, array['42501']);
  perform test_helpers.expect_error($q$select * from public.health_import_keys$q$, array['42501']);
  perform test_helpers.expect_error($q$select count(*) from public.health_import_keys where key_hash = repeat('a', 64)$q$, array['42501']);
  -- no direct writes
  perform test_helpers.expect_error($q$insert into public.health_import_keys (key_id, key_hash) values ('Direct_01', repeat('c', 64))$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.health_import_keys set revoked_at = null$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.health_import_keys$q$, array['42501']);
end $$;
reset role;

-- ===== person 2: cannot see or touch person 1's keys =====
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  r jsonb;
  k1 uuid;
begin
  perform test_helpers.ok((select count(*) from public.health_import_keys) = 0, 'person 2 sees no keys of person 1');
  reset role;
  select id into k1 from public.health_import_keys where key_id = 'ZyXw_987';
  set local role authenticated;
  perform test_helpers.expect_error(format($q$select public.revoke_health_key(%L)$q$, k1), array['PT404']);
  perform test_helpers.expect_error(format($q$select public.revoke_health_key(%L)$q$, gen_random_uuid()), array['PT404']);
  -- person 1's key_id cannot be taken over
  perform test_helpers.expect_error($q$select public.create_health_key('ZyXw_987', repeat('b', 64), null)$q$, array['PT409']);
  perform test_helpers.expect_error($q$select public.create_health_key('AbCd1234', repeat('a', 64), null)$q$, array['PT409']);
  r := public.create_health_key('Pers2_k1', repeat('d', 64), 'Antras');
  perform test_helpers.ok(r ->> 'key_id' = 'Pers2_k1', 'person 2 makes their own key');
  reset role;
  perform test_helpers.ok((select revoked_at is null from public.health_import_keys where key_id = 'ZyXw_987'), 'person 1''s key is still active');
  set local role authenticated;
end $$;
reset role;

-- ===== visitors =====
set local role anon;
do $$
begin
  perform test_helpers.expect_error($q$select public.create_health_key('Anon_k01', repeat('a', 64), null)$q$, array['42501']);
  perform test_helpers.expect_error($q$select public.revoke_health_key(gen_random_uuid())$q$, array['42501']);
  perform test_helpers.expect_error($q$select public.health_import('AbCd1234', repeat('a', 64), '[]')$q$, array['42501']);
  perform test_helpers.expect_error($q$select count(*) from public.health_import_keys$q$, array['42501']);
end $$;
reset role;

-- ===== revoke: own key, idempotent =====
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  k uuid;
  r jsonb;
begin
  select id into k from public.health_import_keys where key_id = 'Pers2_k1';
  r := public.revoke_health_key(k);
  perform test_helpers.ok(r ->> 'revoked_at' is not null, 'own key revoked');
  r := public.revoke_health_key(k);
  perform test_helpers.ok(r ->> 'revoked_at' is not null, 'revoking again is harmless');
  -- the person has no active key now: a new one is allowed
  r := public.create_health_key('Pers2_k2', repeat('e', 64), null);
  perform test_helpers.ok(r ->> 'revoked_at' is null, 'a new key after revoking');
end $$;
reset role;

-- ===== measurements: people cannot make imported rows =====
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  r public.measurements;
begin
  perform test_helpers.expect_error(format($q$insert into public.measurements (client_id, kind, amount, source, external_key) values (%L, 'water', 250, 'apple_health_shortcut', 'k1')$q$, gen_random_uuid()), array['42501']);
  perform test_helpers.expect_error(format($q$insert into public.measurements (client_id, kind, amount, source) values (%L, 'water', 250, 'apple_health_shortcut')$q$, gen_random_uuid()), array['42501']);
  perform test_helpers.expect_error(format($q$insert into public.measurements (client_id, kind, amount, external_key) values (%L, 'water', 250, 'k1')$q$, gen_random_uuid()), array['42501', '23514']);
  perform test_helpers.expect_error(format($q$insert into public.measurements (client_id, kind, amount, source) values (%L, 'water', 250, 'Bad Source')$q$, gen_random_uuid()), array['42501', '23514']);
  -- the normal ways keep working and say 'manual'
  r := public.log_measurement(gen_random_uuid(), 'water', 250);
  perform test_helpers.ok(r.source = 'manual' and r.external_key is null, 'log_measurement writes a manual row');
  insert into public.measurements (client_id, kind, amount) values (gen_random_uuid(), 'weight', 82000);
  perform test_helpers.ok((select source = 'manual' and external_key is null from public.measurements where amount = 82000), 'a plain insert is manual');
  insert into public.measurements (client_id, kind, amount, source) values (gen_random_uuid(), 'weight', 81000, 'manual');
  -- no relabelling
  perform test_helpers.expect_error($q$update public.measurements set source = 'apple_health_shortcut'$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.measurements set external_key = 'x'$q$, array['42501']);
end $$;
reset role;

-- ===== health_import =====
-- (as the server role; the person's own rows are read back as the owner of the tables to check them)
do $$
declare
  c_good text := repeat('b', 64);
  u1 uuid := 'bb800000-0000-4000-8000-0000000000a1';
  u2 uuid := 'bb800000-0000-4000-8000-0000000000a2';
  r jsonb;
  r_unknown jsonb;
  r_wrong jsonb;
  r_revoked jsonb;
  n int;
  m public.measurements;
  manual_id uuid;
  imported_id uuid;
begin
  set local role service_role;

  -- the same answer for an unknown key, a wrong hash, a revoked key (AbCd1234 was revoked above) and rubbish
  r_unknown := public.health_import('NoSuchKy', c_good, '[]');
  r_wrong := public.health_import('ZyXw_987', repeat('c', 64), '[]');
  r_revoked := public.health_import('AbCd1234', repeat('a', 64), '[]');
  perform test_helpers.ok(r_unknown = jsonb_build_object('ok', false, 'reason', 'unauthorized'), 'unknown key: unauthorized');
  perform test_helpers.ok(r_wrong = r_unknown and r_revoked = r_unknown, 'wrong and revoked keys get the identical answer');
  perform test_helpers.ok(public.health_import(null, null, null) = r_unknown and public.health_import('x', c_good, '[]') = r_unknown and public.health_import('ZyXw_987', null, '[]') = r_unknown, 'rubbish: the same answer');
  reset role;
  perform test_helpers.ok((select last_used_at is null from public.health_import_keys where key_id = 'ZyXw_987'), 'a refused call does not mark the key as used');
  set local role service_role;

  -- records of the wrong shape (after a good key)
  r := public.health_import('ZyXw_987', c_good, null);
  perform test_helpers.ok(r ->> 'reason' = 'bad_request' and (r ->> 'ok')::boolean = false, 'records must be a list');
  r := public.health_import('ZyXw_987', c_good, '{"a":1}');
  perform test_helpers.ok(r ->> 'reason' = 'bad_request', 'records must be a list (object)');
  r := public.health_import('ZyXw_987', c_good, '[]');
  perform test_helpers.ok((r ->> 'ok')::boolean and (r ->> 'inserted')::int = 0 and (r ->> 'duplicates')::int = 0 and r -> 'rejected' = '[]'::jsonb, 'an empty list is fine');
  reset role;
  perform test_helpers.ok((select last_used_at is not null from public.health_import_keys where key_id = 'ZyXw_987'), 'a good call marks the key as used');
  set local role service_role;

  -- a valid record: a weight (the day follows Vilnius time)
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'weight', 'amount', 82400, 'measured_at', to_char(now() - interval '3 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'weight:1')));
  perform test_helpers.ok((r ->> 'ok')::boolean, 'a good call is ok');
  reset role;
  select * into m from public.measurements where external_key = 'weight:1';
  perform test_helpers.ok(m.user_id = u1 and m.kind = 'weight' and m.amount = 82400 and m.source = 'apple_health_shortcut' and m.deleted_at is null and m.client_id is not null
    and m.local_date = public.vilnius_today(m.measured_at), 'the weight is stored for person 1 with its day');

  -- Vilnius winter (UTC+2) 22:30Z and summer (UTC+3) 21:30Z are already the next day
  perform test_helpers.ok(public.vilnius_today(timestamptz '2026-12-24 22:30:00+00') = date '2026-12-25' and public.vilnius_today(timestamptz '2026-07-01 21:30:00+00') = date '2026-07-02', 'the day rule: Vilnius winter and summer');

  -- a record near "now" whose UTC time crosses midnight in Vilnius is written with the Vilnius day
  declare v_t timestamptz := date_trunc('day', now() at time zone 'Europe/Vilnius') at time zone 'Europe/Vilnius' - interval '1 hour';  -- 23:00 Vilnius yesterday
  begin
    set local role service_role;
    r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
      jsonb_build_object('kind', 'water', 'amount', 200, 'measured_at', to_char(v_t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'late:1'),
      jsonb_build_object('kind', 'water', 'amount', 210, 'measured_at', to_char((v_t + interval '2 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'late:2')));
    reset role;
    perform test_helpers.ok((r ->> 'inserted')::int = 2, 'both late records inserted');
    perform test_helpers.ok((select local_date from public.measurements where external_key = 'late:1') = (public.vilnius_today() - 1), 'a Vilnius 23:00 record belongs to yesterday');
    perform test_helpers.ok((select local_date from public.measurements where external_key = 'late:2') = public.vilnius_today(), 'a Vilnius 01:00 record belongs to today');
  end;

  -- the moment is cut to whole seconds
  set local role service_role;
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'water', 'amount', 100, 'measured_at', to_char(now() - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS".987654Z"'), 'source', 'apple_health_shortcut', 'external_key', 'frac:1')));
  reset role;
  perform test_helpers.ok((select measured_at = date_trunc('second', measured_at) from public.measurements where external_key = 'frac:1'), 'whole seconds');

  -- duplicates: the same call again changes nothing and counts duplicates; inside one batch twice = one insert + one duplicate
  set local role service_role;
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'water', 'amount', 100, 'measured_at', to_char(now() - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'dup:1'),
    jsonb_build_object('kind', 'water', 'amount', 100, 'measured_at', to_char(now() - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'dup:1')));
  perform test_helpers.ok((r ->> 'inserted')::int = 1 and (r ->> 'duplicates')::int = 1, 'twice in one batch: one insert and one duplicate');
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'water', 'amount', 999, 'measured_at', to_char(now() - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'dup:1')));
  perform test_helpers.ok((r ->> 'inserted')::int = 0 and (r ->> 'duplicates')::int = 1, 'sent again: a duplicate');
  reset role;
  perform test_helpers.ok((select count(*) = 1 and min(amount) = 100 from public.measurements where external_key = 'dup:1'), 'the first value stayed (an import never changes a row)');

  -- an imported row that the person deleted is NOT brought back, and the record is a duplicate
  select id into imported_id from public.measurements where external_key = 'dup:1';
  update public.measurements set deleted_at = now() where id = imported_id;
  set local role service_role;
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'water', 'amount', 100, 'measured_at', to_char(now() - interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'dup:1')));
  reset role;
  perform test_helpers.ok((r ->> 'duplicates')::int = 1 and (select deleted_at is not null from public.measurements where id = imported_id), 'a deleted imported row stays deleted');
  perform test_helpers.ok((select count(*) from public.measurements where external_key = 'dup:1') = 1, 'no second row');

  -- hand-typed rows are never overwritten: same key under another source and under the same source
  insert into public.measurements (user_id, client_id, kind, amount, source, local_date) values (u1, gen_random_uuid(), 'weight', 77700, 'manual', public.vilnius_today()) returning id into manual_id;
  set local role service_role;
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'weight', 'amount', 88800, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'manual', 'external_key', 'man:1')));
  perform test_helpers.ok((r -> 'rejected' -> 0 ->> 'reason') = 'bad_source' and (r ->> 'inserted')::int = 0, 'the source manual is refused');
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'weight', 'amount', 88800, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'man:1')));
  reset role;
  perform test_helpers.ok((select amount = 77700 and source = 'manual' and external_key is null and deleted_at is null from public.measurements where id = manual_id), 'the manual row is unchanged');
  perform test_helpers.ok((select count(*) from public.measurements where user_id = u1 and kind = 'weight' and amount = 88800) = 1, 'the imported weight is its own row next to the manual one');

  -- per-record rejections: the good ones are written, the bad ones listed with their index
  set local role service_role;
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'water', 'amount', 250, 'measured_at', to_char(now() - interval '2 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:ok'),   -- 0 good
    jsonb_build_object('kind', 'water', 'amount', 5001, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:1'),                  -- 1 too much
    jsonb_build_object('kind', 'weight', 'amount', 82, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:2'),                    -- 2 kilograms by mistake
    jsonb_build_object('kind', 'water', 'amount', 250.5, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:3'),               -- 3 not whole
    jsonb_build_object('kind', 'water', 'amount', '250', 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:4'),               -- 4 a text
    jsonb_build_object('kind', 'sleep', 'amount', 250, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:5'),                  -- 5 kind
    jsonb_build_object('kind', 'water', 'amount', 250, 'measured_at', to_char(now() - interval '366 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:6'), -- 6 too old
    jsonb_build_object('kind', 'water', 'amount', 250, 'measured_at', to_char(now() + interval '2 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:7'),  -- 7 future
    jsonb_build_object('kind', 'water', 'amount', 250, 'measured_at', 'not a date', 'source', 'apple_health_shortcut', 'external_key', 'rej:8'),                                                    -- 8 date
    jsonb_build_object('kind', 'water', 'amount', 250, 'source', 'apple_health_shortcut', 'external_key', 'rej:9'),                                                                                -- 9 no moment
    jsonb_build_object('kind', 'water', 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:10'),                                  -- 10 no amount
    jsonb_build_object('kind', 'water', 'amount', 250, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'Bad Source', 'external_key', 'rej:11'),                             -- 11 source
    jsonb_build_object('kind', 'water', 'amount', 250, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut'),                                            -- 12 no key
    jsonb_build_object('kind', 'water', 'amount', 250, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', repeat('k', 201)),          -- 13 key too long
    to_jsonb('just a text'::text),                                                                                                                                                                -- 14 not an object
    jsonb_build_object('kind', 'water', 'amount', 260, 'measured_at', to_char(now() - interval '2 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'rej:ok2'))); -- 15 good
  reset role;
  perform test_helpers.ok((r ->> 'ok')::boolean and (r ->> 'inserted')::int = 2 and (r ->> 'duplicates')::int = 0, 'the two good records were written, saw ' || r::text);
  perform test_helpers.ok(jsonb_array_length(r -> 'rejected') = 14, 'fourteen rejected, saw ' || jsonb_array_length(r -> 'rejected'));
  perform test_helpers.ok((select string_agg((e ->> 'index') || ':' || (e ->> 'reason'), ',' order by (e ->> 'index')::int) from jsonb_array_elements(r -> 'rejected') e)
    = '1:amount_out_of_range,2:amount_out_of_range,3:bad_amount,4:bad_amount,5:bad_kind,6:date_out_of_range,7:date_out_of_range,8:bad_record,9:bad_measured_at,10:bad_amount,11:bad_source,12:bad_external_key,13:bad_external_key,14:bad_record',
    'the reasons, saw ' || (select string_agg((e ->> 'index') || ':' || (e ->> 'reason'), ',' order by (e ->> 'index')::int) from jsonb_array_elements(r -> 'rejected') e));
  perform test_helpers.ok((select count(*) from public.measurements where external_key like 'rej:%') = 2, 'only the two good ones are in the table');

  -- the import is for the key's own person only: nothing for person 2
  perform test_helpers.ok((select count(*) from public.measurements where user_id = u2) = 0, 'nothing was written for another person');

  -- limits: more than 100 records in one call: the whole call is refused
  set local role service_role;
  r := public.health_import('ZyXw_987', c_good, (select jsonb_agg(jsonb_build_object('kind', 'water', 'amount', 100, 'measured_at', to_char(now() - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'big:' || g)) from generate_series(1, 101) g));
  perform test_helpers.ok(r ->> 'reason' = 'too_many_records', '101 records are refused');
  reset role;
  perform test_helpers.ok((select count(*) from public.measurements where external_key like 'big:%') = 0, 'nothing of a refused batch is written');
  set local role service_role;
  r := public.health_import('ZyXw_987', c_good, (select jsonb_agg(jsonb_build_object('kind', 'water', 'amount', 100, 'measured_at', to_char(now() - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'big:' || g)) from generate_series(1, 100) g));
  perform test_helpers.ok((r ->> 'inserted')::int = 100, '100 records are fine');
  reset role;

  -- the day limit: 500 imported rows a day; fill up to 499 and the next 2 are refused as a whole, 1 fits
  select count(*) into n from public.measurements where user_id = u1 and source <> 'manual' and public.vilnius_today(created_at) = public.vilnius_today();
  insert into public.measurements (user_id, client_id, kind, amount, source, external_key, local_date)
    select u1, gen_random_uuid(), 'water', 100, 'apple_health_shortcut', 'fill:' || g, public.vilnius_today() from generate_series(1, 499 - n) g;
  set local role service_role;
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'water', 'amount', 100, 'measured_at', to_char(now() - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'lim:1'),
    jsonb_build_object('kind', 'water', 'amount', 100, 'measured_at', to_char(now() - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'lim:2')));
  perform test_helpers.ok(r ->> 'reason' = 'daily_limit', 'over the day limit: refused as a whole');
  reset role;
  perform test_helpers.ok((select count(*) from public.measurements where external_key like 'lim:%') = 0, 'nothing written over the limit');
  set local role service_role;
  r := public.health_import('ZyXw_987', c_good, jsonb_build_array(
    jsonb_build_object('kind', 'water', 'amount', 100, 'measured_at', to_char(now() - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_shortcut', 'external_key', 'lim:1')));
  perform test_helpers.ok((r ->> 'inserted')::int = 1, 'the 500th fits');
  reset role;

  -- the rows typed by hand do not count toward the day limit
  perform test_helpers.ok((select count(*) from public.measurements where user_id = u1 and source = 'manual') >= 3, 'manual rows exist');

  -- the old revoked key and a revoked key of person 2 stay unauthorized even with the right hash
  set local role service_role;
  perform test_helpers.ok(public.health_import('Pers2_k1', repeat('d', 64), '[]') = r_unknown, 'a revoked key is refused even with the right hash');
  r := public.health_import('Pers2_k2', repeat('e', 64), jsonb_build_array(
    jsonb_build_object('kind', 'weight', 'amount', 70000, 'measured_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'apple_health_app', 'external_key', 'p2:1')));
  reset role;
  perform test_helpers.ok((r ->> 'inserted')::int = 1 and (select user_id = u2 and source = 'apple_health_app' from public.measurements where external_key = 'p2:1'), 'person 2''s key writes for person 2, with another known source');
end $$;

-- ===== RLS on imported rows: each person sees only their own =====
select set_config('request.jwt.claims', '{"sub":"bb800000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.measurements) = 1, 'person 2 sees only their own measurement');
  perform test_helpers.ok((select count(*) from public.measurements where source = 'apple_health_shortcut') = 0, 'and none of person 1''s imported rows');
  -- an imported row can be corrected / deleted (soft) by its owner like any other
  update public.measurements set deleted_at = now() where external_key = 'p2:1';
  perform test_helpers.ok((select deleted_at is not null from public.measurements where external_key = 'p2:1'), 'the owner can soft delete an imported row');
end $$;
reset role;

-- ===== deleting a person removes their keys and their rows =====
do $$
begin
  delete from auth.users where id = 'bb800000-0000-4000-8000-0000000000a2';
  perform test_helpers.ok((select count(*) from public.health_import_keys where user_id = 'bb800000-0000-4000-8000-0000000000a2') = 0, 'keys are removed with the person');
  perform test_helpers.ok((select count(*) from public.measurements where user_id = 'bb800000-0000-4000-8000-0000000000a2') = 0, 'measurements too');
end $$;

rollback;
\echo health_import.sql: OK
