-- 1.3c PR 2 (schema only): room for an automatically made Lithuanian name of an Open Food Facts product, and a new kind of AI use.
--
-- 1. off_foods.name_lt_auto: the Lithuanian name made automatically by the AI when Open Food Facts has no product_name_lt.
--    off_foods.name_lt_auto_at: when it was made. Both are empty or both are filled (a name without a time, or the reverse, is refused).
--    The original name (off_foods.name) is never changed. Our own made-up name stays in our own column and is not mixed with the OFF data.
--    The screens show it with "išversta automatiškai" and the original name. Only the server function writes it (with the service key).
--    Every existing row keeps both columns empty: no UPDATE, no data change.
-- 2. ai_usage.kind may also be 'translate' (one name translation). The old check is replaced by the same list plus 'translate'.
--    Existing rows are unaffected (they all have an old kind).
--
-- Rights are NOT changed: off_foods is read-only for signed-in people (table-wide select, no write rights, no write policy) and
-- writable only by the service role (select, insert, update, as before). The new columns are covered by the existing table-wide grants.
-- Nothing new is given to anon. No new tables, functions or policies. ai_set_kind is NOT changed here (the function PR does it).

alter table public.off_foods add column name_lt_auto text
  check (name_lt_auto is null or char_length(btrim(name_lt_auto)) between 1 and 200);
alter table public.off_foods add column name_lt_auto_at timestamptz;
alter table public.off_foods add constraint off_foods_name_lt_auto_pair
  check ((name_lt_auto is null) = (name_lt_auto_at is null));

comment on column public.off_foods.name_lt_auto is 'Lithuanian name made automatically by the AI when Open Food Facts has no product_name_lt. Shown with "išversta automatiškai" and the original name (off_foods.name, never changed). Written only by the server function with the service key.';
comment on column public.off_foods.name_lt_auto_at is 'When name_lt_auto was made. Set together with name_lt_auto (both empty or both filled).';

alter table public.ai_usage drop constraint ai_usage_kind_check;
alter table public.ai_usage add constraint ai_usage_kind_check check (kind in ('photo', 'label', 'text', 'text_search', 'translate'));
