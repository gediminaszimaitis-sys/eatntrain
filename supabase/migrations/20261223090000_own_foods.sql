-- Task B-1: the person's own foods (typed by hand or read from a label) and how far their values can be trusted.
--
-- 1. foods: where the values came from (value_origin: label, manual, ai_guess; empty = unknown, the old rows),
--    the moment "Patikrinau pagal etiketę" was ticked (label_checked_at, set by the server), and whether the label
--    gave dry or prepared product (form). "verified" now means exactly: values from a label AND the tick.
--    Changing a value (or its origin) of a verified food takes the tick away; it must be given again in a separate step.
-- 2. log_meal accepts "food_id": one of the caller's OWN, not deleted foods. Values are copied from the foods table.
--    The server caps the claim: an unchecked own food is never "verified"; an unchecked AI guess is "unclear".
-- 3. ai_usage.kind may be 'label' (reading a label photo), next to 'photo'; ai_set_kind lets the server mark a call as such.
--
-- Only additive: new columns, one new constraint (NOT VALID: nothing old is rewritten), a trigger, log_meal replaced
-- (same name, same rights) and one constraint on ai_usage widened.

alter table public.foods
  add column value_origin text check (value_origin is null or value_origin in ('label', 'manual', 'ai_guess')),
  add column label_checked_at timestamptz,
  add column form text check (form is null or form in ('dry', 'prepared'));

-- "verified" only for label values with the tick. NOT VALID: old rows (there are no own foods in the app yet) are not re-checked.
alter table public.foods add constraint foods_verified_needs_label_tick
  check (verification <> 'verified' or (value_origin = 'label' and label_checked_at is not null)) not valid;

create function public.foods_guard_verification()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_changed boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_changed :=
      (new.kcal_per100, new.protein_g_per100, new.fat_g_per100, new.carbs_g_per100, new.fiber_g_per100,
       new.sugar_g_per100, new.sat_fat_g_per100, new.salt_g_per100, new.extra_nutrients, new.value_origin, new.form)
      is distinct from
      (old.kcal_per100, old.protein_g_per100, old.fat_g_per100, old.carbs_g_per100, old.fiber_g_per100,
       old.sugar_g_per100, old.sat_fat_g_per100, old.salt_g_per100, old.extra_nutrients, old.value_origin, old.form);
  end if;
  if new.verification = 'verified' then
    if tg_op = 'UPDATE' and old.verification = 'verified' and v_changed then
      -- the values changed: the earlier tick no longer covers them
      new.verification := 'unverified';
      new.label_checked_at := null;
    elsif tg_op = 'UPDATE' and old.verification = 'verified' then
      new.label_checked_at := old.label_checked_at;  -- the tick's time is not the caller's to write
    else
      -- the tick is being given now (a new food, or an unverified one): the server writes the time
      if new.value_origin is distinct from 'label' then
        raise exception 'verified_needs_label_values' using errcode = '23514';
      end if;
      new.label_checked_at := now();
    end if;
  else
    new.label_checked_at := null;
  end if;
  return new;
end;
$$;
create trigger foods_guard_verification before insert or update on public.foods
  for each row execute function public.foods_guard_verification();

grant update (value_origin, form) on public.foods to authenticated;

-- AI use may now also be a label photo.
alter table public.ai_usage drop constraint ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check check (kind in ('photo', 'label'));

-- The server marks a reserved call as a label reading (ai_reserve itself is unchanged and starts every call as 'photo').
-- Only the server (service_role) may call it, like the other ai_* functions.
create function public.ai_set_kind(p_user uuid, p_request_id uuid, p_kind text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_kind not in ('photo', 'label') then
    raise exception 'bad_kind' using errcode = 'PT400';
  end if;
  update public.ai_usage set kind = p_kind where user_id = p_user and request_id = p_request_id and status = 'reserved';
  if not found then
    raise exception 'no_reserved_request' using errcode = 'PT404';
  end if;
end $$;
revoke execute on function public.ai_set_kind(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ai_set_kind(uuid, uuid, text) to service_role;

-- log_meal: items may also carry food_id (one of the caller's own foods). Everything else is as before.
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
    'client_id', 'reference_food_id', 'food_id', 'name', 'grams', 'portion_id', 'portion_count', 'confidence', 'note',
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
    if v_ref is not null and v_food_id is not null then
      raise exception 'one_product_only' using errcode = 'PT400', detail = 'reference_food_id and food_id together';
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

    if v_food_id is not null then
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
      client_id, batch_id, local_date, meal, method, name, reference_food_id, food_id, confidence, note,
      grams, portion_label, portion_count,
      kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100,
      sat_fat_g_per100, salt_g_per100, extra_per100, ai_model, ai_grams_estimate, ai_eaten_fraction)
    values (
      v_cid, p_batch_id, coalesce(p_local_date, public.vilnius_today()), p_meal, p_method, v_name, v_ref, v_food_id, v_conf, v_note,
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
        and v_old.grams is not distinct from v_grams
        and v_old.portion_label is not distinct from v_label
        and v_old.portion_count is not distinct from v_count
        and (v_food_id is not null or v_old.confidence = v_conf)  -- an own food's claim is capped by its state at the time; a retry after it was checked is the same entry
        and v_old.note is not distinct from v_note
        and v_old.ai_model is not distinct from nullif(btrim(p_ai_model), '')
        and v_old.ai_grams_estimate is not distinct from v_ai_grams
        and v_old.ai_eaten_fraction is not distinct from v_frac
        and (
          v_ref is not null or v_food_id is not null  -- a product's values are a copy from the time of logging; a later correction is no difference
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
