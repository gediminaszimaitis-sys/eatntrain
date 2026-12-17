-- Task 1.1: the food and diary model.
-- Units: grams, kcal, ml, UTC time. Precision: values per 100 g keep 3 decimals (kcal: 1), values of a whole
-- portion keep the exact product (6 decimals); nothing is rounded for storage, only for display
-- (a tiny amount is shown as "<0,01", never as a real 0; see src/i18n/format.ts). Unknown values are NULL, never 0 (the database cannot tell the two
-- apart by itself, so the app and importers turn "empty" into NULL before writing; see src/domain/nutrient-input.ts).
-- Nothing is ever hard-deleted by the app: rows get `deleted_at` (there is no DELETE policy or grant).

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

-- The diary day (Europe/Vilnius) of an instant. Used as the DEFAULT of log_entries.local_date.
create function public.vilnius_today(p_now timestamptz default now())
returns date
language sql
immutable
set search_path = ''
as $$
  select (p_now at time zone 'Europe/Vilnius')::date
$$;

-- The ONE formula for "value of a portion": value per 100 g times grams / 100. With at most 3 decimals per 100 g
-- and 1 decimal in grams the result has at most 6 decimals, so it is exact (the round only fixes the scale).
-- The app mirrors it in src/domain/entry-totals.ts with exact integer arithmetic and a test compares them.
create function public.scale_per_100g(per100 numeric, grams numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when per100 is null or grams is null then null else round(per100 * grams / 100, 6) end
$$;

-- The ONE rule for "what is the stored whole-portion value of an entry after it is written or changed".
--  * Both the value per 100 g and the grams are known: the value is computed (the formula always wins, a given
--    value is ignored). This also covers "grams were unknown and now are known": a typed value is replaced.
--  * Otherwise, if it WAS computed before (both were known) and nothing new was given in this change (the value is
--    the same as before): it becomes NULL, because its basis is no longer known. Never a stale number.
--  * Otherwise the given value is kept: a typed value such as "650 kcal" (with no value per 100 g or no grams)
--    stays, and a value given together with the change is the new typed value.
-- Limit: a new typed value equal to the old computed one cannot be told from "nothing given". The app mirrors
-- this function in src/domain/entry-totals.ts (totalsAfterChange) and the tests compare them on the same cases.
create function public.entry_total(
  old_per100 numeric, old_grams numeric, old_total numeric,
  new_per100 numeric, new_grams numeric, new_total numeric
)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when new_per100 is not null and new_grams is not null then public.scale_per_100g(new_per100, new_grams)
    when old_per100 is not null and old_grams is not null and new_total is not distinct from old_total then null
    else new_total
  end
$$;

-- Values per 100 g that cannot be true are refused (negative, more than 100 g in 100 g, ...).
create function public.per100_valid(
  kcal numeric, protein numeric, fat numeric, carbs numeric,
  fiber numeric, sugar numeric, sat_fat numeric, salt numeric
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (kcal is null or kcal between 0 and 1000)
    and (protein is null or protein between 0 and 100)
    and (fat is null or fat between 0 and 100)
    and (carbs is null or carbs between 0 and 100)
    and (fiber is null or fiber between 0 and 100)
    and (sugar is null or sugar between 0 and 100)
    and (sat_fat is null or sat_fat between 0 and 100)
    and (salt is null or salt between 0 and 100)
    and (sugar is null or carbs is null or sugar <= carbs + 0.5)
    and (sat_fat is null or fat is null or sat_fat <= fat + 0.5)
    and coalesce(protein, 0) + coalesce(fat, 0) + coalesce(carbs, 0) <= 100.5
$$;

-- Values for a whole portion (not per 100 g): same idea, wider ranges.
create function public.totals_valid(
  kcal numeric, protein numeric, fat numeric, carbs numeric,
  fiber numeric, sugar numeric, sat_fat numeric, salt numeric
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (kcal is null or kcal between 0 and 20000)
    and (protein is null or protein between 0 and 2000)
    and (fat is null or fat between 0 and 2000)
    and (carbs is null or carbs between 0 and 2000)
    and (fiber is null or fiber between 0 and 2000)
    and (sugar is null or sugar between 0 and 2000)
    and (sat_fat is null or sat_fat between 0 and 2000)
    and (salt is null or salt between 0 and 500)
$$;

-- Vitamins, minerals and a few other values: only these keys, each with its unit in the name and
-- an upper limit per 100 g. Anything else is refused. src/domain/extra-nutrients.ts holds the same list
-- (a test compares them).
create function public.extra_nutrient_limits()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{
    "vitamin_a_ug": 50000, "vitamin_c_mg": 3000, "vitamin_d_ug": 500, "vitamin_e_mg": 500,
    "vitamin_k_ug": 5000, "vitamin_b1_mg": 50, "vitamin_b2_mg": 50, "vitamin_b3_mg": 200,
    "vitamin_b6_mg": 50, "vitamin_b12_ug": 1000, "folate_ug": 3000, "calcium_mg": 5000,
    "iron_mg": 200, "magnesium_mg": 1000, "potassium_mg": 10000, "sodium_mg": 40000,
    "zinc_mg": 200, "iodine_ug": 3000000, "selenium_ug": 5000, "cholesterol_mg": 5000,
    "caffeine_mg": 5000, "alcohol_g": 100
  }'::jsonb
$$;

create function public.valid_extra_nutrients(j jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(j) = 'object'
    and not exists (
      select 1
      from jsonb_each(j) as e
      where not (public.extra_nutrient_limits() ? e.key)
         or case jsonb_typeof(e.value)
              when 'null' then false
              when 'number' then not ((e.value #>> '{}')::numeric between 0 and (public.extra_nutrient_limits() ->> e.key)::numeric)
              else true
            end
    )
$$;

-- ---------------------------------------------------------------------------------------------
-- Shared, read-only reference foods: USDA and Open Food Facts, each in its own table with its
-- source and licence. The app can read them, never write them (an import process will fill them).
-- ---------------------------------------------------------------------------------------------

create table public.reference_foods (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'usda' check (source = 'usda'),
  source_id text not null check (btrim(source_id) <> ''),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  name_en text check (name_en is null or char_length(name_en) <= 200),
  kcal_per100 numeric(7, 1),
  protein_g_per100 numeric(8, 3),
  fat_g_per100 numeric(8, 3),
  carbs_g_per100 numeric(8, 3),
  fiber_g_per100 numeric(8, 3),
  sugar_g_per100 numeric(8, 3),
  sat_fat_g_per100 numeric(8, 3),
  salt_g_per100 numeric(8, 3),
  extra_nutrients jsonb not null default '{}' check (public.valid_extra_nutrients(extra_nutrients)),
  license text not null check (btrim(license) <> ''),
  source_url text not null check (btrim(source_url) <> ''),
  source_version text not null check (btrim(source_version) <> ''),
  import_batch uuid not null,
  imported_at timestamptz not null default now(),
  unique (source, source_id),
  constraint reference_foods_per100_valid check (public.per100_valid(
    kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100,
    fiber_g_per100, sugar_g_per100, sat_fat_g_per100, salt_g_per100))
);

create table public.off_foods (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'off' check (source = 'off'),
  barcode text not null unique check (barcode ~ '^[0-9]{6,14}$'),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  brand text check (brand is null or char_length(brand) <= 200),
  serving_g numeric(7, 1) check (serving_g is null or (serving_g > 0 and serving_g <= 20000)),
  kcal_per100 numeric(7, 1),
  protein_g_per100 numeric(8, 3),
  fat_g_per100 numeric(8, 3),
  carbs_g_per100 numeric(8, 3),
  fiber_g_per100 numeric(8, 3),
  sugar_g_per100 numeric(8, 3),
  sat_fat_g_per100 numeric(8, 3),
  salt_g_per100 numeric(8, 3),
  extra_nutrients jsonb not null default '{}' check (public.valid_extra_nutrients(extra_nutrients)),
  license text not null check (btrim(license) <> ''),
  source_url text not null check (btrim(source_url) <> ''),
  source_version text not null check (btrim(source_version) <> ''),
  import_batch uuid not null,
  imported_at timestamptz not null default now(),
  constraint off_foods_per100_valid check (public.per100_valid(
    kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100,
    fiber_g_per100, sugar_g_per100, sat_fat_g_per100, salt_g_per100))
);

-- ---------------------------------------------------------------------------------------------
-- The owner's own foods, portions, recipes
-- ---------------------------------------------------------------------------------------------

create table public.foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  brand text check (brand is null or char_length(brand) <= 200),
  barcode text check (barcode is null or barcode ~ '^[0-9]{6,14}$'),
  verification text not null default 'unverified' check (verification in ('unverified', 'verified')),
  kcal_per100 numeric(7, 1),
  protein_g_per100 numeric(8, 3),
  fat_g_per100 numeric(8, 3),
  carbs_g_per100 numeric(8, 3),
  fiber_g_per100 numeric(8, 3),
  sugar_g_per100 numeric(8, 3),
  sat_fat_g_per100 numeric(8, 3),
  salt_g_per100 numeric(8, 3),
  extra_nutrients jsonb not null default '{}' check (public.valid_extra_nutrients(extra_nutrients)),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  constraint foods_per100_valid check (public.per100_valid(
    kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100,
    fiber_g_per100, sugar_g_per100, sat_fat_g_per100, salt_g_per100))
);
create unique index foods_user_barcode_idx on public.foods (user_id, barcode)
  where barcode is not null and deleted_at is null;
create index foods_user_name_idx on public.foods (user_id, lower(name));

create trigger foods_set_updated_at before update on public.foods
  for each row execute function public.set_updated_at();

-- A portion of a food in grams (slice, spoon, glass). Belongs to one of the owner's foods or to a USDA food.
create table public.portions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references auth.users (id) on delete cascade,
  food_id uuid,
  reference_food_id uuid references public.reference_foods (id),
  label text not null check (char_length(btrim(label)) between 1 and 100),
  grams numeric(7, 1) not null check (grams > 0 and grams <= 20000),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint portions_one_food check (num_nonnulls(food_id, reference_food_id) = 1),
  -- own portions carry the owner; shared (USDA) portions have no owner
  constraint portions_owner_matches check ((food_id is not null) = (user_id is not null)),
  -- a portion can only belong to a food of the same user
  foreign key (food_id, user_id) references public.foods (id, user_id)
);
create index portions_food_idx on public.portions (food_id) where food_id is not null;
create index portions_reference_food_idx on public.portions (reference_food_id) where reference_food_id is not null;
create trigger portions_set_updated_at before update on public.portions
  for each row execute function public.set_updated_at();

create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  servings numeric(6, 2) not null check (servings > 0 and servings <= 1000),
  final_weight_g numeric(8, 1) check (final_weight_g is null or (final_weight_g > 0 and final_weight_g <= 100000)),
  note text check (note is null or char_length(note) <= 1000),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create trigger recipes_set_updated_at before update on public.recipes
  for each row execute function public.set_updated_at();

create table public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  food_id uuid,
  reference_food_id uuid references public.reference_foods (id),
  off_food_id uuid references public.off_foods (id),
  grams numeric(8, 1) not null check (grams > 0 and grams <= 100000),
  position smallint not null default 0 check (position >= 0),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recipe_items_one_food check (num_nonnulls(food_id, reference_food_id, off_food_id) = 1),
  -- an item can only use the recipe and the food of the same user
  foreign key (recipe_id, user_id) references public.recipes (id, user_id),
  foreign key (food_id, user_id) references public.foods (id, user_id)
);
create index recipe_items_recipe_idx on public.recipe_items (recipe_id);
create trigger recipe_items_set_updated_at before update on public.recipe_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------------------------
-- The diary
-- ---------------------------------------------------------------------------------------------

-- One row per thing eaten. It keeps its OWN copy of the values (and the food name), so fixing or deleting
-- a food or recipe later never changes history. Grams may be unknown; then only the whole-portion values
-- the person knows (e.g. "about 650 kcal") are stored. When grams and values per 100 g are both known, the
-- whole-portion values are computed by the trigger below (public.entry_total, which uses public.scale_per_100g), so they cannot differ.
create table public.log_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- made by the app for every submit; sending the same one again never makes a duplicate
  client_id uuid not null,
  -- the diary day the person chose (NOT derived from eaten_at); default: today in Europe/Vilnius
  local_date date not null default public.vilnius_today()
    check (local_date between date '2000-01-01' and date '2100-01-01'),
  -- the moment, UTC; NULL when the time is unknown
  eaten_at timestamptz,
  meal text not null check (meal in ('pusryciai', 'pietus', 'vakariene', 'uzkandziai')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  food_id uuid,
  reference_food_id uuid references public.reference_foods (id) on delete set null,
  off_food_id uuid references public.off_foods (id) on delete set null,
  recipe_id uuid,
  confidence text not null check (confidence in ('verified', 'estimated', 'unclear')),
  method text not null check (method in ('manual', 'barcode', 'label', 'claude', 'import')),
  note text check (note is null or char_length(note) <= 1000),
  grams numeric(8, 1) check (grams is null or (grams > 0 and grams <= 20000)),
  portion_label text check (portion_label is null or char_length(btrim(portion_label)) between 1 and 100),
  portion_count numeric(6, 2) check (portion_count is null or (portion_count > 0 and portion_count <= 1000)),
  -- copy of the values per 100 g at the time of logging (known only when they were known)
  kcal_per100 numeric(7, 1),
  protein_g_per100 numeric(8, 3),
  fat_g_per100 numeric(8, 3),
  carbs_g_per100 numeric(8, 3),
  fiber_g_per100 numeric(8, 3),
  sugar_g_per100 numeric(8, 3),
  sat_fat_g_per100 numeric(8, 3),
  salt_g_per100 numeric(8, 3),
  extra_per100 jsonb not null default '{}' check (public.valid_extra_nutrients(extra_per100)),
  -- values of the whole amount eaten
  kcal numeric(14, 6),
  protein_g numeric(14, 6),
  fat_g numeric(14, 6),
  carbs_g numeric(14, 6),
  fiber_g numeric(14, 6),
  sugar_g numeric(14, 6),
  sat_fat_g numeric(14, 6),
  salt_g numeric(14, 6),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id),
  constraint log_entries_one_source check (num_nonnulls(food_id, reference_food_id, off_food_id, recipe_id) <= 1),
  constraint log_entries_per100_valid check (public.per100_valid(
    kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100,
    fiber_g_per100, sugar_g_per100, sat_fat_g_per100, salt_g_per100)),
  constraint log_entries_totals_valid check (public.totals_valid(
    kcal, protein_g, fat_g, carbs_g, fiber_g, sugar_g, sat_fat_g, salt_g)),
  -- a diary row can only point to the food or recipe of the same user; if that is ever purged the row stays
  foreign key (food_id, user_id) references public.foods (id, user_id) on delete set null (food_id),
  foreign key (recipe_id, user_id) references public.recipes (id, user_id) on delete set null (recipe_id)
);
create index log_entries_day_idx on public.log_entries (user_id, local_date) where deleted_at is null;

create function public.log_entries_compute_totals()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A restore of a backup puts old rows back exactly as they were: it must not recompute them
  -- (scripts/restore-backup.sh sets this; the API roles cannot use it).
  if tg_op = 'INSERT'
     and coalesce(current_setting('eatntrain.restore', true), '') = 'on'
     and current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.kcal := public.entry_total(null, null, null, new.kcal_per100, new.grams, new.kcal);
    new.protein_g := public.entry_total(null, null, null, new.protein_g_per100, new.grams, new.protein_g);
    new.fat_g := public.entry_total(null, null, null, new.fat_g_per100, new.grams, new.fat_g);
    new.carbs_g := public.entry_total(null, null, null, new.carbs_g_per100, new.grams, new.carbs_g);
    new.fiber_g := public.entry_total(null, null, null, new.fiber_g_per100, new.grams, new.fiber_g);
    new.sugar_g := public.entry_total(null, null, null, new.sugar_g_per100, new.grams, new.sugar_g);
    new.sat_fat_g := public.entry_total(null, null, null, new.sat_fat_g_per100, new.grams, new.sat_fat_g);
    new.salt_g := public.entry_total(null, null, null, new.salt_g_per100, new.grams, new.salt_g);
  else
    new.kcal := public.entry_total(old.kcal_per100, old.grams, old.kcal, new.kcal_per100, new.grams, new.kcal);
    new.protein_g := public.entry_total(old.protein_g_per100, old.grams, old.protein_g, new.protein_g_per100, new.grams, new.protein_g);
    new.fat_g := public.entry_total(old.fat_g_per100, old.grams, old.fat_g, new.fat_g_per100, new.grams, new.fat_g);
    new.carbs_g := public.entry_total(old.carbs_g_per100, old.grams, old.carbs_g, new.carbs_g_per100, new.grams, new.carbs_g);
    new.fiber_g := public.entry_total(old.fiber_g_per100, old.grams, old.fiber_g, new.fiber_g_per100, new.grams, new.fiber_g);
    new.sugar_g := public.entry_total(old.sugar_g_per100, old.grams, old.sugar_g, new.sugar_g_per100, new.grams, new.sugar_g);
    new.sat_fat_g := public.entry_total(old.sat_fat_g_per100, old.grams, old.sat_fat_g, new.sat_fat_g_per100, new.grams, new.sat_fat_g);
    new.salt_g := public.entry_total(old.salt_g_per100, old.grams, old.salt_g, new.salt_g_per100, new.grams, new.salt_g);
  end if;
  return new;
end;
$$;

create trigger log_entries_compute_totals before insert or update on public.log_entries
  for each row execute function public.log_entries_compute_totals();
create trigger log_entries_set_updated_at before update on public.log_entries
  for each row execute function public.set_updated_at();

-- Sums of one day for the signed-in person (row level security does the filtering). A value that no entry
-- knows is NULL, not 0; *_known says how many entries knew it, `entries` how many there were.
create function public.day_totals(p_date date)
returns table (
  entries integer,
  kcal numeric, kcal_known integer,
  protein_g numeric, protein_g_known integer,
  fat_g numeric, fat_g_known integer,
  carbs_g numeric, carbs_g_known integer,
  fiber_g numeric, fiber_g_known integer,
  sugar_g numeric, sugar_g_known integer,
  sat_fat_g numeric, sat_fat_g_known integer,
  salt_g numeric, salt_g_known integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer,
    sum(e.kcal), count(e.kcal)::integer,
    sum(e.protein_g), count(e.protein_g)::integer,
    sum(e.fat_g), count(e.fat_g)::integer,
    sum(e.carbs_g), count(e.carbs_g)::integer,
    sum(e.fiber_g), count(e.fiber_g)::integer,
    sum(e.sugar_g), count(e.sugar_g)::integer,
    sum(e.sat_fat_g), count(e.sat_fat_g)::integer,
    sum(e.salt_g), count(e.salt_g)::integer
  from public.log_entries e
  where e.local_date = p_date and e.deleted_at is null
$$;
revoke execute on function public.day_totals(date) from public, anon;
grant execute on function public.day_totals(date) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------------------------

alter table public.reference_foods enable row level security;
alter table public.off_foods enable row level security;
alter table public.foods enable row level security;
alter table public.portions enable row level security;
alter table public.recipes enable row level security;
alter table public.recipe_items enable row level security;
alter table public.log_entries enable row level security;

-- Shared reference data: any signed-in person may read, nobody can write through the API.
create policy reference_foods_read on public.reference_foods
  for select to authenticated using (true);
create policy off_foods_read on public.off_foods
  for select to authenticated using (true);

-- Own data: select / insert / update only on own rows. No DELETE policy on purpose.
create policy foods_select_own on public.foods for select to authenticated
  using ((select auth.uid()) = user_id);
create policy foods_insert_own on public.foods for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy foods_update_own on public.foods for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy recipes_select_own on public.recipes for select to authenticated
  using ((select auth.uid()) = user_id);
create policy recipes_insert_own on public.recipes for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy recipes_update_own on public.recipes for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy recipe_items_select_own on public.recipe_items for select to authenticated
  using ((select auth.uid()) = user_id);
create policy recipe_items_insert_own on public.recipe_items for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy recipe_items_update_own on public.recipe_items for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy log_entries_select_own on public.log_entries for select to authenticated
  using ((select auth.uid()) = user_id);
create policy log_entries_insert_own on public.log_entries for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy log_entries_update_own on public.log_entries for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Portions: own portions (of own foods) or shared USDA portions are readable; only own ones can be written.
create policy portions_select on public.portions for select to authenticated
  using ((select auth.uid()) = user_id or (user_id is null and reference_food_id is not null));
create policy portions_insert_own on public.portions for insert to authenticated
  with check ((select auth.uid()) = user_id and food_id is not null);
create policy portions_update_own on public.portions for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and food_id is not null);

-- ---------------------------------------------------------------------------------------------
-- Grants: nothing for visitors who are not signed in; signed-in people get only what the policies allow
-- and cannot move a row to another person or rewrite its creation data.
-- ---------------------------------------------------------------------------------------------

revoke all on public.reference_foods, public.off_foods, public.foods, public.portions,
  public.recipes, public.recipe_items, public.log_entries from anon, authenticated;

grant select on public.reference_foods, public.off_foods to authenticated;

grant select, insert on public.foods to authenticated;
grant update (name, brand, barcode, verification, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100,
  fiber_g_per100, sugar_g_per100, sat_fat_g_per100, salt_g_per100, extra_nutrients, deleted_at)
  on public.foods to authenticated;

grant select, insert on public.portions to authenticated;
grant update (label, grams, deleted_at) on public.portions to authenticated;

grant select, insert on public.recipes to authenticated;
grant update (name, servings, final_weight_g, note, deleted_at) on public.recipes to authenticated;

grant select, insert on public.recipe_items to authenticated;
grant update (grams, position, deleted_at) on public.recipe_items to authenticated;

grant select, insert on public.log_entries to authenticated;
grant update (local_date, eaten_at, meal, name, food_id, reference_food_id, off_food_id, recipe_id,
  confidence, method, note, grams, portion_label, portion_count,
  kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100,
  sat_fat_g_per100, salt_g_per100, extra_per100,
  kcal, protein_g, fat_g, carbs_g, fiber_g, sugar_g, sat_fat_g, salt_g, deleted_at)
  on public.log_entries to authenticated;
