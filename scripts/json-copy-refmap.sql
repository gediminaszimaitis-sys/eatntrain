-- The map of USDA foods (id + source + source_id). Needed only to restore a "one file" copy into a NEW Supabase project, and only when
-- the copy itself has no reference_food_map: USDA foods get other ids in every project, and the diary points to them by id.
-- Run in the Supabase SQL Editor of the project the copy came from, download the result as CSV. It only READS and holds no personal data.
select coalesce(jsonb_agg(jsonb_build_object('id', id, 'source', source, 'source_id', source_id) order by id), '[]'::jsonb) as reference_food_map
from public.reference_foods;
