-- 1.3b PR 2: millilitres in the diary. log_meal takes "ml" and checks the unit; the food lists tell the unit.
-- (PR 1, 20261225090000_ml_columns.sql, added the columns and the rules between them; this migration needs it.)
--
-- 1. log_meal: an item has "grams" OR "ml", never both (grams_and_ml_together). A product in ml (own food, Open Food Facts) takes only
--    "ml"; a product in grams only "grams"; a USDA food only "grams"; anything else is the error "unit_mismatch" and nothing is written.
--    Nothing is converted (there is no density: 1 ml is NOT 1 g). A free-text item may use either. The entry keeps unit (basis) and amount.
--    A RETRY (the same client_id is already in the diary) is answered with that same entry BEFORE the unit of the product is looked at:
--    if the product changed unit in the meantime the retry still gives back the old entry, not "unit_mismatch".
--    Everything else is as before (every old branch is unchanged).
-- 2. recent_foods / frequent_foods: three NEW columns at the END (last_ml, last_basis, product_basis); the first ten stay as they were,
--    so an older app reads the same. A function cannot get new result columns in place, so each is dropped and created again, with the
--    SAME rights as before (signed-in people only; not visitors, not PUBLIC).
--
-- No table is changed and no data is touched.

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
    'client_id', 'reference_food_id', 'food_id', 'off_food_id', 'name', 'grams', 'ml', 'portion_id', 'portion_count', 'confidence', 'note',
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
  v_ml numeric(8, 1);
  v_basis text;
  v_exists boolean;
  v_inserted boolean;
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
    -- the unit the caller used: millilitres only with the key "ml" (never together with "grams"); nothing is ever converted
    if v_item ? 'ml' and v_item ? 'grams' then
      raise exception 'grams_and_ml_together' using errcode = 'PT400';
    end if;
    v_basis := case when v_item ? 'ml' then 'ml' else 'g' end;
    v_grams := null;
    v_ml := null;
    -- Is this client_id already in the diary (a retry)? Then it is answered from the diary entry below and the unit of the product
    -- is NOT checked again: the product's unit may have changed since, and the retry must give back the same entry.
    select exists (select 1 from public.log_entries x where x.user_id = auth.uid() and x.client_id = v_cid) into v_exists;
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
      if not v_exists and v_off.basis <> v_basis then
        raise exception 'unit_mismatch' using errcode = 'PT400', detail = format('the product is per 100 %s, the amount came in %s', v_off.basis, v_basis);
      end if;
      if v_basis = 'ml' then
        if nullif(v_item ->> 'ml', '') is null then
          raise exception 'ml_required' using errcode = 'PT400';
        end if;
        v_ml := (v_item ->> 'ml')::numeric;
      else
        if nullif(v_item ->> 'grams', '') is null then
          raise exception 'grams_required' using errcode = 'PT400';
        end if;
        v_grams := (v_item ->> 'grams')::numeric;
      end if;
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
      if not v_exists and v_food.basis <> v_basis then
        raise exception 'unit_mismatch' using errcode = 'PT400', detail = format('the product is per 100 %s, the amount came in %s', v_food.basis, v_basis);
      end if;
      if v_basis = 'ml' then
        if nullif(v_item ->> 'ml', '') is null then
          raise exception 'ml_required' using errcode = 'PT400';
        end if;
        v_ml := (v_item ->> 'ml')::numeric;
      else
        if nullif(v_item ->> 'grams', '') is null then
          raise exception 'grams_required' using errcode = 'PT400';
        end if;
        v_grams := (v_item ->> 'grams')::numeric;
      end if;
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
      -- USDA foods are per 100 g: an amount in ml is refused (never turned into grams)
      if v_basis = 'ml' then
        raise exception 'unit_mismatch' using errcode = 'PT400', detail = 'a USDA food is per 100 g, the amount came in ml';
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
      if v_basis = 'ml' then
        if nullif(v_item ->> 'ml', '') is null then
          raise exception 'ml_required' using errcode = 'PT400';
        end if;
        v_ml := (v_item ->> 'ml')::numeric;
      else
        if nullif(v_item ->> 'grams', '') is null then
          raise exception 'grams_required' using errcode = 'PT400';
        end if;
        v_grams := (v_item ->> 'grams')::numeric;
      end if;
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

    v_inserted := false;
    if not v_exists then
      insert into public.log_entries (
        client_id, batch_id, local_date, meal, method, name, reference_food_id, food_id, off_food_id, confidence, note,
        grams, basis, ml, portion_label, portion_count,
        kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100,
        sat_fat_g_per100, salt_g_per100, extra_per100, ai_model, ai_grams_estimate, ai_eaten_fraction)
      values (
        v_cid, p_batch_id, coalesce(p_local_date, public.vilnius_today()), p_meal, p_method, v_name, v_ref, v_food_id, v_off_id, v_conf, v_note,
        v_grams, v_basis, v_ml, v_label, v_count,
        v_kcal, v_protein, v_fat, v_carbs, v_fiber, v_sugar, v_sat, v_salt, v_extra, nullif(btrim(p_ai_model), ''), v_ai_grams, v_frac)
      on conflict (user_id, client_id) do nothing
      returning * into v_new;
      v_inserted := found;
    end if;

    if not v_inserted then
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
        and v_old.basis = v_basis
        and v_old.ml is not distinct from v_ml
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

drop function public.recent_foods(integer);
drop function public.frequent_foods(integer, integer);

create function public.recent_foods(p_limit integer default 20)
returns table (
  kind text, product_id uuid, name text,
  last_grams numeric, last_portion_label text, last_portion_count numeric, last_meal text,
  last_local_date date, last_logged_at timestamptz, times_logged integer,
  last_ml numeric, last_basis text, product_basis text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with e as (
    select x.*,
      case when x.food_id is not null then 'own' when x.reference_food_id is not null then 'reference'
           when x.off_food_id is not null then 'off' when x.recipe_id is not null then 'recipe' end as k,
      coalesce(x.food_id, x.reference_food_id, x.off_food_id, x.recipe_id) as pid
    from public.log_entries x
    where x.deleted_at is null
  ), last_one as (
    select distinct on (k, pid) k, pid, name, grams, portion_label, portion_count, meal, local_date, created_at, ml, basis,
      count(*) over (partition by k, pid)::integer as times
    from e
    where pid is not null
    order by k, pid, created_at desc, id desc
  )
  select l.k, l.pid, l.name, l.grams, l.portion_label, l.portion_count, l.meal, l.local_date, l.created_at, l.times,
    l.ml, l.basis,
    -- the unit the product has NOW (an old entry may be in another unit if the product was replaced): the app opens the amount form instead of repeating the old amount
    case l.k when 'own' then (select f.basis from public.foods f where f.id = l.pid)
             when 'off' then (select o.basis from public.off_foods o where o.id = l.pid)
             else 'g' end
  from last_one l
  order by l.created_at desc, l.pid
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

create function public.frequent_foods(p_days integer default 60, p_limit integer default 20)
returns table (
  kind text, product_id uuid, name text,
  last_grams numeric, last_portion_label text, last_portion_count numeric, last_meal text,
  last_local_date date, last_logged_at timestamptz, times_logged integer,
  last_ml numeric, last_basis text, product_basis text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with e as (
    select x.*,
      case when x.food_id is not null then 'own' when x.reference_food_id is not null then 'reference'
           when x.off_food_id is not null then 'off' when x.recipe_id is not null then 'recipe' end as k,
      coalesce(x.food_id, x.reference_food_id, x.off_food_id, x.recipe_id) as pid
    from public.log_entries x
    where x.deleted_at is null
      and x.local_date >= public.vilnius_today() - least(greatest(coalesce(p_days, 60), 1), 365)
  ), last_one as (
    select distinct on (k, pid) k, pid, name, grams, portion_label, portion_count, meal, local_date, created_at, ml, basis,
      count(*) over (partition by k, pid)::integer as times
    from e
    where pid is not null
    order by k, pid, created_at desc, id desc
  )
  select l.k, l.pid, l.name, l.grams, l.portion_label, l.portion_count, l.meal, l.local_date, l.created_at, l.times,
    l.ml, l.basis,
    -- the unit the product has NOW (an old entry may be in another unit if the product was replaced): the app opens the amount form instead of repeating the old amount
    case l.k when 'own' then (select f.basis from public.foods f where f.id = l.pid)
             when 'off' then (select o.basis from public.off_foods o where o.id = l.pid)
             else 'g' end
  from last_one l
  order by l.times desc, l.created_at desc, l.pid
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;


revoke execute on function public.recent_foods(integer), public.frequent_foods(integer, integer) from public, anon;
grant execute on function public.recent_foods(integer), public.frequent_foods(integer, integer) to authenticated;
