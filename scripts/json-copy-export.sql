-- The "one file" copy: ALL eleven data tables of the "public" schema in ONE json value (one row, one column "all_tables_json"),
-- plus a small map of the USDA foods (their ids differ between Supabase projects; the map lets a restore find them again).
-- Run it in Supabase -> SQL Editor, then download the result as CSV. It only READS. The file holds your real data: keep it private.
-- (reference_foods themselves are not copied: they come back from git; only id + source + source_id of each, for the map.)
select jsonb_build_object(
  'format', 'eatntrain-json-copy-1',
  'log_entries',  coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.log_entries t), '[]'::jsonb),
  'foods',        coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.foods t), '[]'::jsonb),
  'portions',     coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.portions t), '[]'::jsonb),
  'recipes',      coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.recipes t), '[]'::jsonb),
  'recipe_items', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.recipe_items t), '[]'::jsonb),
  'targets',      coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.targets t), '[]'::jsonb),
  'profiles',     coalesce((select jsonb_agg(to_jsonb(t) order by t.user_id) from public.profiles t), '[]'::jsonb),
  'ai_usage',     coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.ai_usage t), '[]'::jsonb),
  'off_foods',    coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.off_foods t), '[]'::jsonb),
  'off_calls',    coalesce((select jsonb_agg(to_jsonb(t) order by t.slot) from public.off_calls t), '[]'::jsonb),
  'measurements', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.measurements t), '[]'::jsonb),
  'reference_food_map', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'source', t.source, 'source_id', t.source_id) order by t.id) from public.reference_foods t), '[]'::jsonb)
) as all_tables_json;
