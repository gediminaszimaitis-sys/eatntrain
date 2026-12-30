-- Task 1.9, PR 3: a composed dish is NEVER "Patikrinta" (owner decision).
-- A composed dish is a reference food with data_type = 'composed' (a Lithuanian dish made as a recipe from USDA ingredients,
-- added by 20270109090104_reference_data_stage1_composed.sql). Its numbers are an estimate by definition, so the server caps the claim:
--   * public.log_meal: logging a reference food whose data_type is 'composed' with confidence 'verified' is stored as 'estimated'.
--     'estimated' stays 'estimated', 'unclear' stays 'unclear'. Every other food (USDA, own, Open Food Facts, recipe) is decided as before.
--   * public.recipe_per100: an ingredient that is a composed dish counts as 'estimated' instead of 'verified', so a recipe that
--     contains one is at most 'estimated'.
-- Both functions are the CURRENT ones (log_meal from 20261231090000_dish_group.sql, recipe_per100 from 20261230090000_text_log.sql),
-- copied exactly. Only one new block in log_meal and one changed line in recipe_per100. Signatures, language, security invoker,
-- search_path, revoke and grant are the same as before (create or replace keeps the same signatures; nothing is dropped).
-- No table, column, row or right is changed. Run it AFTER the stage 1 data files (it does not need them, but it does nothing without composed foods).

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
    'client_id', 'reference_food_id', 'food_id', 'off_food_id', 'recipe_id', 'name', 'grams', 'ml', 'portion_id', 'portion_count', 'confidence', 'note',
    'ai_grams_estimate', 'eaten_fraction', 'kcal_per100', 'protein_g_per100', 'fat_g_per100', 'carbs_g_per100', 'fiber_g_per100',
    'sugar_g_per100', 'sat_fat_g_per100', 'salt_g_per100', 'dish_id', 'dish_name'];
  c_value_keys constant text[] := array[
    'kcal_per100', 'protein_g_per100', 'fat_g_per100', 'carbs_g_per100', 'fiber_g_per100', 'sugar_g_per100',
    'sat_fat_g_per100', 'salt_g_per100'];
  v_item jsonb;
  v_key text;
  v_cid uuid;
  v_ref uuid;
  v_food_id uuid;
  v_off_id uuid;
  v_recipe_id uuid;
  v_rp record;
  v_gone boolean;
  v_amount numeric;
  v_auto_note text;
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
  v_dish_id uuid;
  v_dish_name text;
  v_dish_ids uuid[] := '{}';
  v_dish_names text[] := '{}';
  v_pos integer;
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
    v_recipe_id := nullif(v_item ->> 'recipe_id', '')::uuid;
    v_auto_note := null;
    if num_nonnulls(v_ref, v_food_id, v_off_id, v_recipe_id) > 1 then
      raise exception 'one_product_only' using errcode = 'PT400', detail = 'reference_food_id, food_id, off_food_id and recipe_id together';
    end if;
    v_note := nullif(btrim(v_item ->> 'note'), '');
    -- A dish (e.g. "Cezario salotos su vištiena"): its components are separate entries that share dish_id and dish_name. Both or none.
    v_dish_id := nullif(v_item ->> 'dish_id', '')::uuid;
    v_dish_name := nullif(btrim(regexp_replace(coalesce(v_item ->> 'dish_name', ''), '[[:cntrl:]]+', ' ', 'g')), '');
    v_dish_name := nullif(regexp_replace(coalesce(v_dish_name, ''), '\s+', ' ', 'g'), '');
    if (v_dish_id is null) <> (v_dish_name is null) then
      raise exception 'dish_incomplete' using errcode = 'PT400', detail = 'dish_id and dish_name come together';
    end if;
    if v_dish_name is not null then
      if char_length(v_dish_name) > 200 then
        raise exception 'dish_name_invalid' using errcode = 'PT400', detail = '1 to 200 characters';
      end if;
      -- the components of one call that share a dish id share its name
      v_pos := array_position(v_dish_ids, v_dish_id);
      if v_pos is not null and v_dish_names[v_pos] is distinct from v_dish_name then
        raise exception 'dish_name_mismatch' using errcode = 'PT400', detail = v_dish_id::text;
      end if;
      if v_pos is null then
        v_dish_ids := v_dish_ids || v_dish_id;
        v_dish_names := v_dish_names || v_dish_name;
      end if;
      -- a NEW component may join a dish only on the same day and meal and under the same name
      if not exists (select 1 from public.log_entries x where x.user_id = auth.uid() and x.client_id = v_cid)
         and exists (select 1 from public.log_entries x where x.user_id = auth.uid() and x.dish_id = v_dish_id
                     and (x.dish_name <> v_dish_name or x.local_date <> coalesce(p_local_date, public.vilnius_today()) or x.meal <> p_meal)) then
        raise exception 'dish_conflict' using errcode = 'PT409', detail = v_dish_id::text;
      end if;
    end if;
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

    if v_recipe_id is not null then
      -- One of the caller's OWN recipes. Name, values and the claim ("confidence") come from the server (public.recipe_per100), never from the caller.
      foreach v_key in array array['name', 'confidence', 'ai_grams_estimate', 'eaten_fraction'] || c_value_keys loop
        if v_item ? v_key then
          raise exception 'product_values_not_allowed' using errcode = 'PT400', detail = v_key;
        end if;
      end loop;
      if v_portion_id is not null then
        raise exception 'portion_not_supported_for_recipe' using errcode = 'PT400', detail = 'use portion_count (servings of the recipe)';
      end if;
      -- a recipe is always in grams (never in ml, nothing is converted)
      if v_basis = 'ml' then
        raise exception 'unit_mismatch' using errcode = 'PT400', detail = 'a recipe is in grams, the amount came in ml';
      end if;
      if v_item ? 'grams' and v_item ? 'portion_count' then
        raise exception 'grams_and_portion_together' using errcode = 'PT400';
      end if;
      -- the amount asked for, checked as the column keeps it (portion_count 2 decimals, grams 1 decimal): a clear error instead of a check constraint
      if nullif(v_item ->> 'portion_count', '') is not null then
        v_amount := round((v_item ->> 'portion_count')::numeric, 2);
        if v_amount <= 0 or v_amount > 1000 then
          raise exception 'portion_count_out_of_range' using errcode = 'PT400', detail = 'more than 0 and at most 1000 servings';
        end if;
      elsif v_item ? 'portion_count' or nullif(v_item ->> 'grams', '') is null then
        raise exception 'grams_required' using errcode = 'PT400', detail = 'grams or portion_count';
      else
        v_amount := round((v_item ->> 'grams')::numeric, 1);
        if v_amount <= 0 then
          raise exception 'grams_out_of_range' using errcode = 'PT400', detail = 'grams must be more than 0';
        end if;
        if v_amount > 20000 then
          raise exception 'amount_too_large' using errcode = 'PT400', detail = 'at most 20000 g';
        end if;
      end if;
      v_gone := false;
      begin
        select * into v_rp from public.recipe_per100(v_recipe_id);  -- PT404 recipe_not_found: another person's and a deleted recipe read the same
      exception when sqlstate 'PT404' then
        if not v_exists then raise; end if;
        v_gone := true;
      end;
      if not v_gone and not v_exists then
        if v_rp.items = 0 then
          raise exception 'recipe_empty' using errcode = 'PT400', detail = 'the recipe has no ingredients';
        end if;
        if v_rp.values_impossible then
          raise exception 'recipe_values_impossible' using errcode = 'PT400', detail = 'the final weight is too small for the ingredients';
        end if;
      elsif not v_gone and (v_rp.items = 0 or v_rp.values_impossible) then
        v_gone := true;
      end if;
      if v_gone then
        -- A retry (the client_id is already in the diary) of a recipe that has been deleted, emptied or made impossible since: give back
        -- the entry that is there, if it is this very request. It is the same answer the first call got.
        select * into v_old from public.log_entries where user_id = auth.uid() and client_id = v_cid;
        if v_old.recipe_id is not distinct from v_recipe_id
           and v_old.dish_id is not distinct from v_dish_id
           and v_old.dish_name is not distinct from v_dish_name
           and v_old.batch_id is not distinct from p_batch_id
           and v_old.local_date = coalesce(p_local_date, public.vilnius_today())
           and v_old.meal = p_meal
           and v_old.method = p_method
           and v_old.basis = 'g'
           and v_old.ml is null
           and ((nullif(v_item ->> 'portion_count', '') is not null and v_old.portion_count is not distinct from v_amount)
                or (nullif(v_item ->> 'portion_count', '') is null and v_old.portion_count is null and v_old.grams is not distinct from v_amount))
           and (v_old.note is not distinct from v_note
                or (v_old.note is not null and v_note is not null and starts_with(v_old.note, v_note || ' '))
                or (v_note is null and (v_old.note like 'Receptas be galutinio svorio%' or v_old.note like 'Bent vieno ingrediento%')))
           and v_old.ai_model is not distinct from nullif(btrim(p_ai_model), '')
           and v_old.ai_grams_estimate is not distinct from v_ai_grams
           and v_old.ai_eaten_fraction is not distinct from v_frac then
          v_cids := v_cids || v_cid;
          v_ids := v_ids || v_old.id;
          continue;
        end if;
        raise exception 'client_id_conflict' using errcode = 'PT409', detail = to_jsonb(v_old)::text;
      end if;
      if nullif(v_item ->> 'portion_count', '') is not null then
        v_count := v_amount;
        v_label := 'porcija';
        v_grams := round(v_rp.portion_g * v_count, 1);
        if v_grams > 20000 then
          raise exception 'amount_too_large' using errcode = 'PT400', detail = 'at most 20000 g';
        end if;
        if v_grams <= 0 then
          raise exception 'portion_count_out_of_range' using errcode = 'PT400', detail = 'the amount is too small';
        end if;
      else
        v_grams := v_amount;
      end if;
      v_name := v_rp.name;
      v_conf := v_rp.confidence;
      v_kcal := v_rp.kcal_per100; v_protein := v_rp.protein_g_per100; v_fat := v_rp.fat_g_per100;
      v_carbs := v_rp.carbs_g_per100; v_fiber := v_rp.fiber_g_per100; v_sugar := v_rp.sugar_g_per100;
      v_sat := v_rp.sat_fat_g_per100; v_salt := v_rp.salt_g_per100;
      -- Without a final weight the weight of the dish is only the sum of the raw ingredients: the values per 100 g (and a portion's
      -- weight) are an assumption. Say it in the note of the entry.
      if v_rp.weight_is_assumed then
        v_auto_note := format('Receptas be galutinio svorio: svoris (%s g) yra prielaida pagal žalius ingredientus.', trim_scale(round(v_rp.weight_g, 1))::text);
      end if;
      if v_rp.ml_items > 0 then
        v_auto_note := concat_ws(' ', v_auto_note, 'Bent vieno ingrediento produktas dabar yra ml: jo vertės nežinomos.');
      end if;
    elsif v_off_id is not null then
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
        if v_food.value_origin in ('ai_guess', 'web') then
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
      -- A composed dish (a Lithuanian recipe made from USDA ingredients) is an estimate by definition: never "verified".
      if v_rf.data_type = 'composed' and v_conf = 'verified' then
        v_conf := 'estimated';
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
        client_id, batch_id, local_date, meal, method, name, reference_food_id, food_id, off_food_id, recipe_id, confidence, note,
        grams, basis, ml, portion_label, portion_count,
        kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100,
        sat_fat_g_per100, salt_g_per100, extra_per100, ai_model, ai_grams_estimate, ai_eaten_fraction, dish_id, dish_name)
      values (
        v_cid, p_batch_id, coalesce(p_local_date, public.vilnius_today()), p_meal, p_method, v_name, v_ref, v_food_id, v_off_id, v_recipe_id, v_conf,
        nullif(left(concat_ws(' ', v_note, v_auto_note), 1000), ''),
        v_grams, v_basis, v_ml, v_label, v_count,
        v_kcal, v_protein, v_fat, v_carbs, v_fiber, v_sugar, v_sat, v_salt, v_extra, nullif(btrim(p_ai_model), ''), v_ai_grams, v_frac, v_dish_id, v_dish_name)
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
        and v_old.recipe_id is not distinct from v_recipe_id
        and v_old.dish_id is not distinct from v_dish_id
        and v_old.dish_name is not distinct from v_dish_name
        -- by servings the weight comes from the recipe as it was then: a retry after the recipe was edited is the same entry
        and ((v_recipe_id is not null and v_count is not null) or v_old.grams is not distinct from v_grams)
        and v_old.basis = v_basis
        and v_old.ml is not distinct from v_ml
        and v_old.portion_label is not distinct from v_label
        and v_old.portion_count is not distinct from v_count
        and (v_food_id is not null or v_off_id is not null or v_recipe_id is not null or v_old.confidence = v_conf)  -- an own food's claim is capped by its state at the time; a retry after it was checked is the same entry
        -- a recipe adds its own sentence after the caller's note
        and (v_old.note is not distinct from v_note
             or (v_recipe_id is not null and v_old.note is not null and v_note is not null and starts_with(v_old.note, v_note || ' '))
             or (v_recipe_id is not null and v_note is null and (v_old.note like 'Receptas be galutinio svorio%' or v_old.note like 'Bent vieno ingrediento%')))
        and v_old.ai_model is not distinct from nullif(btrim(p_ai_model), '')
        and v_old.ai_grams_estimate is not distinct from v_ai_grams
        and v_old.ai_eaten_fraction is not distinct from v_frac
        and (
          v_ref is not null or v_food_id is not null or v_off_id is not null or v_recipe_id is not null  -- a product's values are a copy from the time of logging; a later correction (or a refreshed Open Food Facts copy) is no difference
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

create or replace function public.recipe_per100(p_recipe_id uuid)
returns table (
  recipe_id uuid, name text, servings numeric, final_weight_g numeric, weighed boolean,
  items integer, ml_items integer,
  weight_g numeric, weight_is_assumed boolean, portion_g numeric,
  confidence text, values_impossible boolean,
  kcal_per100 numeric, protein_g_per100 numeric, fat_g_per100 numeric, carbs_g_per100 numeric,
  fiber_g_per100 numeric, sugar_g_per100 numeric, sat_fat_g_per100 numeric, salt_g_per100 numeric
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  r public.recipes;
  a record;
  v_weight numeric;
  v_conf text;
  t_kcal numeric; t_protein numeric; t_fat numeric; t_carbs numeric; t_fiber numeric; t_sugar numeric; t_sat numeric; t_salt numeric;
  p_kcal numeric; p_protein numeric; p_fat numeric; p_carbs numeric; p_fiber numeric; p_sugar numeric; p_sat numeric; p_salt numeric;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  -- only the caller's own, not deleted recipe (another person's and a deleted one both read as "not found")
  select * into r from public.recipes x where x.id = p_recipe_id and x.user_id = auth.uid() and x.deleted_at is null;
  if not found then
    raise exception 'recipe_not_found' using errcode = 'PT404', detail = coalesce(p_recipe_id::text, 'null');
  end if;

  select
    count(*)::integer as n,
    (count(*) filter (where s.in_ml))::integer as n_ml,
    coalesce(sum(s.grams), 0) as grams,
    coalesce(bool_or(s.conf = 'unclear'), false) as any_unclear,
    coalesce(bool_and(s.conf = 'verified'), false) as all_verified,
    case when count(*) > 0 and count(s.kcal) = count(*) then sum(s.kcal) end as kcal,
    case when count(*) > 0 and count(s.protein) = count(*) then sum(s.protein) end as protein,
    case when count(*) > 0 and count(s.fat) = count(*) then sum(s.fat) end as fat,
    case when count(*) > 0 and count(s.carbs) = count(*) then sum(s.carbs) end as carbs,
    case when count(*) > 0 and count(s.fiber) = count(*) then sum(s.fiber) end as fiber,
    case when count(*) > 0 and count(s.sugar) = count(*) then sum(s.sugar) end as sugar,
    case when count(*) > 0 and count(s.sat) = count(*) then sum(s.sat) end as sat,
    case when count(*) > 0 and count(s.salt) = count(*) then sum(s.salt) end as salt
  into a
  from (
    select
      i.grams,
      (coalesce(f.basis, o.basis, 'g') = 'ml') as in_ml,
      case when coalesce(f.basis, o.basis, 'g') = 'ml' then 'unclear'
           when i.reference_food_id is not null then case when rf.data_type = 'composed' then 'estimated' else 'verified' end
           when i.off_food_id is not null then 'estimated'
           when f.verification = 'verified' then 'verified'
           when f.value_origin in ('ai_guess', 'web') then 'unclear'
           else 'estimated' end as conf,
      -- the values of the whole ingredient; an ingredient in ml has none (its values are per 100 ml: never used as per 100 g)
      public.scale_per_100g(case when coalesce(f.basis, o.basis, 'g') = 'ml' then null else coalesce(f.kcal_per100, rf.kcal_per100, o.kcal_per100) end, i.grams) as kcal,
      public.scale_per_100g(case when coalesce(f.basis, o.basis, 'g') = 'ml' then null else coalesce(f.protein_g_per100, rf.protein_g_per100, o.protein_g_per100) end, i.grams) as protein,
      public.scale_per_100g(case when coalesce(f.basis, o.basis, 'g') = 'ml' then null else coalesce(f.fat_g_per100, rf.fat_g_per100, o.fat_g_per100) end, i.grams) as fat,
      public.scale_per_100g(case when coalesce(f.basis, o.basis, 'g') = 'ml' then null else coalesce(f.carbs_g_per100, rf.carbs_g_per100, o.carbs_g_per100) end, i.grams) as carbs,
      public.scale_per_100g(case when coalesce(f.basis, o.basis, 'g') = 'ml' then null else coalesce(f.fiber_g_per100, rf.fiber_g_per100, o.fiber_g_per100) end, i.grams) as fiber,
      public.scale_per_100g(case when coalesce(f.basis, o.basis, 'g') = 'ml' then null else coalesce(f.sugar_g_per100, rf.sugar_g_per100, o.sugar_g_per100) end, i.grams) as sugar,
      public.scale_per_100g(case when coalesce(f.basis, o.basis, 'g') = 'ml' then null else coalesce(f.sat_fat_g_per100, rf.sat_fat_g_per100, o.sat_fat_g_per100) end, i.grams) as sat,
      public.scale_per_100g(case when coalesce(f.basis, o.basis, 'g') = 'ml' then null else coalesce(f.salt_g_per100, rf.salt_g_per100, o.salt_g_per100) end, i.grams) as salt
    from public.recipe_items i
    left join public.foods f on f.id = i.food_id and f.user_id = i.user_id
    left join public.reference_foods rf on rf.id = i.reference_food_id
    left join public.off_foods o on o.id = i.off_food_id
    where i.recipe_id = r.id and i.user_id = auth.uid() and i.deleted_at is null
  ) s;

  v_weight := case when r.final_weight_g is not null then r.final_weight_g else a.grams end;
  v_conf := case
    when a.n = 0 or a.any_unclear then 'unclear'
    when a.all_verified and r.final_weight_g is not null and r.weighed then 'verified'
    else 'estimated' end;

  -- per 100 g of the finished dish: the stored precision of a diary entry (kcal 1 decimal, the rest 3)
  if a.n > 0 and v_weight > 0 then
    p_kcal := round(a.kcal * 100 / v_weight, 1);
    p_protein := round(a.protein * 100 / v_weight, 3);
    p_fat := round(a.fat * 100 / v_weight, 3);
    p_carbs := round(a.carbs * 100 / v_weight, 3);
    p_fiber := round(a.fiber * 100 / v_weight, 3);
    p_sugar := round(a.sugar * 100 / v_weight, 3);
    p_sat := round(a.sat * 100 / v_weight, 3);
    p_salt := round(a.salt * 100 / v_weight, 3);
  end if;

  return query select
    r.id, r.name, r.servings, r.final_weight_g, r.weighed,
    a.n, a.n_ml,
    v_weight, (r.final_weight_g is null), round(v_weight / r.servings, 1),
    v_conf,
    not public.per100_valid(p_kcal, p_protein, p_fat, p_carbs, p_fiber, p_sugar, p_sat, p_salt),
    p_kcal, p_protein, p_fat, p_carbs, p_fiber, p_sugar, p_sat, p_salt;
end;
$$;

revoke execute on function public.recipe_per100(uuid) from public, anon;
grant execute on function public.recipe_per100(uuid) to authenticated;
