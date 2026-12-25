-- 1.4b PR 1: the database for importing weight and water from Apple Health (through iOS "Shortcuts" now, a HealthKit app later). Only ADDS; nothing is
-- removed or rewritten. The Edge Function (PR 2) and the screens (PR 3) come later.
--
-- 1. public.measurements gets `source` ('manual' = typed by the person in the app, the default and what every existing row is; 'apple_health_shortcut' and
--    'apple_health_app' are the known imported sources, a new source needs no migration: the format is lowercase letters, digits and "_") and `external_key`
--    (the import's own key of a record, the same record sent again has the same key). A unique index on (user_id, source, external_key) is what makes a
--    repeated import make no duplicates. Rows typed by hand have no external_key.
--    People can NOT label a row as imported: a RESTRICTIVE row level security policy lets signed-in people insert only rows with source 'manual' and no
--    external_key, and the column grant of UPDATE does not include the two columns. (The import writes through the function below, which is not bound by the policy.)
-- 2. public.health_import_keys (new): the personal keys of the import. A key looks like  eth_<8 characters key_id>_<random part>. The app makes it
--    (crypto.getRandomValues, at least 32 bytes), shows it once and sends the database only key_id (the public part) and key_hash (SHA-256 of the whole
--    key, 64 lowercase hex characters). The key itself never reaches the server in a form that can be logged. Signed-in people can read their own rows but NOT
--    the key_hash column (column grant), and cannot write the table directly. ONE active key per person (partial unique index).
--    The server role (service_role, which BYPASSES row level security) gets NO table rights on health_import_keys and none on measurements
--    (`revoke all ... from service_role`, explicit, whatever the project's default rights are): it reaches both ONLY through the functions below. No existing
--    function or Edge Function reads or writes measurements with the service key (checked: nothing under supabase/functions or the scripts does).
-- 3. Functions (SECURITY DEFINER, empty search_path, explicit rights):
--    create_health_key(key_id, key_hash, label)  signed-in people: revokes the person's current active key and stores the new one, in one transaction.
--                                                 The same (key_id, key_hash) sent again for the same person changes nothing and returns the same row.
--    revoke_health_key(id)                       signed-in people: revokes their own key (again = nothing happens); another person's id: PT404.
--    health_import(key_id, key_hash, records)    ONLY the server role (service_role): the Edge Function calls it. Finds the key by key_id, compares the hash;
--                                                 an unknown, a wrong and a revoked key all get the SAME answer {ok:false, reason:'unauthorized'}. At most 100
--                                                 records per call and 500 imported rows per person per day (Europe/Vilnius), else the whole call is refused.
--                                                 Each record is checked by itself (a bad one is listed in "rejected", the good ones are written). A record is only
--                                                 ever INSERTED: an existing row (typed by hand, imported earlier, or imported and deleted since) is never changed
--                                                 and never brought back. It writes only into measurements (and last_used_at of the key).
--    The service role has NO rights on the tables themselves: it can run health_import and nothing else here.
-- JSON copy: measurements rows now carry source and external_key; health_import_keys is NOT in the copy on purpose (a new key is made after a restore).

alter table public.measurements
  add column source text not null default 'manual' check (source ~ '^[a-z][a-z0-9_]{1,39}$'),
  add column external_key text check (external_key is null or char_length(external_key) between 1 and 200),
  add constraint measurements_manual_has_no_key check (source <> 'manual' or external_key is null);

create unique index measurements_import_key_idx on public.measurements (user_id, source, external_key) where external_key is not null;
create index measurements_import_day_idx on public.measurements (user_id, created_at) where source <> 'manual';
-- measurements is reached by the server role only through health_import (see the header): no direct rights, whatever the project's defaults
revoke all on public.measurements from service_role;

-- people can add only hand-typed rows (restrictive: it is ANDed with the policy that already limits the insert to the person's own rows)
create policy measurements_insert_manual_only on public.measurements as restrictive for insert to authenticated
  with check ((select auth.uid()) = user_id and source = 'manual' and external_key is null);

create table public.health_import_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key_id text not null unique check (key_id ~ '^[A-Za-z0-9_-]{8}$'),
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  label text check (label is null or char_length(label) between 1 and 60),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

-- one active key per person
create unique index health_import_keys_one_active_idx on public.health_import_keys (user_id) where revoked_at is null;

alter table public.health_import_keys enable row level security;
create policy health_import_keys_select_own on public.health_import_keys for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.health_import_keys from anon, authenticated;
-- The server role must not touch the keys directly either: it only RUNS health_import (below). Said out loud on purpose and not left to the project's
-- "Automatically expose new tables" setting (off today): with that setting on, Supabase gives service_role ALL on every new table, and a key hash
-- must stay unreadable even then. (Nothing in the app or the functions reads this table with the service key.)
revoke all on public.health_import_keys from service_role;
-- every column but key_hash (so "select *" is refused for people: name the columns)
grant select (id, user_id, key_id, label, created_at, last_used_at, revoked_at) on public.health_import_keys to authenticated;

create function public.create_health_key(p_key_id text, p_key_hash text, p_label text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_label text := nullif(btrim(p_label), '');
  v_old public.health_import_keys;
  v_new public.health_import_keys;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  if p_key_id is null or p_key_id !~ '^[A-Za-z0-9_-]{8}$' then
    raise exception 'key_id_invalid' using errcode = 'PT400';
  end if;
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'key_hash_invalid' using errcode = 'PT400';
  end if;
  if v_label is not null and char_length(v_label) > 60 then
    raise exception 'label_invalid' using errcode = 'PT400';
  end if;

  -- the same call again (a retry): the same row, nothing is revoked
  select * into v_old from public.health_import_keys where key_id = p_key_id;
  if found then
    if v_old.user_id = v_user and v_old.key_hash = p_key_hash then
      return jsonb_build_object('id', v_old.id, 'key_id', v_old.key_id, 'label', v_old.label, 'created_at', v_old.created_at, 'revoked_at', v_old.revoked_at);
    end if;
    raise exception 'key_id_taken' using errcode = 'PT409';
  end if;

  update public.health_import_keys set revoked_at = now() where user_id = v_user and revoked_at is null;
  begin
    insert into public.health_import_keys (user_id, key_id, key_hash, label) values (v_user, p_key_id, p_key_hash, v_label) returning * into v_new;
  exception when unique_violation then
    -- two calls at the same moment: the other one won
    raise exception 'key_id_taken' using errcode = 'PT409';
  end;
  return jsonb_build_object('id', v_new.id, 'key_id', v_new.key_id, 'label', v_new.label, 'created_at', v_new.created_at, 'revoked_at', v_new.revoked_at);
end;
$$;
revoke execute on function public.create_health_key(text, text, text) from public, anon;
grant execute on function public.create_health_key(text, text, text) to authenticated;

create function public.revoke_health_key(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_row public.health_import_keys;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  select * into v_row from public.health_import_keys where id = p_id and user_id = v_user;
  if not found then
    -- also the id of another person: nothing to tell
    raise exception 'key_not_found' using errcode = 'PT404';
  end if;
  if v_row.revoked_at is null then
    update public.health_import_keys set revoked_at = now() where id = v_row.id returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'key_id', v_row.key_id, 'revoked_at', v_row.revoked_at);
end;
$$;
revoke execute on function public.revoke_health_key(uuid) from public, anon;
grant execute on function public.revoke_health_key(uuid) to authenticated;

create function public.health_import(p_key_id text, p_key_hash text, p_records jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_dummy constant text := repeat('0', 64);
  c_max_batch constant integer := 100;
  c_max_day constant integer := 500;
  k public.health_import_keys;
  v_found boolean := false;
  v_same boolean;
  v_total integer;
  v_used integer;
  v_inserted integer := 0;
  v_duplicates integer := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_rows integer;
  r jsonb;
  i integer;
  v_kind text;
  v_amount numeric;
  v_at timestamptz;
  v_source text;
  v_ekey text;
  v_reason text;
begin
  -- who is it? Unknown, wrong and revoked keys do the same work and get the same answer.
  if p_key_id is not null and p_key_id ~ '^[A-Za-z0-9_-]{8}$' then
    select * into k from public.health_import_keys where key_id = p_key_id;
    v_found := found;
  end if;
  v_same := (case when v_found then k.key_hash else c_dummy end) = coalesce(p_key_hash, '');
  if not (v_found and v_same and k.revoked_at is null) then
    return jsonb_build_object('ok', false, 'reason', 'unauthorized');
  end if;

  update public.health_import_keys set last_used_at = now()
    where id = k.id and (last_used_at is null or last_used_at < now() - interval '1 minute');

  if p_records is null or jsonb_typeof(p_records) <> 'array' then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  v_total := jsonb_array_length(p_records);
  if v_total > c_max_batch then
    return jsonb_build_object('ok', false, 'reason', 'too_many_records');
  end if;
  select count(*) into v_used from public.measurements
    where user_id = k.user_id and source <> 'manual' and public.vilnius_today(created_at) = public.vilnius_today();
  if v_used + v_total > c_max_day then
    return jsonb_build_object('ok', false, 'reason', 'daily_limit');
  end if;

  for i in 0 .. v_total - 1 loop
    r := p_records -> i;
    v_reason := null;
    begin
      if jsonb_typeof(r) <> 'object' then
        v_reason := 'bad_record';
      else
        v_kind := r ->> 'kind';
        v_source := r ->> 'source';
        v_ekey := r ->> 'external_key';
        if v_kind is null or v_kind not in ('weight', 'water') then
          v_reason := 'bad_kind';
        elsif coalesce(jsonb_typeof(r -> 'amount'), '') <> 'number' or (r ->> 'amount')::numeric <> trunc((r ->> 'amount')::numeric) then
          v_reason := 'bad_amount';
        else
          v_amount := (r ->> 'amount')::numeric;
          if (v_kind = 'weight' and v_amount not between 20000 and 400000) or (v_kind = 'water' and v_amount not between 1 and 5000) then
            v_reason := 'amount_out_of_range';
          end if;
        end if;
        if v_reason is null then
          if coalesce(jsonb_typeof(r -> 'measured_at'), '') <> 'string' then
            v_reason := 'bad_measured_at';
          else
            v_at := date_trunc('second', (r ->> 'measured_at')::timestamptz);
            if v_at < now() - interval '365 days' or v_at > now() + interval '1 day' then
              v_reason := 'date_out_of_range';
            end if;
          end if;
        end if;
        if v_reason is null and (v_source is null or v_source !~ '^[a-z][a-z0-9_]{1,39}$' or v_source = 'manual') then
          v_reason := 'bad_source';
        end if;
        if v_reason is null and (v_ekey is null or char_length(v_ekey) not between 1 and 200) then
          v_reason := 'bad_external_key';
        end if;
      end if;
    exception when others then
      -- a value that cannot even be read (a date that is not a date, ...)
      v_reason := 'bad_record';
    end;

    if v_reason is not null then
      v_rejected := v_rejected || jsonb_build_array(jsonb_build_object('index', i, 'reason', v_reason));
    else
      -- only ever INSERT: a row with this key (typed, imported, or imported and deleted since) is left exactly as it is
      insert into public.measurements (user_id, kind, amount, measured_at, local_date, client_id, source, external_key)
      values (k.user_id, v_kind, v_amount::integer, v_at, public.vilnius_today(v_at), gen_random_uuid(), v_source, v_ekey)
      on conflict (user_id, source, external_key) where external_key is not null do nothing;
      get diagnostics v_rows = row_count;
      if v_rows = 1 then
        v_inserted := v_inserted + 1;
      else
        v_duplicates := v_duplicates + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'inserted', v_inserted, 'duplicates', v_duplicates, 'rejected', v_rejected);
end;
$$;
revoke execute on function public.health_import(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.health_import(text, text, jsonb) to service_role;
