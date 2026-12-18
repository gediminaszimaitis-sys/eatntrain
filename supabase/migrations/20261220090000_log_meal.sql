-- Task 1.2, PR 3a: logging a meal (one or many foods, all or none), meal batches, AI bookkeeping columns,
-- shared USDA portions (uniqueness), and the "recent" / "frequent" food lists.
-- No screen needs another migration for these: the screens (PR 3b) only call what is made here.
--
-- Nothing in this file is applied to the real database by itself: the owner runs the manual workflow.

-- ---------------------------------------------------------------------------------------------
-- 1. log_entries: batch, method "photo", AI bookkeeping
-- ---------------------------------------------------------------------------------------------

-- batch_id: everything logged by one meal call shares it, so the whole meal can be undone in one step.
-- ai_model / ai_grams_estimate: which AI model proposed the entry and its first gram estimate. They exist to measure
-- accuracy later; a person's own correction changes grams, never these two (they are not in the update grants).
alter table public.log_entries
  add column batch_id uuid,
  add column ai_model text check (ai_model is null or char_length(btrim(ai_model)) between 1 and 100),
  add column ai_grams_estimate numeric(8, 1) check (ai_grams_estimate is null or (ai_grams_estimate > 0 and ai_grams_estimate <= 20000));

create index log_entries_batch_idx on public.log_entries (user_id, batch_id) where batch_id is not null;

-- "photo" is the neutral name for an entry made from a picture (not the name of any AI provider).
alter table public.log_entries drop constraint log_entries_method_check;
alter table public.log_entries add constraint log_entries_method_check
  check (method in ('manual', 'barcode', 'label', 'claude', 'photo', 'import'));

-- AI bookkeeping only makes sense for entries that came from an AI.
alter table public.log_entries add constraint log_entries_ai_fields_need_ai
  check ((ai_model is null and ai_grams_estimate is null) or method in ('photo', 'claude'));

-- ---------------------------------------------------------------------------------------------
-- 2. Shared (USDA) portions: one label per food, so loading them again never makes a duplicate
-- ---------------------------------------------------------------------------------------------

create unique index portions_shared_unique on public.portions (reference_food_id, label) where user_id is null;

-- ---------------------------------------------------------------------------------------------
-- 3. log_meal: the one way to put foods into the diary (the app, and later the AI, use it)
-- ---------------------------------------------------------------------------------------------
-- Runs with the rights of the signed-in person (security invoker): row level security still decides everything,
-- and a person who is not signed in cannot call it. One call = one transaction: every item is logged or none.
-- Items (a JSON list, 1 to 30):
--   with a product:    { client_id, reference_food_id, confidence, grams | (portion_id [, portion_count]), note? , ai_grams_estimate? }
--                      The values come from the database. Any value sent with a product id is REJECTED, not ignored.
--   without a product: { client_id, name, grams, note?, ai_grams_estimate?, kcal_per100?, protein_g_per100?, ... }
--                      Estimated values per 100 g are optional. The server always marks it "unclear" (Neaišku).
-- Sending the same client_id again with the same content returns the row that already exists (also when it was
-- deleted meanwhile: a deleted row does not come back). The same client_id with different content is an error
-- (SQLSTATE PT409, message client_id_conflict) whose "details" hold the existing row as JSON.
create function public.log_meal(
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
    'client_id', 'reference_food_id', 'name', 'grams', 'portion_id', 'portion_count', 'confidence', 'note',
    'ai_grams_estimate', 'kcal_per100', 'protein_g_per100', 'fat_g_per100', 'carbs_g_per100', 'fiber_g_per100',
    'sugar_g_per100', 'sat_fat_g_per100', 'salt_g_per100'];
  c_value_keys constant text[] := array[
    'kcal_per100', 'protein_g_per100', 'fat_g_per100', 'carbs_g_per100', 'fiber_g_per100', 'sugar_g_per100',
    'sat_fat_g_per100', 'salt_g_per100'];
  v_item jsonb;
  v_key text;
  v_cid uuid;
  v_ref uuid;
  v_name text;
  v_grams numeric(8, 1);
  v_portion_id uuid;
  v_portion public.portions;
  v_count numeric(6, 2);
  v_label text;
  v_conf text;
  v_note text;
  v_ai_grams numeric(8, 1);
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
    v_note := nullif(btrim(v_item ->> 'note'), '');
    v_ai_grams := nullif(v_item ->> 'ai_grams_estimate', '')::numeric;
    v_portion_id := nullif(v_item ->> 'portion_id', '')::uuid;
    v_label := null;
    v_count := null;
    v_extra := '{}';

    if v_ref is not null then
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
      client_id, batch_id, local_date, meal, method, name, reference_food_id, confidence, note,
      grams, portion_label, portion_count,
      kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100,
      sat_fat_g_per100, salt_g_per100, extra_per100, ai_model, ai_grams_estimate)
    values (
      v_cid, p_batch_id, coalesce(p_local_date, public.vilnius_today()), p_meal, p_method, v_name, v_ref, v_conf, v_note,
      v_grams, v_label, v_count,
      v_kcal, v_protein, v_fat, v_carbs, v_fiber, v_sugar, v_sat, v_salt, v_extra, nullif(btrim(p_ai_model), ''), v_ai_grams)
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
        and v_old.grams is not distinct from v_grams
        and v_old.portion_label is not distinct from v_label
        and v_old.portion_count is not distinct from v_count
        and v_old.confidence = v_conf
        and v_old.note is not distinct from v_note
        and v_old.ai_model is not distinct from nullif(btrim(p_ai_model), '')
        and v_old.ai_grams_estimate is not distinct from v_ai_grams
        and (
          v_ref is not null  -- a product's values are a copy from the time of logging; a later correction is no difference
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

-- ---------------------------------------------------------------------------------------------
-- 4. Recent and frequent foods with the last amount
-- ---------------------------------------------------------------------------------------------
-- One row per food (not per entry), from the signed-in person's own diary; deleted entries are not counted.
-- last_* come from the most recently logged entry of that food (last_grams may be NULL if that entry had no grams).
-- kind: own | reference | off | recipe. Entries that point at no food (free text) are not listed.
create function public.recent_foods(p_limit integer default 20)
returns table (
  kind text, product_id uuid, name text,
  last_grams numeric, last_portion_label text, last_portion_count numeric, last_meal text,
  last_local_date date, last_logged_at timestamptz, times_logged integer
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
    select distinct on (k, pid) k, pid, name, grams, portion_label, portion_count, meal, local_date, created_at,
      count(*) over (partition by k, pid)::integer as times
    from e
    where pid is not null
    order by k, pid, created_at desc, id desc
  )
  select k, pid, name, grams, portion_label, portion_count, meal, local_date, created_at, times
  from last_one
  order by created_at desc, pid
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

create function public.frequent_foods(p_days integer default 60, p_limit integer default 20)
returns table (
  kind text, product_id uuid, name text,
  last_grams numeric, last_portion_label text, last_portion_count numeric, last_meal text,
  last_local_date date, last_logged_at timestamptz, times_logged integer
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
    select distinct on (k, pid) k, pid, name, grams, portion_label, portion_count, meal, local_date, created_at,
      count(*) over (partition by k, pid)::integer as times
    from e
    where pid is not null
    order by k, pid, created_at desc, id desc
  )
  select k, pid, name, grams, portion_label, portion_count, meal, local_date, created_at, times
  from last_one
  order by times desc, created_at desc, pid
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

revoke execute on function public.recent_foods(integer), public.frequent_foods(integer, integer) from public, anon;
grant execute on function public.recent_foods(integer), public.frequent_foods(integer, integer) to authenticated;
