-- R7: copying diary entries ("Kaip vakar", "Kopijuoti į…", a whole day). Only additive: no table is dropped, no data is changed.
--
-- 1. log_entries.method gets a new value 'copy', and the rule "AI fields only for entries from an AI" also allows 'copy', so a copy keeps
--    the AI model, the AI's gram estimate and the eaten share of the entry it came from. (The rules are replaced in place; every existing row
--    still satisfies them. Accuracy statistics take only 'photo' and 'claude', so a copy never counts as a new AI guess.)
-- 2. copy_entries(batch, source ids, target day, target meal): puts a COPY of the given own, not deleted entries into the target day.
--    * What is copied is the entry's own copy of the values (what was eaten), not the current values of the product. The unit (g / ml),
--      the amount, the confidence, the note, the AI fields and the whole-portion values are kept; an entry without grams (only
--      whole-portion values) keeps exactly the same sums. eaten_at is NOT copied (empty). Entries without a product and entries whose
--      product was deleted are copied too (the link stays, a deleted product is only marked).
--    * All or none: one transaction. If one source is missing, deleted or not the person's: 'source_not_found', nothing is written.
--    * Retry: the id of each copy is made from the batch id and the source id, so sending the same batch again returns the same copies and
--      never makes a duplicate. The same batch with another day or meal is 'client_id_conflict'. A new batch id makes new copies.
--    * An Open Food Facts product can change unit after a refresh of its copy (server write) and the diary trigger refuses an entry whose unit
--      differs from its product's. Such an entry is copied WITHOUT the link to the product (name, values and amount stay).
--      copy_preview tells which entries those are before the person confirms.
--    * The copies share one batch id, so "Atšaukti" (delete of that batch) removes only them. Order of the day is kept (created_at grows by source order).
--    Runs with the person's rights (security invoker): row level security still decides everything; a visitor cannot call it.

alter table public.log_entries drop constraint log_entries_method_check;
alter table public.log_entries add constraint log_entries_method_check
  check (method in ('manual', 'barcode', 'label', 'claude', 'photo', 'import', 'copy'));

alter table public.log_entries drop constraint log_entries_ai_fields_need_ai;
alter table public.log_entries add constraint log_entries_ai_fields_need_ai
  check ((ai_model is null and ai_grams_estimate is null) or method in ('photo', 'claude', 'copy'));

create function public.copy_preview(p_source_ids uuid[])
returns table (source_id uuid, can_copy boolean, link_cut boolean)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  if p_source_ids is null or coalesce(array_length(p_source_ids, 1), 0) = 0 or array_length(p_source_ids, 1) > 60 then
    raise exception 'items_count_out_of_range' using errcode = 'PT400', detail = '1 to 60 entries';
  end if;
  return query
    select u.id,
           e.id is not null,
           coalesce(
             (e.off_food_id is not null and exists (select 1 from public.off_foods o where o.id = e.off_food_id and o.basis <> e.basis))
             or (e.food_id is not null and exists (select 1 from public.foods f where f.id = e.food_id and f.user_id = e.user_id and f.basis <> e.basis)),
             false)
    from unnest(p_source_ids) with ordinality as u (id, n)
    left join public.log_entries e on e.id = u.id and e.user_id = auth.uid() and e.deleted_at is null
    order by u.n;
end;
$$;

create function public.copy_entries(p_batch_id uuid, p_source_ids uuid[], p_local_date date, p_meal text default null)
returns setof public.log_entries
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c_max constant integer := 60;
  v_n integer;
  v_cids uuid[];
  v_exist integer;
  v_found integer;
  r public.log_entries;
  v_new public.log_entries;
  v_cut_off boolean;
  v_cut_food boolean;
  v_out uuid[] := '{}';
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  if p_batch_id is null then
    raise exception 'batch_id_required' using errcode = 'PT400';
  end if;
  if p_local_date is null then
    raise exception 'local_date_required' using errcode = 'PT400';
  end if;
  if p_meal is not null and p_meal not in ('pusryciai', 'pietus', 'vakariene', 'uzkandziai') then
    raise exception 'meal_invalid' using errcode = 'PT400';
  end if;
  v_n := coalesce(array_length(p_source_ids, 1), 0);
  if v_n < 1 or v_n > c_max then
    raise exception 'items_count_out_of_range' using errcode = 'PT400', detail = format('1 to %s entries, got %s', c_max, v_n);
  end if;
  if exists (select 1 from unnest(p_source_ids) x where x is null) or (select count(distinct x) from unnest(p_source_ids) x) <> v_n then
    raise exception 'duplicate_source' using errcode = 'PT400';
  end if;

  select array_agg(md5(p_batch_id::text || ':' || x::text)::uuid) into v_cids from unnest(p_source_ids) x;

  -- A RETRY (the copies of this batch are already there) is answered with them before the sources are looked at.
  select count(*) into v_exist from public.log_entries where user_id = auth.uid() and client_id = any (v_cids);
  if v_exist > 0 then
    if v_exist <> v_n
       or exists (select 1 from public.log_entries e where e.user_id = auth.uid() and e.client_id = any (v_cids)
                  and (e.batch_id is distinct from p_batch_id or e.local_date <> p_local_date or (p_meal is not null and e.meal <> p_meal))) then
      raise exception 'client_id_conflict' using errcode = 'PT409';
    end if;
    return query select e.* from public.log_entries e where e.user_id = auth.uid() and e.client_id = any (v_cids) order by e.created_at, e.id;
    return;
  end if;

  select count(*) into v_found from public.log_entries where id = any (p_source_ids) and user_id = auth.uid() and deleted_at is null;
  if v_found <> v_n then
    raise exception 'source_not_found' using errcode = 'PT404';
  end if;

  for r in
    select * from public.log_entries where id = any (p_source_ids) and user_id = auth.uid() and deleted_at is null order by created_at, id
  loop
    v_cut_off := r.off_food_id is not null
      and exists (select 1 from public.off_foods o where o.id = r.off_food_id and o.basis <> r.basis);
    v_cut_food := r.food_id is not null
      and exists (select 1 from public.foods f where f.id = r.food_id and f.user_id = r.user_id and f.basis <> r.basis);
    insert into public.log_entries (
      client_id, batch_id, local_date, meal, method, name, food_id, reference_food_id, off_food_id, recipe_id, confidence, note,
      grams, basis, ml, portion_label, portion_count,
      kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100, sat_fat_g_per100, salt_g_per100, extra_per100,
      kcal, protein_g, fat_g, carbs_g, fiber_g, sugar_g, sat_fat_g, salt_g,
      ai_model, ai_grams_estimate, ai_eaten_fraction, created_at)
    values (
      md5(p_batch_id::text || ':' || r.id::text)::uuid, p_batch_id, p_local_date, coalesce(p_meal, r.meal), 'copy', r.name,
      case when v_cut_food then null else r.food_id end, r.reference_food_id, case when v_cut_off then null else r.off_food_id end, r.recipe_id,
      r.confidence, r.note,
      r.grams, r.basis, r.ml, r.portion_label, r.portion_count,
      r.kcal_per100, r.protein_g_per100, r.fat_g_per100, r.carbs_g_per100, r.fiber_g_per100, r.sugar_g_per100, r.sat_fat_g_per100, r.salt_g_per100, r.extra_per100,
      r.kcal, r.protein_g, r.fat_g, r.carbs_g, r.fiber_g, r.sugar_g, r.sat_fat_g, r.salt_g,
      r.ai_model, r.ai_grams_estimate, r.ai_eaten_fraction, clock_timestamp())
    returning * into v_new;
    v_out := v_out || v_new.id;
  end loop;

  return query select e.* from public.log_entries e where e.id = any (v_out) order by e.created_at, e.id;
end;
$$;

revoke execute on function public.copy_preview(uuid[]) from public, anon;
grant execute on function public.copy_preview(uuid[]) to authenticated;
revoke execute on function public.copy_entries(uuid, uuid[], date, text) from public, anon;
grant execute on function public.copy_entries(uuid, uuid[], date, text) to authenticated;
