-- 1.3b PR 4a: moving a barcode from one of the person's own products to another in ONE step ("Sukurti 100 ml versiją").
--
-- An own product's barcode is unique among the person's not deleted products (foods_user_barcode_idx). To give the code of an old
-- product (in grams) to its new version (in ml) the code has to leave the old one and arrive at the new one without a moment in which
-- both have it, and without a moment in which neither has it if something fails. Two separate requests from the app cannot promise that;
-- one function (one transaction) can: either both rows change or none does.
--
-- Only the person's own, not deleted products; the old one must have the code, the new one must have none. Runs with the person's
-- rights (security invoker): row level security and the column rights apply as for any other change of a barcode. The old product is
-- not deleted and keeps everything else. New function only: no table is changed and no data is touched.

create function public.move_food_barcode(p_from uuid, p_to uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_from public.foods;
  v_to public.foods;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  if p_from is null or p_to is null or p_from = p_to then
    raise exception 'two_different_products_needed' using errcode = 'PT400';
  end if;
  -- lock both rows in a fixed order, so two people-sessions moving the same code cannot wait for each other forever
  perform 1 from public.foods f where f.id in (p_from, p_to) and f.user_id = auth.uid() order by f.id for update;
  select * into v_from from public.foods where id = p_from and user_id = auth.uid() and deleted_at is null;
  if not found then
    raise exception 'product_not_found' using errcode = 'PT404', detail = p_from::text;
  end if;
  select * into v_to from public.foods where id = p_to and user_id = auth.uid() and deleted_at is null;
  if not found then
    raise exception 'product_not_found' using errcode = 'PT404', detail = p_to::text;
  end if;
  if v_from.barcode is null then
    raise exception 'no_barcode_to_move' using errcode = 'PT409';
  end if;
  if v_to.barcode is not null then
    raise exception 'target_has_barcode' using errcode = 'PT409';
  end if;
  update public.foods set barcode = null where id = p_from;
  update public.foods set barcode = v_from.barcode where id = p_to;
end;
$$;
revoke execute on function public.move_food_barcode(uuid, uuid) from public, anon;
grant execute on function public.move_food_barcode(uuid, uuid) to authenticated;
