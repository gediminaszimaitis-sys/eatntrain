-- 1.6a follow-up: the server role needs rights on ai_usage.
-- The real project has "Automatically expose new tables" switched OFF, so a new table has no rights for anybody
-- until a migration grants them. The functions ai_reserve / ai_finish / ai_fail / ai_spent run with the caller's rights
-- (security invoker) and are called only by the server (service_role), so service_role needs select, insert and update.
-- Not delete, not truncate. Signed-in people and visitors get nothing new: they keep read-only access to their own rows
-- (granted in 20261221090000_ai_usage.sql) and cannot call the functions.
-- An ADDITION of one right to one role: no data and no existing right is changed.
grant select, insert, update on public.ai_usage to service_role;
