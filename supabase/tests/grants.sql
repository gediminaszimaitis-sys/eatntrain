-- Rights on every table in the public schema, checked against how the REAL project is set up: "Automatically expose new
-- tables" is OFF there, so only rights that a migration grants on purpose exist. One transaction, nothing is changed.
\set ON_ERROR_STOP on
begin;
do $$
declare bad text;
begin
  -- 1. visitors who are not signed in (anon) have no right on any table
  select string_agg(format('%s: anon %s', c.relname, p), ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace,
       unnest(array['select','insert','update','delete','truncate','references','trigger']) p
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v') and has_table_privilege('anon', c.oid, p);
  if bad is not null then raise exception 'anon has rights: %', bad; end if;

  -- 2. signed-in people (authenticated) can never delete or truncate anything
  select string_agg(format('%s: authenticated %s', c.relname, p), ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace,
       unnest(array['delete','truncate','references','trigger']) p
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v') and has_table_privilege('authenticated', c.oid, p);
  if bad is not null then raise exception 'authenticated has rights: %', bad; end if;

  -- 3. the server role (service_role) can touch DATA only in ai_usage (select, insert, update), off_foods (select, insert, update: the
  -- Open Food Facts copy) and off_calls (select, update: the ring that limits requests to OFF); never delete.
  -- (truncate/references/trigger are not checked: the local Supabase image gives them to service_role itself, not our migrations.)
  select string_agg(format('%s: service_role %s', c.relname, p), ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace,
       unnest(array['select','insert','update','delete']) p
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v') and has_table_privilege('service_role', c.oid, p)
    and not (c.relname = 'ai_usage' and p in ('select', 'insert', 'update'))
    and not (c.relname = 'off_foods' and p in ('select', 'insert', 'update'))
    and not (c.relname = 'off_calls' and p in ('select', 'update'));
  if bad is not null then raise exception 'service_role has unexpected rights: %', bad; end if;
  if not (has_table_privilege('service_role', 'public.ai_usage', 'select') and has_table_privilege('service_role', 'public.ai_usage', 'insert')
          and has_table_privilege('service_role', 'public.ai_usage', 'update')) then
    raise exception 'service_role cannot use ai_usage (select, insert, update)';
  end if;

  if not (has_table_privilege('service_role', 'public.off_foods', 'insert') and has_table_privilege('service_role', 'public.off_foods', 'update')) then
    raise exception 'service_role cannot write off_foods';
  end if;
  if has_table_privilege('authenticated', 'public.off_foods', 'insert') or has_table_privilege('authenticated', 'public.off_foods', 'update') or has_table_privilege('authenticated', 'public.off_calls', 'select') then
    raise exception 'off_foods must be read-only and off_calls closed for authenticated';
  end if;

  -- 4. signed-in people can only READ ai_usage
  if has_table_privilege('authenticated', 'public.ai_usage', 'insert') or has_table_privilege('authenticated', 'public.ai_usage', 'update')
     or not has_table_privilege('authenticated', 'public.ai_usage', 'select') then
    raise exception 'ai_usage must be read-only for authenticated';
  end if;

  -- 4b. millilitres: the amount (ml) and the pack sizes may be corrected, the unit (basis) never, anywhere
  if not (has_column_privilege('authenticated', 'public.log_entries', 'ml', 'update')
          and has_column_privilege('authenticated', 'public.foods', 'package_ml', 'update')
          and has_column_privilege('authenticated', 'public.foods', 'serving_ml', 'update')) then
    raise exception 'authenticated cannot correct ml / package_ml / serving_ml';
  end if;
  if has_column_privilege('authenticated', 'public.log_entries', 'basis', 'update')
     or has_column_privilege('authenticated', 'public.foods', 'basis', 'update')
     or has_column_privilege('authenticated', 'public.off_foods', 'basis', 'update')
     or has_column_privilege('authenticated', 'public.log_entries', 'basis', 'insert') is not true then
    raise exception 'the unit (basis) must be settable at insert and never changeable by signed-in people';
  end if;

  -- 5. no table without row level security (also future tables)
  select string_agg(c.relname, ', ') into bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if bad is not null then raise exception 'RLS is off for: %', bad; end if;
end $$;
rollback;
