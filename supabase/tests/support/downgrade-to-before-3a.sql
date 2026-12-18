-- ONLY for the restore test (scripts/test-restore-usda.sh): turns a database that has migration 20261220090000_log_meal.sql
-- back into what it was before that migration (no batch / AI columns, no log_meal and food lists, no shared-portion
-- uniqueness, no "photo" method, no USDA portions). A backup made afterwards looks like one made before PR 3a.
-- Never run this anywhere else.
\set ON_ERROR_STOP on
begin;
drop function if exists public.log_meal(uuid, date, text, text, jsonb, text);
drop function if exists public.recent_foods(integer);
drop function if exists public.frequent_foods(integer, integer);
drop index if exists public.portions_shared_unique;
delete from public.log_entries where method = 'photo';
alter table public.log_entries drop constraint log_entries_ai_fields_need_ai;
alter table public.log_entries drop constraint log_entries_method_check;
alter table public.log_entries add constraint log_entries_method_check check (method in ('manual', 'barcode', 'label', 'claude', 'import'));
drop index if exists public.log_entries_batch_idx;
alter table public.log_entries drop column batch_id, drop column ai_model, drop column ai_grams_estimate;
-- the shared USDA portions came with the same change; the fictional seed's shared portion stays
delete from public.portions where user_id is null
  and reference_food_id in (select id from public.reference_foods where import_batch = '5d1a0000-0000-4000-8000-000000000001');
commit;
