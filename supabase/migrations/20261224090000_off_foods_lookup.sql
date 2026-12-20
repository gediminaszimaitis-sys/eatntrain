-- 1.3 PR B: Open Food Facts (OFF) products in the diary, and the limit on how often the server may ask OFF.
--
-- 1. log_meal accepts "off_food_id": a row of the shared table off_foods. Name and values are copied from that row by the server;
--    values sent together with it are refused; the claim is at most "estimated" ("verified" is lowered, never raised).
--    Sending the same client_id again returns the SAME entry even if the OFF copy was refreshed in between (like own foods:
--    a product's values are a copy from the time of logging).
-- 2. off_foods can be written only by the server role (service_role: select, insert, update; never delete). People keep read-only access.
-- 3. off_calls + off_take_slot: every request that really goes to OFF takes a place first. One shared limit for the whole app
--    (default 10 a minute; OFF allows 15 per IP) that holds when many requests arrive at the same moment, a separate limit per
--    person (default 4 a minute) and "the same person asks for the same code again within a few seconds" is refused.
--    off_calls is a ring of 14 fixed places that are overwritten, so nothing is ever deleted and the table never grows.
--    It is closed to the app (RLS on, no policy, no rights); only the server role may read and overwrite its places.
--
-- 4. off_foods.value_marks: how Open Food Facts qualified a number ("<", "<=", "~", ">=", ">") and which numbers were worked out
--    from kJ or sodium. Nothing OFF says about a number is thrown away; the app shows it next to the number.
--
-- Only additive: one new column, a new table and function, log_meal replaced (same name, same rights, every old branch unchanged),
-- three rights.

-- ---------------------------------------------------------------------------------------------
-- 4. value_marks
-- ---------------------------------------------------------------------------------------------
-- A small JSON object like {"salt": "<", "kcal": "from_kj"}. The database only checks that it is an object and small; WHICH fields and
-- marks are allowed is decided by the server function that writes it (src/domain/off-values.ts) and its tests. (A custom check
-- function on an existing table would make this migration "unclear" for the automatic safety check, so it is not used.)
alter table public.off_foods add column value_marks jsonb not null default '{}' check (jsonb_typeof(value_marks) = 'object' and length(value_marks::text) <= 300);

-- ---------------------------------------------------------------------------------------------
-- 2. who may write off_foods
-- ---------------------------------------------------------------------------------------------
grant select, insert, update on public.off_foods to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. the limit on asking OFF
-- ---------------------------------------------------------------------------------------------
create table public.off_calls (
  slot smallint primary key check (slot between 1 and 14),
  user_id uuid references auth.users (id) on delete set null,
  barcode text check (barcode is null or barcode ~ '^[0-9]{6,14}$'),
  called_at timestamptz not null default '1970-01-01 00:00:00+00'
);
insert into public.off_calls (slot) select n from generate_series(1, 14) as n;
alter table public.off_calls enable row level security;
revoke all on public.off_calls from anon, authenticated;
grant select, update on public.off_calls to service_role;

-- Takes a place for one request to OFF. Returns {"ok": true} or {"ok": false, "reason": "global" | "user" | "repeat", "retry_after": seconds}.
-- May be called only by the server role. All callers wait for one lock, so ten requests at the same moment cannot all see "nine so far".
-- The limit may not be set above 14 (OFF allows 15 a minute), so every call of the last minute is still in the ring of 14 places.
create function public.off_take_slot(
  p_user uuid,
  p_barcode text,
  p_global_per_min integer default 10,
  p_user_per_min integer default 4,
  p_repeat_seconds integer default 5
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_count integer;
  v_free timestamptz;
begin
  if p_user is null or p_barcode is null or p_barcode !~ '^[0-9]{6,14}$' then
    raise exception 'bad_arguments' using errcode = 'PT400';
  end if;
  if p_global_per_min not between 1 and 14 or p_user_per_min not between 1 and 14 or p_repeat_seconds not between 0 and 3600 then
    raise exception 'bad_limits' using errcode = 'PT400';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('eatntrain.off_take_slot', 0));

  select max(called_at) into v_free from public.off_calls
    where user_id = p_user and barcode = p_barcode and called_at > v_now - make_interval(secs => p_repeat_seconds);
  if v_free is not null then
    return jsonb_build_object('ok', false, 'reason', 'repeat',
      'retry_after', greatest(1, ceil(extract(epoch from (v_free + make_interval(secs => p_repeat_seconds) - v_now)))::integer));
  end if;

  select count(*) into v_count from public.off_calls where called_at > v_now - interval '1 minute';
  if v_count >= p_global_per_min then
    -- the place that must run out of the minute before there is room again
    select called_at into v_free from public.off_calls where called_at > v_now - interval '1 minute'
      order by called_at offset (v_count - p_global_per_min) limit 1;
    return jsonb_build_object('ok', false, 'reason', 'global',
      'retry_after', greatest(1, ceil(extract(epoch from (v_free + interval '1 minute' - v_now)))::integer));
  end if;

  select count(*) into v_count from public.off_calls where user_id = p_user and called_at > v_now - interval '1 minute';
  if v_count >= p_user_per_min then
    select called_at into v_free from public.off_calls where user_id = p_user and called_at > v_now - interval '1 minute'
      order by called_at offset (v_count - p_user_per_min) limit 1;
    return jsonb_build_object('ok', false, 'reason', 'user',
      'retry_after', greatest(1, ceil(extract(epoch from (v_free + interval '1 minute' - v_now)))::integer));
  end if;

  -- the oldest place is used again (it is older than a minute, because fewer than 14 places are younger)
  update public.off_calls set user_id = p_user, barcode = p_barcode, called_at = v_now
    where slot = (select slot from public.off_calls order by called_at, slot limit 1);
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.off_take_slot(uuid, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.off_take_slot(uuid, text, integer, integer, integer) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 1. log_meal with off_food_id. Everything else is as before.
-- ---------------------------------------------------------------------------------------------
create or replace function public.log_meal(
  p_batch_id uuid,
  p_local_date date,
  p_meal text,
  p_method text,
  p_items jsonb,
  p_ai_model text default null
)
returns setof public.log_entries
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c_max_items constant integer := 30;
  c_keys constant text[] := array[
    'client_id', 'reference_food_id', 'food_id', 'off_food_id', 'name', 'grams', 'portion_id', 'portion_count', 'confidence', 'note',
    'ai_grams_estimate', 'eaten_fraction', 'kcal_per100', 'protein_g_per100', 'fat_g_per100', 'carbs_g_per100', 'fiber_g_per100',
    'sugar_g_per100', 'sat_fat_g_per100', 'salt_g_per100'];
  c_value_keys constant text[] := array[
    'kcal_per100', 'protein_g_per100', 'fat_g_per100', 'carbs_g_per100', 'fiber_g_per100', 'sugar_g_per100',
    'sat_fat_g_per100', 'salt_g_per100'];
  v_item jsonb;
  v_key text;
  v_cid uuid;
  v_ref uuid;
  v_food_id uuid;
  v_off_id uuid;
  v_off public.off_foods;
  v_food public.foods;
  v_name text;
  v_grams numeric(8, 1);
  v_portion_id uuid;
  v_portion public.portions;
  v_count numeric(6, 2);
  v_label text;
  v_conf text;
  v_note text;
  v_ai_grams numeric(8, 1);
  v_frac numeric(3, 2);
  v_kcal numeric(7, 1);
  v_protein numeric(8, 3);
  v_fat numeric(8, 3);
  v_carbs numeric(8, 3);
  v_fiber numeric(8, 3);
  v_sugar numeric(8, 3);
  v_sat numeric(8, 3);
  v_salt numeric(8, 3);
  v_extra jsonb := '{}';
  v_rf public.reference_foods;
  v_new public.log_entries;
  v_old public.log_entries;
  v_same boolean;
  v_ids uuid[] := '{}';
  v_cids uuid[] := '{}';
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  if p_batch_id is null then
    raise exception 'batch_id_required' using errcode = 'PT400';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'items_must_be_a_list' using errcode = 'PT400';
  end if;
  if jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > c_max_items then
    raise exception 'items_count_out_of_range' using errcode = 'PT400', detail = format('1 to %s items, got %s', c_max_items, jsonb_array_length(p_items));
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'item_must_be_an_object' using errcode = 'PT400';
    end if;
    for v_key in select jsonb_object_keys(v_item) loop
      if not (v_key = any (c_keys)) then
        raise exception 'unknown_field' using errcode = 'PT400', detail = v_key;
      end if;
    end loop;

    if nullif(v_item ->> 'client_id', '') is null then
      raise exception 'client_id_required' using errcode = 'PT400';
    end if;
    v_cid := (v_item ->> 'client_id')::uuid;
    if v_cid = any (v_cids) then
      raise exception 'duplicate_client_id' using errcode = 'PT400', detail = v_cid::text;
    end if;

    v_ref := nullif(v_item ->> 'reference_food_id', '')::uuid;
    v_food_id := nullif(v_item ->> 'food_id', '')::uuid;
    v_off_id := nullif(v_item ->> 'off_food_id', '')::uuid;
    if num_nonnulls(v_ref, v_food_id, v_off_id) > 1 then
      raise exception 'one_product_only' using errcode = 'PT400', detail = 'reference_food_id, food_id and off_food_id together';
    end if;
    v_note := nullif(btrim(v_item ->> 'note'), '');
    v_ai_grams := nullif(v_item ->> 'ai_grams_estimate', '')::numeric;
    -- the share of the AI's visible portion that was eaten (1 = all): a plain number above 0 and up to 1, two decimals at most
    v_frac := null;
    if nullif(v_item ->> 'eaten_fraction', '') is not null then
      if (v_item ->> 'eaten_fraction')::numeric <= 0 or (v_item ->> 'eaten_fraction')::numeric > 1
         or (v_item ->> 'eaten_fraction')::numeric <> round((v_item ->> 'eaten_fraction')::numeric, 2) then
        raise exception 'eaten_fraction_out_of_range' using errcode = 'PT400', detail = 'above 0, at most 1, two decimals';
      end if;
      if v_ai_grams is null or p_method not in ('photo', 'claude') then
        raise exception 'eaten_fraction_needs_ai_estimate' using errcode = 'PT400';
      end if;
      v_frac := (v_item ->> 'eaten_fraction')::numeric;
    end if;
    v_portion_id := nullif(v_item ->> 'portion_id', '')::uuid;
    v_label := null;
    v_count := null;
    v_extra := '{}';

    if v_off_id is not null then
      -- A product from Open Food Facts (shared, read-only table off_foods): name and values are copied from it, never from the caller.
      foreach v_key in array array['name'] || c_value_keys loop
        if v_item ? v_key then
          raise exception 'product_values_not_allowed' using errcode = 'PT400', detail = v_key;
        end if;
      end loop;
      if v_portion_id is not null or v_item ? 'portion_count' then
        raise exception 'portion_not_supported_for_off_food' using errcode = 'PT400';
      end if;
      select * into v_off from public.off_foods where id = v_off_id;
      if not found then
        raise exception 'product_not_found' using errcode = 'PT404', detail = v_off_id::text;
      end if;
      v_conf := v_item ->> 'confidence';
      if v_conf is null or v_conf not in ('verified', 'estimated', 'unclear') then
        raise exception 'confidence_required' using errcode = 'PT400', detail = 'verified, estimated or unclear';
      end if;
      -- Open Food Facts values are somebody else's: never "verified" here, at most "estimated".
      if v_conf = 'verified' then
        v_conf := 'estimated';
      end if;
      if nullif(v_item ->> 'grams', '') is null then
        raise exception 'grams_required' using errcode = 'PT400';
      end if;
      v_grams := (v_item ->> 'grams')::numeric;
      v_name := v_off.name;
      v_kcal := v_off.kcal_per100; v_protein := v_off.protein_g_per100; v_fat := v_off.fat_g_per100;
      v_carbs := v_off.carbs_g_per100; v_fiber := v_off.fiber_g_per100; v_sugar := v_off.sugar_g_per100;
      v_sat := v_off.sat_fat_g_per100; v_salt := v_off.salt_g_per100;
      v_extra := v_off.extra_nutrients;
    elsif v_food_id is not null then
      -- One of the caller's OWN foods: its values are copied from the foods table, never from the caller.
      foreach v_key in array array['name'] || c_value_keys loop
        if v_item ? v_key then
          raise exception 'product_values_not_allowed' using errcode = 'PT400', detail = v_key;
        end if;
      end loop;
      if v_portion_id is not null or v_item ? 'portion_count' then
        raise exception 'portion_not_supported_for_own_food' using errcode = 'PT400';
      end if;
      -- only the caller's own, not deleted foods (another person's food and a deleted one both read as "not found")
      select * into v_food from public.foods where id = v_food_id and user_id = auth.uid() and deleted_at is null;
      if not found then
        raise exception 'product_not_found' using errcode = 'PT404', detail = v_food_id::text;
      end if;
      v_conf := v_item ->> 'confidence';
      if v_conf is null or v_conf not in ('verified', 'estimated', 'unclear') then
        raise exception 'confidence_required' using errcode = 'PT400', detail = 'verified, estimated or unclear';
      end if;
      -- The server caps the claim: a food whose values nobody checked against a label never gives "verified",
      -- and an AI guess that is still unchecked is "unclear".
      if v_food.verification <> 'verified' then
        if v_food.value_origin = 'ai_guess' then
          v_conf := 'unclear';
        elsif v_conf = 'verified' then
          v_conf := 'estimated';
        end if;
      end if;
      if nullif(v_item ->> 'grams', '') is null then
        raise exception 'grams_required' using errcode = 'PT400';
      end if;
      v_grams := (v_item ->> 'grams')::numeric;
      v_name := v_food.name;
      v_kcal := v_food.kcal_per100; v_protein := v_food.protein_g_per100; v_fat := v_food.fat_g_per100;
      v_carbs := v_food.carbs_g_per100; v_fiber := v_food.fiber_g_per100; v_sugar := v_food.sugar_g_per100;
      v_sat := v_food.sat_fat_g_per100; v_salt := v_food.salt_g_per100;
      v_extra := v_food.extra_nutrients;
    elsif v_ref is not null then
      -- A product from the database: its values are copied from the database, never from the caller.
      foreach v_key in array array['name'] || c_value_keys loop
        if v_item ? v_key then
          raise exception 'product_values_not_allowed' using errcode = 'PT400', detail = v_key;
        end if;
      end loop;
      select * into v_rf from public.reference_foods where id = v_ref;
      if not found then
        raise exception 'product_not_found' using errcode = 'PT404', detail = v_ref::text;
      end if;
      v_conf := v_item ->> 'confidence';
      if v_conf is null or v_conf not in ('verified', 'estimated', 'unclear') then
        raise exception 'confidence_required' using errcode = 'PT400', detail = 'verified, estimated or unclear';
      end if;
      if v_portion_id is not null then
        if v_item ? 'grams' then
          raise exception 'grams_and_portion_together' using errcode = 'PT400';
        end if;
        select * into v_portion from public.portions
          where id = v_portion_id and reference_food_id = v_ref and user_id is null and deleted_at is null;
        if not found then
          raise exception 'portion_not_found' using errcode = 'PT404', detail = v_portion_id::text;
        end if;
        v_count := coalesce(nullif(v_item ->> 'portion_count', '')::numeric, 1);
        v_label := v_portion.label;
        v_grams := round(v_portion.grams * v_count, 1);
      else
        if v_item ? 'portion_count' then
          raise exception 'portion_count_needs_portion' using errcode = 'PT400';
        end if;
        if nullif(v_item ->> 'grams', '') is null then
          raise exception 'grams_required' using errcode = 'PT400';
        end if;
        v_grams := (v_item ->> 'grams')::numeric;
      end if;
      v_name := v_rf.name;
      v_kcal := v_rf.kcal_per100; v_protein := v_rf.protein_g_per100; v_fat := v_rf.fat_g_per100;
      v_carbs := v_rf.carbs_g_per100; v_fiber := v_rf.fiber_g_per100; v_sugar := v_rf.sugar_g_per100;
      v_sat := v_rf.sat_fat_g_per100; v_salt := v_rf.salt_g_per100;
      v_extra := v_rf.extra_nutrients;
    else
      -- A food that is not in the database: only a name, grams and (optional) estimated values. Always "unclear".
      if v_portion_id is not null or v_item ? 'portion_count' then
        raise exception 'portion_needs_product' using errcode = 'PT400';
      end if;
      v_name := btrim(coalesce(v_item ->> 'name', ''));
      if v_name = '' then
        raise exception 'name_required' using errcode = 'PT400';
      end if;
      if nullif(v_item ->> 'grams', '') is null then
        raise exception 'grams_required' using errcode = 'PT400';
      end if;
      v_grams := (v_item ->> 'grams')::numeric;
      v_conf := 'unclear';
      v_kcal := nullif(v_item ->> 'kcal_per100', '')::numeric;
      v_protein := nullif(v_item ->> 'protein_g_per100', '')::numeric;
      v_fat := nullif(v_item ->> 'fat_g_per100', '')::numeric;
      v_carbs := nullif(v_item ->> 'carbs_g_per100', '')::numeric;
      v_fiber := nullif(v_item ->> 'fiber_g_per100', '')::numeric;
      v_sugar := nullif(v_item ->> 'sugar_g_per100', '')::numeric;
      v_sat := nullif(v_item ->> 'sat_fat_g_per100', '')::numeric;
      v_salt := nullif(v_item ->> 'salt_g_per100', '')::numeric;
    end if;

    insert into public.log_entries (
      client_id, batch_id, local_date, meal, method, name, reference_food_id, food_id, off_food_id, confidence, note,
      grams, portion_label, portion_count,
      kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100,
      sat_fat_g_per100, salt_g_per100, extra_per100, ai_model, ai_grams_estimate, ai_eaten_fraction)
    values (
      v_cid, p_batch_id, coalesce(p_local_date, public.vilnius_today()), p_meal, p_method, v_name, v_ref, v_food_id, v_off_id, v_conf, v_note,
      v_grams, v_label, v_count,
      v_kcal, v_protein, v_fat, v_carbs, v_fiber, v_sugar, v_sat, v_salt, v_extra, nullif(btrim(p_ai_model), ''), v_ai_grams, v_frac)
    on conflict (user_id, client_id) do nothing
    returning * into v_new;

    if not found then
      -- Already there (an earlier call, or a call that ran at the same moment and finished first).
      select * into v_old from public.log_entries where user_id = auth.uid() and client_id = v_cid;
      v_same := v_old.batch_id is not distinct from p_batch_id
        and v_old.local_date = coalesce(p_local_date, public.vilnius_today())
        and v_old.meal = p_meal
        and v_old.method = p_method
        and v_old.reference_food_id is not distinct from v_ref
        and v_old.food_id is not distinct from v_food_id
        and v_old.off_food_id is not distinct from v_off_id
        and v_old.grams is not distinct from v_grams
        and v_old.portion_label is not distinct from v_label
        and v_old.portion_count is not distinct from v_count
        and (v_food_id is not null or v_off_id is not null or v_old.confidence = v_conf)  -- an own food's claim is capped by its state at the time; a retry after it was checked is the same entry
        and v_old.note is not distinct from v_note
        and v_old.ai_model is not distinct from nullif(btrim(p_ai_model), '')
        and v_old.ai_grams_estimate is not distinct from v_ai_grams
        and v_old.ai_eaten_fraction is not distinct from v_frac
        and (
          v_ref is not null or v_food_id is not null or v_off_id is not null  -- a product's values are a copy from the time of logging; a later correction (or a refreshed Open Food Facts copy) is no difference
          or (v_old.name = v_name
              and v_old.kcal_per100 is not distinct from v_kcal
              and v_old.protein_g_per100 is not distinct from v_protein
              and v_old.fat_g_per100 is not distinct from v_fat
              and v_old.carbs_g_per100 is not distinct from v_carbs
              and v_old.fiber_g_per100 is not distinct from v_fiber
              and v_old.sugar_g_per100 is not distinct from v_sugar
              and v_old.sat_fat_g_per100 is not distinct from v_sat
              and v_old.salt_g_per100 is not distinct from v_salt));
      if not v_same then
        raise exception 'client_id_conflict' using errcode = 'PT409', detail = to_jsonb(v_old)::text;
      end if;
      v_new := v_old;
    end if;
    v_cids := v_cids || v_cid;
    v_ids := v_ids || v_new.id;
  end loop;

  return query
    select e.* from public.log_entries e
    join unnest(v_ids) with ordinality as u (id, n) on u.id = e.id
    order by u.n;
end;
$$;
revoke execute on function public.log_meal(uuid, date, text, text, jsonb, text) from public, anon;
grant execute on function public.log_meal(uuid, date, text, text, jsonb, text) to authenticated;
