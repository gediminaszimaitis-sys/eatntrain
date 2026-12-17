-- Task 1.2a, part 1: what the shared USDA table needs to be searchable and traceable.
--  * public.fold_text: lower case and no Lithuanian diacritics, so "kiausinis" finds "Kiaušinis" (same rule as
--    src/domain/search.ts `foldText`; a test keeps them equal).
--  * reference_foods gets: aliases (extra search words), a generated search_text, a short note for the person
--    (e.g. "closest fat content"), `doubtful` (the name or the match is not certain), the USDA "carbohydrate by
--    difference" as published (it includes fibre; the stored carbs are the EU label style, without fibre) and
--    the name of the energy field that was used.
--  * public.search_reference_foods(q): every word of q must appear (any order), names that start with the
--    query first. It runs with the rights of the caller: only signed-in people can use it.
-- Nothing here changes who can write: reference_foods stays read-only for the API.

create function public.fold_text(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(translate(t, 'ĄČĘĖĮŠŲŪŽąčęėįšųūž', 'ACEEISUUZaceeisuuz'))
$$;

alter table public.reference_foods
  add column aliases text not null default '' check (char_length(aliases) <= 500),
  add column note text check (note is null or char_length(note) <= 500),
  add column doubtful boolean not null default false,
  add column carbs_by_difference_g_per100 numeric(8, 3) check (carbs_by_difference_g_per100 is null or carbs_by_difference_g_per100 between -1 and 100),
  add column energy_field text check (energy_field is null or char_length(energy_field) <= 100),
  add column search_text text generated always as (public.fold_text(name || ' ' || aliases)) stored;

create index reference_foods_search_idx on public.reference_foods (search_text);

create function public.search_reference_foods(q text, max_rows integer default 20)
returns setof public.reference_foods
language sql
stable
security invoker
set search_path = ''
as $$
  with words as (
    select w from unnest(string_to_array(public.fold_text(btrim(coalesce(q, ''))), ' ')) as w where w <> ''
  )
  select f.*
  from public.reference_foods f
  where exists (select 1 from words)
    and not exists (
      select 1 from words
      where f.search_text not like '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    )
  order by
    (public.fold_text(f.name) like replace(replace(replace(public.fold_text(btrim(q)), '\', '\\'), '%', '\%'), '_', '\_') || '%') desc,
    char_length(f.name),
    f.name
  limit least(greatest(coalesce(max_rows, 20), 1), 50)
$$;

revoke execute on function public.search_reference_foods(text, integer) from public, anon;
grant execute on function public.search_reference_foods(text, integer) to authenticated;
