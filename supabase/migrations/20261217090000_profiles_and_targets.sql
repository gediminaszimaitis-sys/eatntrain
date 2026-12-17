-- Task 0.3: the first two tables, both private to the signed-in user (row level security).
-- Unknown values are NULL, never 0. Units: cm, g, kcal, ml.

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- One profile per user. TRAIN will use the same table later.
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  height_cm numeric(4, 1) check (height_cm between 50 and 260),
  birth_year smallint check (birth_year between 1900 and 2100),
  sex text check (sex in ('female', 'male')),
  activity text check (activity in ('sedentary', 'light', 'moderate', 'active', 'very_active')),
  language text not null default 'lt' check (language in ('lt', 'en')),
  units text not null default 'metric' check (units in ('metric', 'imperial')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Daily targets with the day they start to apply and why they changed.
create table public.targets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  valid_from date not null,
  kcal integer check (kcal between 500 and 10000),
  protein_g numeric(6, 1) check (protein_g >= 0),
  fat_g numeric(6, 1) check (fat_g >= 0),
  carbs_g numeric(6, 1) check (carbs_g >= 0),
  water_ml integer check (water_ml between 0 and 20000),
  reason text,
  created_at timestamptz not null default now(),
  unique (user_id, valid_from)
);

create index targets_user_valid_from_idx on public.targets (user_id, valid_from desc);

-- Row level security: a user sees and changes only their own rows. No DELETE policy on purpose.
alter table public.profiles enable row level security;
alter table public.targets enable row level security;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy targets_select_own on public.targets
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy targets_insert_own on public.targets
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy targets_update_own on public.targets
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Grants: nothing for anonymous visitors; signed-in users get only what the policies allow,
-- and cannot move a row to another user or rewrite its creation data.
revoke all on public.profiles from anon, authenticated;
revoke all on public.targets from anon, authenticated;

grant select, insert on public.profiles to authenticated;
grant update (height_cm, birth_year, sex, activity, language, units) on public.profiles to authenticated;

grant select, insert on public.targets to authenticated;
grant update (valid_from, kcal, protein_g, fat_g, carbs_g, water_ml, reason) on public.targets to authenticated;
