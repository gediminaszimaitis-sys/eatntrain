-- 1.3c PR 2b (functions only): ai_set_kind accepts the kind 'translate', and a small new function counts today's AI uses of one kind.
--
-- 1. ai_set_kind(person, request, kind): the same function as before (same arguments, same SECURITY INVOKER, same empty search_path,
--    same errors: bad_kind PT400, no_reserved_request PT404, same rights: only the server role may run it). The only change: the
--    allowed kinds are photo, label, text, text_search and now also translate (one name translation of an Open Food Facts product).
--    The table check (ai_usage_kind_check) already allows 'translate' (migration 20270110090000_off_name_lt_auto.sql).
-- 2. ai_kind_count_today(person, kind): how many uses of that one kind the person has had today (Europe/Vilnius). It counts exactly like
--    ai_search_count_today (which is fixed to 'text_search' and is NOT changed): a row counts when it is reserved or done, or failed after
--    the AI was already called (input_tokens is filled); a failure before the AI call gives the place back and is not counted.
--    Only the given kind, only the given person, only today. The server uses it for the daily cap of 20 translations per person.
--    Same rights as ai_search_count_today: only the server role.
--
-- Nothing is deleted, no row is changed, no table changes. Two functions: one replaced with a longer list, one new.

create or replace function public.ai_set_kind(p_user uuid, p_request_id uuid, p_kind text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_kind not in ('photo', 'label', 'text', 'text_search', 'translate') then
    raise exception 'bad_kind' using errcode = 'PT400';
  end if;
  update public.ai_usage set kind = p_kind where user_id = p_user and request_id = p_request_id and status = 'reserved';
  if not found then
    raise exception 'no_reserved_request' using errcode = 'PT404';
  end if;
end $$;
revoke execute on function public.ai_set_kind(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ai_set_kind(uuid, uuid, text) to service_role;

create function public.ai_kind_count_today(p_user uuid, p_kind text)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer from public.ai_usage
    where user_id = p_user and kind = p_kind
      and local_date = (now() at time zone 'Europe/Vilnius')::date
      and (status in ('reserved', 'done') or (status = 'failed' and input_tokens is not null))
$$;
revoke execute on function public.ai_kind_count_today(uuid, text) from public, anon, authenticated;
grant execute on function public.ai_kind_count_today(uuid, text) to service_role;
comment on function public.ai_kind_count_today(uuid, text) is 'Uses of one AI kind today (Europe/Vilnius) for one person: reserved, done, or failed after the AI was called. Same rule as ai_search_count_today. Server role only.';
