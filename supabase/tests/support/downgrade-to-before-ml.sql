-- ONLY for the restore test (scripts/test-restore-usda.sh): turns a database that has migration 20261225090000_ml_columns.sql
-- back into what it was before it (no basis / ml / package_ml / serving_ml columns, no guards). A backup made afterwards looks like
-- a backup made before millilitres existed. The diary trigger function is not put back (nothing is written in this database again).
-- Never run this anywhere else.
\set ON_ERROR_STOP on
begin;
drop trigger foods_basis_guard on public.foods;
drop trigger off_foods_basis_guard on public.off_foods;
drop trigger portions_grams_only on public.portions;
drop trigger recipe_items_grams_only on public.recipe_items;
alter table public.log_entries drop column basis, drop column ml;
alter table public.foods drop column basis, drop column package_ml, drop column serving_ml;
alter table public.off_foods drop column basis, drop column package_ml, drop column serving_ml;
commit;
