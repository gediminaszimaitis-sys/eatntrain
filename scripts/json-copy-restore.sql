-- Puts the data of a "one file" copy (scripts/json-copy-export.sql) back into the EMPTY tables of a database that already has the
-- migrations applied. Do not run it by hand: scripts/json-copy-restore.sh loads the file into _jcopy.src and runs this.
--  * accepts an EMPTY off_calls (the app's own file has one; a MISSING table key is still refused),
--  * accepts an OLD file that has no "measurements" key at all (that table did not exist yet when it was made: it counts as empty),
--  * accepts measurement rows WITHOUT `source` / `external_key` (made before the Apple Health import existed): they come back as typed by hand ('manual'),
--  * refuses when any of the eleven tables already has data of its own (portions without an owner = the shared USDA ones are ignored),
--  * needs the people (auth.users) to exist with the SAME ids as in the copy (see docs/KOPIJA-RANKA.md for another id),
--  * restores in the order the links need, every row exactly as it was (the trigger that recounts entry totals is switched off for
--    this restore by the same setting the encrypted-backup restore uses),
--  * finds the USDA foods again by (source, source_id) when their ids differ in this project (reference_food_map in the file, or in the
--    second file given to the script: scripts/json-copy-refmap.sql).
--    An entry whose USDA food cannot be found keeps its name and values, only the link is cleared; a recipe ingredient whose USDA
--    food cannot be found stops the whole restore (nothing is written).
-- All or nothing: one transaction.
\set ON_ERROR_STOP on
begin;
select set_config('eatntrain.restore', 'on', true);

create temp table _doc on commit drop as
with raw as (select t::jsonb as j from _jcopy.src limit 1),
     a as (select case jsonb_typeof(j) when 'array' then j -> 0 else j end as j from raw),
     b as (select case when j ? 'all_tables_json' then j -> 'all_tables_json' else j end as j from a),
     c as (select case jsonb_typeof(j) when 'string' then (j #>> '{}')::jsonb else j end as j from b)
select j from c;

-- a file made before the table `measurements` existed has no such key: an empty list (every OTHER missing table key is still refused below)
update _doc set j = j || jsonb_build_object('measurements', '[]'::jsonb) where jsonb_typeof(j) = 'object' and not (j ? 'measurements');

-- a file made before the import existed has measurement rows without `source` (and `external_key`): those rows were typed by hand ('manual').
-- (jsonb_populate_recordset gives NULL, not the column default, for a key that is missing.)
update _doc set j = jsonb_set(j, '{measurements}', (
  select coalesce(jsonb_agg(case when jsonb_typeof(e) = 'object' and (not (e ? 'source') or jsonb_typeof(e -> 'source') = 'null') then e || '{"source":"manual"}'::jsonb else e end order by n), '[]'::jsonb)
  from jsonb_array_elements(j -> 'measurements') with ordinality as t(e, n)))
  where jsonb_typeof(j) = 'object' and jsonb_typeof(j -> 'measurements') = 'array';

-- a table that was empty may come as null: it is an empty list
update _doc set j = (
  select j || coalesce((select jsonb_object_agg(k, '[]'::jsonb) from unnest(array['log_entries','foods','portions','recipes','recipe_items','targets','profiles','ai_usage','off_foods','off_calls','measurements']) k
                        where _doc.j ->  k is not null and jsonb_typeof(_doc.j -> k) = 'null'), '{}'::jsonb));

do $$
declare
  d jsonb := (select j from _doc);
  t text;
  n bigint;
begin
  if d is null or jsonb_typeof(d) <> 'object' then
    raise exception 'The file is not a json copy (expected one json object with a key for every table).';
  end if;
  foreach t in array array['log_entries','foods','portions','recipes','recipe_items','targets','profiles','ai_usage','off_foods','off_calls','measurements'] loop
    if d -> t is null or jsonb_typeof(d -> t) not in ('array', 'null') then raise exception 'The copy has no table "%" (or it is not a list).', t; end if;
    -- the table must be empty (off_calls always has its 14 fixed places; shared USDA portions have no owner)
    if t not in ('off_calls') then
      execute format('select count(*) from public.%I %s', t, case when t = 'portions' then 'where user_id is not null' else '' end) into n;
      if n > 0 then raise exception 'Table % is not empty (% rows): restoring only into an empty database.', t, n; end if;
    end if;
  end loop;
  -- the people must exist
  if exists (
    select 1 from (
      select (e ->> 'user_id')::uuid as uid from jsonb_array_elements(d -> 'log_entries') e
      union select (e ->> 'user_id')::uuid from jsonb_array_elements(d -> 'foods') e
      union select (e ->> 'user_id')::uuid from jsonb_array_elements(d -> 'recipes') e
      union select (e ->> 'user_id')::uuid from jsonb_array_elements(d -> 'targets') e
      union select (e ->> 'user_id')::uuid from jsonb_array_elements(d -> 'profiles') e
      union select (e ->> 'user_id')::uuid from jsonb_array_elements(d -> 'ai_usage') e
      union select (e ->> 'user_id')::uuid from jsonb_array_elements(d -> 'measurements') e
    ) u where uid is not null and not exists (select 1 from auth.users x where x.id = u.uid)) then
    raise exception 'A person of the copy does not exist in auth.users with the same id. Create the person first (docs/KOPIJA-RANKA.md).';
  end if;
end $$;

-- USDA foods: old id -> id here (same id when it exists here, else found by source + source_id)
create temp table _refmap on commit drop as
select (e ->> 'id')::uuid as old_id,
       coalesce((select r.id from public.reference_foods r where r.id = (e ->> 'id')::uuid),
                (select r.id from public.reference_foods r where r.source = e ->> 'source' and r.source_id = e ->> 'source_id')) as new_id
from jsonb_array_elements(coalesce(
       (select j -> 'reference_food_map' from _doc),
       (select case when jsonb_typeof(m) = 'object' then m -> 'reference_food_map' else m end
        from (select case jsonb_typeof(t::jsonb) when 'array' then t::jsonb else (t::jsonb) end as m from _jcopy.map limit 1) q),
       '[]'::jsonb)) e;

-- in order of the links
insert into public.profiles select * from jsonb_populate_recordset(null::public.profiles, (select j -> 'profiles' from _doc));
insert into public.targets select * from jsonb_populate_recordset(null::public.targets, (select j -> 'targets' from _doc));
insert into public.foods select * from jsonb_populate_recordset(null::public.foods, (select j -> 'foods' from _doc));
insert into public.portions select * from jsonb_populate_recordset(null::public.portions, (select j -> 'portions' from _doc)) where user_id is not null;
insert into public.off_foods select * from jsonb_populate_recordset(null::public.off_foods, (select j -> 'off_foods' from _doc));
insert into public.recipes select * from jsonb_populate_recordset(null::public.recipes, (select j -> 'recipes' from _doc));

create temp table _items on commit drop as select * from jsonb_populate_recordset(null::public.recipe_items, (select j -> 'recipe_items' from _doc));
update _items i set reference_food_id = m.new_id from _refmap m where i.reference_food_id = m.old_id;
do $$
begin
  if exists (select 1 from _items i where i.reference_food_id is not null and not exists (select 1 from public.reference_foods r where r.id = i.reference_food_id)) then
    raise exception 'A recipe ingredient uses a USDA food that is not in this project (and not in reference_food_map). Nothing was written.';
  end if;
end $$;
insert into public.recipe_items select * from _items;


create temp table _log on commit drop as select * from jsonb_populate_recordset(null::public.log_entries, (select j -> 'log_entries' from _doc));
update _log l set reference_food_id = m.new_id from _refmap m where l.reference_food_id = m.old_id;
update _log l set reference_food_id = null where l.reference_food_id is not null and not exists (select 1 from public.reference_foods r where r.id = l.reference_food_id);
insert into public.log_entries select * from _log;

insert into public.ai_usage select * from jsonb_populate_recordset(null::public.ai_usage, (select j -> 'ai_usage' from _doc));
insert into public.measurements select * from jsonb_populate_recordset(null::public.measurements, (select j -> 'measurements' from _doc));

-- off_calls: the 14 places always exist; they are overwritten with the copy (an empty list, as in the app's file, changes nothing)
insert into public.off_calls (slot, user_id, barcode, called_at)
  select r.slot, case when exists (select 1 from auth.users u where u.id = r.user_id) then r.user_id end, r.barcode, r.called_at
  from jsonb_populate_recordset(null::public.off_calls, (select j -> 'off_calls' from _doc)) r
  on conflict (slot) do update set user_id = excluded.user_id, barcode = excluded.barcode, called_at = excluded.called_at;

-- the same number of rows as in the copy, table by table
do $$
declare
  d jsonb := (select j from _doc);
  t text;
  want bigint;
  got bigint;
begin
  foreach t in array array['log_entries','foods','portions','recipes','recipe_items','targets','profiles','ai_usage','off_foods','off_calls','measurements'] loop
    want := (select count(*) from jsonb_array_elements(d -> t) e where t <> 'portions' or e ->> 'user_id' is not null);
    -- the file of the app ("Atsisiųsti visus duomenis") has an EMPTY off_calls (the server's rate limit is not the person's data):
    -- the 14 fixed places then stay as they are
    if t = 'off_calls' and want = 0 then
      raise notice 'ok off_calls: none in the copy, the fixed places stay as they are';
      continue;
    end if;
    execute format('select count(*) from public.%I %s', t, case when t = 'portions' then 'where user_id is not null' else '' end) into got;
    if want <> got then raise exception 'MISMATCH %: copy %, restored %', t, want, got; end if;
    raise notice 'ok %: %', t, got;
  end loop;
end $$;
commit;
