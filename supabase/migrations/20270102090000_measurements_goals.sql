-- 1.4 PR 2: the database for body weight and water (G3) and for goals calculated from the profile (A1). Only ADDS; nothing is removed or rewritten.
--
-- 1. public.measurements (new): one row per weighing or per glass of water. kind 'weight' keeps GRAMS (20 000 to 400 000), kind 'water' keeps ML
--    (1 to 5 000 per row). local_date is the diary day (Europe/Vilnius) the person chose, like log_entries.local_date; measured_at is the moment (UTC).
--    There is NO row when nothing was logged (unknown is not 0). Rows are soft deleted (deleted_at): there is no DELETE policy and no DELETE grant.
--    Row level security: a person sees and changes only their own rows. Signed-in people can update only amount, measured_at, local_date and deleted_at.
-- 2. public.log_measurement(...): the safe write the app uses (retry safe by client_id, like log_meal). The same client_id with the same content
--    returns the row that already exists (also when it was deleted meanwhile: a deleted row does not come back); with different content it is an error
--    (SQLSTATE PT409, message client_id_conflict, the existing row in "details"). Window of the day: water from 30 days back, weight from 365 days back
--    (a weight can be added late from a notebook), both up to tomorrow. The table itself only limits the day to 2000..2100 (as log_entries does).
--    Deleting and undoing a delete is a plain update of deleted_at through the column grant (no extra function).
-- 3. profiles.goal ('maintain' | 'lose' | 'gain') and profiles.goal_rate_pct (weekly change in % of body weight, 0 to 1: the SPEC safety limit).
--    A "maintain" goal has no rate (null or 0). A rate needs a goal. Existing rows keep null in both.
-- 4. targets.source ('auto' = calculated by the app and confirmed by the person | 'manual') and targets.inputs (jsonb object, at most 2000 characters:
--    the numbers an automatic target was calculated from). Existing rows keep null in both.

create table public.measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('weight', 'water')),
  -- grams for weight, ml for water
  amount integer not null,
  -- the moment, UTC
  measured_at timestamptz not null default now(),
  -- the diary day the person chose; default: today in Europe/Vilnius
  local_date date not null default public.vilnius_today()
    check (local_date between date '2000-01-01' and date '2100-01-01'),
  -- made by the app for every submit; sending the same one again never makes a duplicate
  client_id uuid not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id),
  constraint measurements_amount_by_kind check (
    (kind = 'weight' and amount between 20000 and 400000)
    or (kind = 'water' and amount between 1 and 5000))
);

create index measurements_day_idx on public.measurements (user_id, kind, local_date) where deleted_at is null;

create trigger measurements_set_updated_at
  before update on public.measurements
  for each row execute function public.set_updated_at();

alter table public.measurements enable row level security;

create policy measurements_select_own on public.measurements for select to authenticated
  using ((select auth.uid()) = user_id);
create policy measurements_insert_own on public.measurements for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy measurements_update_own on public.measurements for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.measurements from anon, authenticated;
grant select, insert on public.measurements to authenticated;
grant update (amount, measured_at, local_date, deleted_at) on public.measurements to authenticated;

create function public.log_measurement(
  p_client_id uuid,
  p_kind text,
  p_amount integer,
  p_local_date date default null,
  p_measured_at timestamptz default null
)
returns public.measurements
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_day date;
  v_today date := public.vilnius_today();
  v_back integer;
  v_at timestamptz;
  v_new public.measurements;
  v_old public.measurements;
  v_same boolean;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = 'PT401';
  end if;
  if p_client_id is null then
    raise exception 'client_id_required' using errcode = 'PT400';
  end if;
  if p_kind is null or p_kind not in ('weight', 'water') then
    raise exception 'bad_kind' using errcode = 'PT400', detail = coalesce(p_kind, 'null');
  end if;
  if p_amount is null
     or (p_kind = 'weight' and p_amount not between 20000 and 400000)
     or (p_kind = 'water' and p_amount not between 1 and 5000) then
    raise exception 'amount_out_of_range' using errcode = 'PT400',
      detail = case p_kind when 'weight' then '20000 to 400000 g' else '1 to 5000 ml' end;
  end if;
  if p_measured_at is not null and (p_measured_at < now() - interval '400 days' or p_measured_at > now() + interval '1 day') then
    raise exception 'measured_at_out_of_range' using errcode = 'PT400';
  end if;
  v_at := coalesce(p_measured_at, now());
  v_day := coalesce(p_local_date, public.vilnius_today(v_at));
  v_back := case p_kind when 'weight' then 365 else 30 end;
  if v_day > v_today + 1 or v_day < v_today - v_back then
    raise exception 'date_out_of_range' using errcode = 'PT400',
      detail = case p_kind when 'weight' then 'from 365 days back to tomorrow' else 'from 30 days back to tomorrow' end;
  end if;

  insert into public.measurements (client_id, kind, amount, measured_at, local_date)
  values (p_client_id, p_kind, p_amount, v_at, v_day)
  on conflict (user_id, client_id) do nothing
  returning * into v_new;

  if not found then
    -- Already there (an earlier call, or a call that ran at the same moment and finished first).
    select * into v_old from public.measurements where user_id = auth.uid() and client_id = p_client_id;
    v_same := v_old.kind = p_kind
      and v_old.amount = p_amount
      and v_old.local_date = v_day
      -- the moment is compared only when the caller named it (without it the server's own "now" cannot be sent again)
      and (p_measured_at is null or v_old.measured_at = p_measured_at);
    if not v_same then
      raise exception 'client_id_conflict' using errcode = 'PT409', detail = to_jsonb(v_old)::text;
    end if;
    v_new := v_old;
  end if;
  return v_new;
end;
$$;
revoke execute on function public.log_measurement(uuid, text, integer, date, timestamptz) from public, anon;
grant execute on function public.log_measurement(uuid, text, integer, date, timestamptz) to authenticated;

-- profiles: the goal
alter table public.profiles
  add column goal text check (goal in ('maintain', 'lose', 'gain')),
  add column goal_rate_pct numeric(3, 2) check (goal_rate_pct between 0 and 1),
  add constraint profiles_goal_rate_matches check (
    goal_rate_pct is null or (goal is not null and (goal <> 'maintain' or goal_rate_pct = 0)));
grant update (goal, goal_rate_pct) on public.profiles to authenticated;

-- targets: where an automatic target came from
alter table public.targets
  add column source text check (source in ('auto', 'manual')),
  add column inputs jsonb check (inputs is null or (jsonb_typeof(inputs) = 'object' and char_length(inputs::text) <= 2000));
grant update (source, inputs) on public.targets to authenticated;
