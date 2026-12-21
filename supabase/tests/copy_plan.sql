-- R7: a copy into the future (a plan) is not today. The sums of the day it was copied from, and of today, do not change; the
-- sums of the plan day are those of the copies; copying never touches the AI usage counter. One transaction, rolled back.
\set ON_ERROR_STOP on
begin;

create schema test_helpers;
grant usage on schema test_helpers to anon, authenticated, service_role;
create function test_helpers.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'TEST FAILED: %', msg; end if;
end $$;
grant execute on function test_helpers.ok(boolean, text) to anon, authenticated, service_role;

insert into auth.users (id, email) values ('bb600000-0000-4000-8000-0000000000a1', 'plan1@example.invalid');

set local role service_role;
insert into public.ai_usage (user_id, request_id, local_date, month_start, status, cost_usd)
  values ('bb600000-0000-4000-8000-0000000000a1', gen_random_uuid(), '2026-12-20', '2026-12-01', 'done', 0.012345);
reset role;

select set_config('request.jwt.claims', '{"sub":"bb600000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  a uuid := 'bb600000-0000-4000-8000-000000000101';
  b uuid := 'bb600000-0000-4000-8000-000000000102';
  t0 record; t1 record; tp record; tn record;
begin
  insert into public.log_entries (id, client_id, local_date, meal, method, name, confidence, kcal, protein_g)
    values (a, gen_random_uuid(), '2026-12-20', 'pietus', 'manual', 'Sriuba', 'estimated', 150, 6),
           (b, gen_random_uuid(), '2026-12-20', 'pietus', 'manual', 'Duona', 'estimated', 130, null);
  select * into t0 from public.day_totals('2026-12-20');

  perform public.copy_entries(gen_random_uuid(), array[a, b], '2027-01-05');   -- a plan, far ahead
  perform public.copy_entries(gen_random_uuid(), array[a], '2026-12-21');      -- tomorrow

  select * into t1 from public.day_totals('2026-12-20');
  perform test_helpers.ok(t1.entries = t0.entries and t1.kcal = t0.kcal and t1.protein_g = t0.protein_g and t1.kcal_known = t0.kcal_known,
    'the day it was copied from has the same sums');
  select * into tp from public.day_totals('2027-01-05');
  perform test_helpers.ok(tp.entries = 2 and tp.kcal = 280 and tp.protein_g = 6 and tp.protein_g_known = 1, 'the plan day has the sums of its copies (unknown stays unknown)');
  select * into tn from public.day_totals('2026-12-21');
  perform test_helpers.ok(tn.entries = 1 and tn.kcal = 150, 'tomorrow has only its own copy');
  perform test_helpers.ok((select entries from public.day_totals('2026-12-22')) = 0 and (select kcal from public.day_totals('2026-12-22')) is null, 'a day nobody copied into is empty, not 0 kcal');
end $$;
reset role;

-- the AI usage counter is not touched by copying
do $$
begin
  perform test_helpers.ok((select count(*) from public.ai_usage where user_id = 'bb600000-0000-4000-8000-0000000000a1') = 1
    and (select cost_usd from public.ai_usage where user_id = 'bb600000-0000-4000-8000-0000000000a1') = 0.012345, 'copying wrote nothing to ai_usage');
end $$;

rollback;
select 'copy_plan: OK';
