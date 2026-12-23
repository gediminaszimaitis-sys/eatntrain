-- R2 "Aprašymas tekstu", part 1 (database only): room for logging a meal from a text, and for a food whose values came from a web page.
--
-- 1. ai_usage.kind may also be 'text' (a meal described in words) and 'text_search' (the same, and the AI also searched the web).
--    ai_set_kind accepts the four kinds. ai_reserve / ai_finish / ai_fail are NOT changed: every kind still takes one place in the
--    same day and month limits, exactly like a photo.
-- 2. ai_search_count_today(person): how many web searches the person has had today (Europe/Vilnius), counted the same way the
--    limits count places (reserved, done, or failed after the AI was already called). The function uses it for the daily cap of searches.
-- 3. foods: where the values were found (source_url, source_name), and value_origin may also be 'web'. A food with the origin 'web'
--    must have a source address, and it can never be "verified" (verified still means: label values AND the tick).
--    Changing the source address or name takes a tick away like changing a value does.
--
-- Only additive for the data: two new empty columns on foods, the old checks widened, one function replaced with the same body plus
-- the new columns, one new function. No row is changed. Nothing is deleted.

-- ai_usage kinds
alter table public.ai_usage drop constraint ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check check (kind in ('photo', 'label', 'text', 'text_search'));

create or replace function public.ai_set_kind(p_user uuid, p_request_id uuid, p_kind text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_kind not in ('photo', 'label', 'text', 'text_search') then
    raise exception 'bad_kind' using errcode = 'PT400';
  end if;
  update public.ai_usage set kind = p_kind where user_id = p_user and request_id = p_request_id and status = 'reserved';
  if not found then
    raise exception 'no_reserved_request' using errcode = 'PT404';
  end if;
end $$;
revoke execute on function public.ai_set_kind(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ai_set_kind(uuid, uuid, text) to service_role;

-- web searches today
create function public.ai_search_count_today(p_user uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer from public.ai_usage
    where user_id = p_user and kind = 'text_search'
      and local_date = (now() at time zone 'Europe/Vilnius')::date
      and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null))
$$;
revoke execute on function public.ai_search_count_today(uuid) from public, anon, authenticated;
grant execute on function public.ai_search_count_today(uuid) to service_role;

-- foods: the source of web values
alter table public.foods
  add column source_url text check (source_url is null or (source_url like 'https://%' and char_length(source_url) <= 500)),
  add column source_name text check (source_name is null or char_length(btrim(source_name)) between 1 and 100);

alter table public.foods drop constraint foods_value_origin_check;
alter table public.foods add constraint foods_value_origin_check
  check (value_origin is null or value_origin in ('label', 'manual', 'ai_guess', 'web'));

-- web values need their source (new rows only: nothing old has the origin 'web')
alter table public.foods add constraint foods_web_needs_source
  check (value_origin is distinct from 'web' or source_url is not null);

-- the same guard as before (own_foods.sql); the source address and name now count as part of what the tick covers
create or replace function public.foods_guard_verification()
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
       new.sugar_g_per100, new.sat_fat_g_per100, new.salt_g_per100, new.extra_nutrients, new.value_origin, new.form,
       new.source_url, new.source_name)
      is distinct from
      (old.kcal_per100, old.protein_g_per100, old.fat_g_per100, old.carbs_g_per100, old.fiber_g_per100,
       old.sugar_g_per100, old.sat_fat_g_per100, old.salt_g_per100, old.extra_nutrients, old.value_origin, old.form,
       old.source_url, old.source_name);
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

-- the person writes the source like the other value fields (the insert right already covers a new food)
grant update (source_url, source_name) on public.foods to authenticated;
