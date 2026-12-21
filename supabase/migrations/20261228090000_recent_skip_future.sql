-- R7 follow-up: "Neseniai" and "Dažni" (recent_foods / frequent_foods) skip entries planned for a day that has not come yet.
--
-- Copying a meal into the future makes a plan (copy_entries). A plan is not something eaten: it must not move a product to the top of
-- "Neseniai" or add to how often it was logged. So both functions now count only entries whose day (local_date) is today in Europe/Vilnius
-- or earlier (public.vilnius_today()). A copy (method 'copy') made into today or the past counts like any other entry. When the planned
-- day comes it is today, and its entries count by themselves; nothing is changed in the data.
--
-- The two functions are replaced in place (create or replace): same names, same arguments, same returned columns, same rights (the
-- rights stay with the functions; they are stated again below only to be explicit). No table is changed and no data is touched.

create or replace function public.recent_foods(p_limit integer default 20)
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
      and x.local_date <= public.vilnius_today()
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

create or replace function public.frequent_foods(p_days integer default 60, p_limit integer default 20)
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
      and x.local_date <= public.vilnius_today()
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
