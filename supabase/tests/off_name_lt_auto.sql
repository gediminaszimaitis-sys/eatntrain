-- 1.3c PR 2: off_foods.name_lt_auto / name_lt_auto_at and ai_usage.kind 'translate' (migration 20270110090000_off_name_lt_auto.sql).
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

insert into auth.users (id, email) values ('bb300000-0000-4000-8000-0000000000a1', 'tr1@example.invalid');

-- an existing-style row (written before the columns were used) and the service role writing the new columns
set local role service_role;
do $$
begin
  insert into public.off_foods (id, barcode, name, license, source_url, source_version, import_batch)
    values ('bb300000-0000-4000-8000-0000000000f1', '4770000300010', 'Test chocolate bar', 'ODbL 1.0', 'https://world.openfoodfacts.org/product/4770000300010', 'api 3.6', gen_random_uuid());
  perform test_helpers.ok((select name_lt_auto is null and name_lt_auto_at is null from public.off_foods where barcode = '4770000300010'), 'new columns start empty');
  update public.off_foods set name_lt_auto = 'Bandomasis šokoladukas', name_lt_auto_at = now() where barcode = '4770000300010';
  perform test_helpers.ok((select name_lt_auto = 'Bandomasis šokoladukas' and name = 'Test chocolate bar' from public.off_foods where barcode = '4770000300010'), 'the server role writes the Lithuanian name; the original name stays');
  -- both or neither
  perform test_helpers.expect_error($q$update public.off_foods set name_lt_auto_at = null where barcode = '4770000300010'$q$, array['23514']);
  perform test_helpers.expect_error($q$update public.off_foods set name_lt_auto = null where barcode = '4770000300010'$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, name_lt_auto, license, source_url, source_version, import_batch) values ('4770000300027', 'x', 'Pavadinimas', 'ODbL 1.0', 'u', 'v', gen_random_uuid())$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, name_lt_auto_at, license, source_url, source_version, import_batch) values ('4770000300027', 'x', now(), 'ODbL 1.0', 'u', 'v', gen_random_uuid())$q$, array['23514']);
  -- length: blank and over 200 refused, exactly 200 accepted
  perform test_helpers.expect_error($q$update public.off_foods set name_lt_auto = '   ', name_lt_auto_at = now() where barcode = '4770000300010'$q$, array['23514']);
  perform test_helpers.expect_error($q$update public.off_foods set name_lt_auto = '', name_lt_auto_at = now() where barcode = '4770000300010'$q$, array['23514']);
  perform test_helpers.expect_error(format($q$update public.off_foods set name_lt_auto = '%s', name_lt_auto_at = now() where barcode = '4770000300010'$q$, repeat('ž', 201)), array['23514']);
  update public.off_foods set name_lt_auto = repeat('ž', 200), name_lt_auto_at = now() where barcode = '4770000300010';
  perform test_helpers.ok((select char_length(name_lt_auto) = 200 from public.off_foods where barcode = '4770000300010'), '200 characters are accepted');
  -- both can be emptied together
  update public.off_foods set name_lt_auto = null, name_lt_auto_at = null where barcode = '4770000300010';
  update public.off_foods set name_lt_auto = 'Bandomasis šokoladukas', name_lt_auto_at = now() where barcode = '4770000300010';
end $$;
reset role;

-- a signed-in person reads the new columns but cannot write anything
select set_config('request.jwt.claims', '{"sub":"bb300000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select name_lt_auto = 'Bandomasis šokoladukas' and name_lt_auto_at is not null from public.off_foods where barcode = '4770000300010'), 'a signed-in person can read the new columns');
  perform test_helpers.expect_error($q$update public.off_foods set name_lt_auto = 'hacked', name_lt_auto_at = now()$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.off_foods set name_lt_auto = null, name_lt_auto_at = null$q$, array['42501']);
  perform test_helpers.expect_error($q$insert into public.off_foods (barcode, name, name_lt_auto, name_lt_auto_at, license, source_url, source_version, import_batch) values ('4770000300034', 'x', 'y', now(), 'ODbL 1.0', 'u', 'v', gen_random_uuid())$q$, array['42501']);
  perform test_helpers.expect_error($q$delete from public.off_foods$q$, array['42501']);
end $$;
reset role;

set local role anon;
do $$
begin
  perform test_helpers.expect_error($q$select name_lt_auto from public.off_foods$q$, array['42501']);
  perform test_helpers.expect_error($q$select name_lt_auto_at from public.off_foods$q$, array['42501']);
  perform test_helpers.expect_error($q$update public.off_foods set name_lt_auto = 'x', name_lt_auto_at = now()$q$, array['42501']);
end $$;
reset role;

-- ai_usage.kind: the old kinds, the new one, and unknown ones
do $$
declare k text; n integer := 0;
begin
  foreach k in array array['photo', 'label', 'text', 'text_search', 'translate'] loop
    n := n + 1;
    insert into public.ai_usage (user_id, request_id, local_date, month_start, model, kind)
      values ('bb300000-0000-4000-8000-0000000000a1', ('bb300000-0000-4000-8000-00000000010' || n)::uuid, current_date, date_trunc('month', current_date)::date, 'model-x', k);
  end loop;
  perform test_helpers.ok((select count(*) from public.ai_usage where user_id = 'bb300000-0000-4000-8000-0000000000a1' and kind = 'translate') = 1, 'translate is accepted');
  perform test_helpers.expect_error($q$insert into public.ai_usage (user_id, request_id, local_date, month_start, model, kind) values ('bb300000-0000-4000-8000-0000000000a1', 'bb300000-0000-4000-8000-000000000199', current_date, date_trunc('month', current_date)::date, 'model-x', 'translation')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.ai_usage (user_id, request_id, local_date, month_start, model, kind) values ('bb300000-0000-4000-8000-0000000000a1', 'bb300000-0000-4000-8000-000000000198', current_date, date_trunc('month', current_date)::date, 'model-x', '')$q$, array['23514']);
  -- the default kind and the reserve function are unchanged: a reserved request is still a photo until the server marks it
  perform test_helpers.ok((select pg_get_constraintdef(oid) like '%translate%' from pg_constraint where conname = 'ai_usage_kind_check'), 'the check lists translate');
end $$;

rollback;
