-- 1.3b PR 1: millilitres next to grams (the columns, the rules between them, the checks). Nothing is logged in ml yet:
-- log_meal and the food lists follow in the next migration, the app and the Edge Functions after that.
--
-- The idea: every food has ONE basis, 'g' (its values are per 100 g) or 'ml' (per 100 ml). A diary entry has the same basis and
-- keeps its amount in the column of that unit: `grams` for 'g', the new column `ml` for 'ml'. Millilitres are never kept in
-- `grams`, and nothing converts one into the other (there is no density anywhere: 1 ml is NOT taken for 1 g).
--
--  * log_entries: basis (default 'g'), ml. A row with basis 'g' has no ml, a row with basis 'ml' has no grams (a check).
--    The trigger that counts the whole-portion values takes the amount from the column of the entry's unit. The unit of an
--    existing entry can never change. A new entry must have the same unit as the food it points to (own food, Open Food Facts
--    food); an entry that points to a USDA food is always in grams.
--  * foods (the owner's own products): basis (default 'g', never changes after the row exists), package_ml and serving_ml
--    (the size of a pack and of a serving, only for ml products).
--  * off_foods (Open Food Facts copy): the same three columns. Only the server role may change basis (in the same write as
--    all the values of the product).
--  * portions and recipe items are in grams: a product in ml cannot have a portion or be a recipe item.
--  * reference_foods (USDA) get nothing: they are all per 100 g.
--
-- Only additive. Every new column has a default ('g' or empty), so no existing row is rewritten or changed (no UPDATE of anyone's
-- data); the new checks hold for every row that exists now (all are 'g', ml empty). One trigger function is replaced with the
-- same behaviour for grams plus the ml branch; four small guard triggers are new. Rights: update on log_entries.ml and on
-- foods.package_ml / serving_ml for signed-in people; NOT on basis anywhere.

-- ---------------------------------------------------------------------------------------------
-- 1. The columns
-- ---------------------------------------------------------------------------------------------
alter table public.log_entries
  add column basis text not null default 'g' check (basis in ('g', 'ml')),
  add column ml numeric(8, 1) check (ml is null or (ml > 0 and ml <= 20000));
alter table public.log_entries add constraint log_entries_unit_matches
  check ((basis = 'g' and ml is null) or (basis = 'ml' and grams is null));

alter table public.foods
  add column basis text not null default 'g' check (basis in ('g', 'ml')),
  add column package_ml numeric(7, 1) check (package_ml is null or (package_ml > 0 and package_ml <= 20000)),
  add column serving_ml numeric(7, 1) check (serving_ml is null or (serving_ml > 0 and serving_ml <= 20000));
alter table public.foods add constraint foods_ml_fields_need_ml
  check (basis = 'ml' or (package_ml is null and serving_ml is null));

alter table public.off_foods
  add column basis text not null default 'g' check (basis in ('g', 'ml')),
  add column package_ml numeric(7, 1) check (package_ml is null or (package_ml > 0 and package_ml <= 20000)),
  add column serving_ml numeric(7, 1) check (serving_ml is null or (serving_ml > 0 and serving_ml <= 20000));
alter table public.off_foods add constraint off_foods_unit_fields
  check ((basis = 'g' and package_ml is null and serving_ml is null) or (basis = 'ml' and serving_g is null));

-- ---------------------------------------------------------------------------------------------
-- 2. The diary trigger: the amount comes from the column of the entry's unit
-- ---------------------------------------------------------------------------------------------
-- Same as before for grams. A restore of a backup still puts rows back exactly as they were (an old backup has no basis / ml:
-- the defaults 'g' / empty apply). Updates: the unit never changes; when the food changes, the unit must still match it.
create or replace function public.log_entries_compute_totals()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_amount numeric;
  v_old_amount numeric;
  v_source_basis text;
begin
  if tg_op = 'INSERT'
     and coalesce(current_setting('eatntrain.restore', true), '') = 'on'
     and current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'UPDATE' and new.basis is distinct from old.basis then
    raise exception 'unit_cannot_change' using errcode = 'PT400';
  end if;

  -- the unit of the entry must be the unit of the food it points to (checked when the entry is made or points to another food)
  if tg_op = 'INSERT'
     or new.food_id is distinct from old.food_id
     or new.off_food_id is distinct from old.off_food_id
     or new.reference_food_id is distinct from old.reference_food_id then
    if new.reference_food_id is not null then
      v_source_basis := 'g';
    elsif new.food_id is not null then
      select f.basis into v_source_basis from public.foods f where f.id = new.food_id and f.user_id = new.user_id;
    elsif new.off_food_id is not null then
      select o.basis into v_source_basis from public.off_foods o where o.id = new.off_food_id;
    end if;
    if v_source_basis is not null and v_source_basis <> new.basis then
      raise exception 'unit_mismatch' using errcode = 'PT400',
        detail = format('the food is per 100 %s, the entry is in %s', v_source_basis, new.basis);
    end if;
  end if;

  v_amount := case when new.basis = 'ml' then new.ml else new.grams end;
  if tg_op = 'INSERT' then
    new.kcal := public.entry_total(null, null, null, new.kcal_per100, v_amount, new.kcal);
    new.protein_g := public.entry_total(null, null, null, new.protein_g_per100, v_amount, new.protein_g);
    new.fat_g := public.entry_total(null, null, null, new.fat_g_per100, v_amount, new.fat_g);
    new.carbs_g := public.entry_total(null, null, null, new.carbs_g_per100, v_amount, new.carbs_g);
    new.fiber_g := public.entry_total(null, null, null, new.fiber_g_per100, v_amount, new.fiber_g);
    new.sugar_g := public.entry_total(null, null, null, new.sugar_g_per100, v_amount, new.sugar_g);
    new.sat_fat_g := public.entry_total(null, null, null, new.sat_fat_g_per100, v_amount, new.sat_fat_g);
    new.salt_g := public.entry_total(null, null, null, new.salt_g_per100, v_amount, new.salt_g);
  else
    v_old_amount := case when old.basis = 'ml' then old.ml else old.grams end;
    new.kcal := public.entry_total(old.kcal_per100, v_old_amount, old.kcal, new.kcal_per100, v_amount, new.kcal);
    new.protein_g := public.entry_total(old.protein_g_per100, v_old_amount, old.protein_g, new.protein_g_per100, v_amount, new.protein_g);
    new.fat_g := public.entry_total(old.fat_g_per100, v_old_amount, old.fat_g, new.fat_g_per100, v_amount, new.fat_g);
    new.carbs_g := public.entry_total(old.carbs_g_per100, v_old_amount, old.carbs_g, new.carbs_g_per100, v_amount, new.carbs_g);
    new.fiber_g := public.entry_total(old.fiber_g_per100, v_old_amount, old.fiber_g, new.fiber_g_per100, v_amount, new.fiber_g);
    new.sugar_g := public.entry_total(old.sugar_g_per100, v_old_amount, old.sugar_g, new.sugar_g_per100, v_amount, new.sugar_g);
    new.sat_fat_g := public.entry_total(old.sat_fat_g_per100, v_old_amount, old.sat_fat_g, new.sat_fat_g_per100, v_amount, new.sat_fat_g);
    new.salt_g := public.entry_total(old.salt_g_per100, v_old_amount, old.salt_g, new.salt_g_per100, v_amount, new.salt_g);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Guards
-- ---------------------------------------------------------------------------------------------
-- The unit of a product is decided once. (The column right below is not granted for update either: this is the second lock.)
create function public.foods_basis_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.basis is distinct from old.basis then
    raise exception 'unit_cannot_change' using errcode = 'PT400';
  end if;
  return new;
end;
$$;
create trigger foods_basis_guard before update on public.foods
  for each row execute function public.foods_basis_guard();

-- Open Food Facts copy: only the server may change the unit, and it does so in the same write as all the values.
create function public.off_foods_basis_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.basis is distinct from old.basis and current_user in ('anon', 'authenticated') then
    raise exception 'unit_cannot_change' using errcode = 'PT400';
  end if;
  return new;
end;
$$;
create trigger off_foods_basis_guard before update on public.off_foods
  for each row execute function public.off_foods_basis_guard();

-- Portions and recipe items are in grams: a product in ml has none.
create function public.portions_grams_only()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_basis text;
begin
  if new.food_id is not null then
    select f.basis into v_basis from public.foods f where f.id = new.food_id and f.user_id = new.user_id;
  end if;
  if v_basis = 'ml' then
    raise exception 'unit_mismatch' using errcode = 'PT400', detail = 'a product in ml has no portions in grams';
  end if;
  return new;
end;
$$;
create trigger portions_grams_only before insert or update on public.portions
  for each row execute function public.portions_grams_only();

create function public.recipe_items_grams_only()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_basis text;
begin
  if new.food_id is not null then
    select f.basis into v_basis from public.foods f where f.id = new.food_id and f.user_id = new.user_id;
  elsif new.off_food_id is not null then
    select o.basis into v_basis from public.off_foods o where o.id = new.off_food_id;
  end if;
  if v_basis = 'ml' then
    raise exception 'unit_mismatch' using errcode = 'PT400', detail = 'a product in ml cannot be a recipe item (recipes are in grams)';
  end if;
  return new;
end;
$$;
create trigger recipe_items_grams_only before insert or update on public.recipe_items
  for each row execute function public.recipe_items_grams_only();

-- ---------------------------------------------------------------------------------------------
-- 4. Rights: the amount in ml may be corrected, the unit never
-- ---------------------------------------------------------------------------------------------
grant update (ml) on public.log_entries to authenticated;
grant update (package_ml, serving_ml) on public.foods to authenticated;
