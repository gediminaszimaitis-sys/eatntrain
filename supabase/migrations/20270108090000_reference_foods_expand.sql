-- Task 1.9, PR 1: the shared food table (reference_foods) gets ready to grow from 76 to ~600-900 foods. SCHEMA ONLY:
-- new columns with safe defaults and two indexes. No foods are added here (that is a later PR) and nothing in the app
-- reads the new columns yet. Nobody's diary entry changes. No row is deleted and no id changes.
--
-- New columns (all additive; existing rows get the defaults, the 76 USDA foods are filled in by the next file,
-- 20270108090100_reference_data_prep.sql, which is repeatable so that a restore from an older backup gets it again):
--   prep  how the food was prepared. The AI will say it for every request, and the server compares it with the
--         chosen food (and uses it in the text search), instead of the hand-written supabase/functions/photo-log/food-states.ts:
--           raw            raw (meat, fish, eggs, vegetables that are cooked before eating)
--           dry            dry and not yet cooked (rice, pasta, oats, buckwheat, lentils)
--           boiled         boiled, steamed, cooked in water ("virta")
--           stewed         stewed, braised ("troškinta")
--           baked          baked, roasted in the oven ("kepta orkaitėje")
--           grilled        grilled, on a barbecue ("keptas ant grotelių")
--           pan_fried      fried in a pan, a little fat ("kepta keptuvėje")
--           deep_fried     deep-fried, in much fat ("fri", "gruzdinta")
--           breaded_fried  breaded and fried ("paniruota")
--           cured          salted, smoked, pickled, marinated ("sūdyta", "rūkyta", "marinuota")
--           processed      ready-made industrial food (canned, ready meals, sausages, sauces)
--           asis           eaten as it is (fruit, salad vegetables)
--           unknown        does not depend on preparation (oil, milk, cheese, bread, honey) or not known
--         Old food-states.ts: raw+dry = "raw"; boiled, stewed, baked, grilled, pan_fried, deep_fried, breaded_fried =
--         "cooked"; asis = "asis"; unknown+processed (and cured) = "unknown".
--   data_type  where the numbers come from: foundation, sr_legacy, fndds (USDA datasets) or composed (a Lithuanian
--         dish made as a recipe from USDA foods). NULL only for a row that an old data migration has just put back
--         (restore from an old backup); the repeatable file after this one fills it in.
--   common  the food is in the short list the AI sees (the rest is found by text search). All 76 current foods: true.
--   name_reviewed  a person checked the Lithuanian name (false = automatic translation, "nepatikrintas pavadinimas").
--   food_group  free text group (mėsa, žuvis, pieno produktai, ...), at most 60 characters.
--   composition  only for composed dishes: {"items": [{"source_id": "...", "grams": 100}, ...], "assumptions": "..."}.
--
-- Rule for composed dishes: source stays 'usda' (the existing check `source = 'usda'` is NOT changed: it stays one value
-- and the shared table keeps one source rule; Open Food Facts lives in its own table). They have data_type 'composed',
-- source_id 'LT-<latin-slug>' (e.g. 'LT-cepelinai'), a composition, and licence text "sudaryta iš USDA ingredientų (CC0 1.0)".
--
-- Search: a trigram index on search_text (extension pg_trgm, installed in the "extensions" schema like on Supabase),
-- so that `search_text like '%word%'` (what search_reference_foods does) stays fast with thousands of rows.
-- Writing rights, RLS and the existing check constraints are not touched: reference_foods stays read-only for the API.

create extension if not exists pg_trgm with schema extensions;

alter table public.reference_foods
  add column prep text not null default 'unknown'
    constraint reference_foods_prep_valid check (prep in (
      'raw', 'dry', 'boiled', 'stewed', 'baked', 'grilled', 'pan_fried', 'deep_fried', 'breaded_fried',
      'cured', 'processed', 'asis', 'unknown')),
  add column data_type text
    constraint reference_foods_data_type_valid check (data_type is null or data_type in ('foundation', 'sr_legacy', 'fndds', 'composed')),
  add column common boolean not null default false,
  add column name_reviewed boolean not null default false,
  add column food_group text
    constraint reference_foods_food_group_valid check (food_group is null or char_length(btrim(food_group)) between 1 and 60),
  add column composition jsonb
    constraint reference_foods_composition_valid check (composition is null or (jsonb_typeof(composition) = 'object' and char_length(composition::text) <= 4000)),
  add constraint reference_foods_composed_valid check (
    (data_type is null or (data_type = 'composed') = (composition is not null))
    and (data_type is distinct from 'composed' or source_id ~ '^LT-[a-z0-9-]+$'));

create index if not exists reference_foods_search_trgm_idx on public.reference_foods using gin (search_text extensions.gin_trgm_ops);
create index if not exists reference_foods_common_idx on public.reference_foods (name) where common;
create index if not exists reference_foods_prep_idx on public.reference_foods (prep);
