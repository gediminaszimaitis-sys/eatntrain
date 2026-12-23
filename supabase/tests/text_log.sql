-- R2 part 1: ai_usage kinds 'text' / 'text_search', ai_search_count_today, foods with the origin 'web' and its source.
-- One transaction, rolled back. Made-up people and foods.
\set ON_ERROR_STOP on
begin;

create schema test_helpers;
grant usage on schema test_helpers to anon, authenticated, service_role;
create function test_helpers.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'TEST FAILED: %', msg; end if;
end $$;
create function test_helpers.expect_error(stmt text, states text[]) returns void language plpgsql as $$
declare got text;
begin
  begin
    execute stmt;
  exception when others then
    get stacked diagnostics got = returned_sqlstate;
    if got = any (states) then return; end if;
    raise exception 'TEST FAILED: expected one of % but got % (%): %', states, got, sqlerrm, stmt;
  end;
  raise exception 'TEST FAILED: expected an error % but the statement worked: %', states, stmt;
end $$;
grant execute on function test_helpers.ok(boolean, text), test_helpers.expect_error(text, text[]) to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('bbc00000-0000-4000-8000-0000000000a1', 'tl1@example.invalid'),
  ('bbc00000-0000-4000-8000-0000000000a2', 'tl2@example.invalid');

-- ---------- ai_usage kinds ----------
do $$
declare
  a constant uuid := 'bbc00000-0000-4000-8000-0000000000a1';
  b constant uuid := 'bbc00000-0000-4000-8000-0000000000a2';
  r1 constant uuid := 'bbc10000-0000-4000-8000-000000000001';
  r2 constant uuid := 'bbc10000-0000-4000-8000-000000000002';
  r3 constant uuid := 'bbc10000-0000-4000-8000-000000000003';
  r4 constant uuid := 'bbc10000-0000-4000-8000-000000000004';
  r5 constant uuid := 'bbc10000-0000-4000-8000-000000000005';
  rb constant uuid := 'bbc10000-0000-4000-8000-0000000000b1';
begin
  perform test_helpers.ok(public.ai_search_count_today(a) = 0, 'no searches yet');
  -- a plain call starts as a photo; the server marks it
  perform test_helpers.ok((public.ai_reserve(a, r1, 10, 100, 'modelis') ->> 'state') = 'go', 'reserved 1');
  perform test_helpers.ok((select kind from public.ai_usage where request_id = r1) = 'photo', 'starts as photo');
  perform public.ai_set_kind(a, r1, 'text');
  perform test_helpers.ok((select kind from public.ai_usage where request_id = r1) = 'text', 'marked as a text');
  perform test_helpers.ok(public.ai_search_count_today(a) = 0, 'a text without a search is not a search');
  perform public.ai_set_kind(a, r1, 'text_search');
  perform test_helpers.ok((select kind from public.ai_usage where request_id = r1) = 'text_search', 'marked as a text with a search');
  perform test_helpers.ok(public.ai_search_count_today(a) = 1, 'a reserved search counts');
  perform public.ai_set_kind(a, r1, 'label');   -- the old kinds still work
  perform public.ai_set_kind(a, r1, 'photo');
  perform public.ai_set_kind(a, r1, 'text_search');
  perform test_helpers.expect_error(format($q$select public.ai_set_kind(%L, %L, 'kita')$q$, a, r1), array['PT400']);
  perform test_helpers.expect_error(format($q$select public.ai_set_kind(%L, %L, 'text')$q$, a, gen_random_uuid()), array['PT404']);
  -- a finished search keeps counting
  perform public.ai_finish(a, r1, 100, 50, 0.01, '{}', 24);
  perform test_helpers.ok(public.ai_search_count_today(a) = 1, 'a done search counts');
  -- a failed one counts only when the AI had already been called (tokens), like the limits
  perform public.ai_reserve(a, r2, 10, 100, 'modelis'); perform public.ai_set_kind(a, r2, 'text_search');
  perform public.ai_fail(a, r2, 'no_credit', null, null, null);
  perform test_helpers.ok(public.ai_search_count_today(a) = 1, 'a failure before the AI call gives the place back');
  perform public.ai_reserve(a, r3, 10, 100, 'modelis'); perform public.ai_set_kind(a, r3, 'text_search');
  perform public.ai_fail(a, r3, 'timeout', 0, 0, null);
  perform test_helpers.ok(public.ai_search_count_today(a) = 2, 'a failure after the AI call counts');
  -- other kinds and other days and other people do not count
  perform public.ai_reserve(a, r4, 10, 100, 'modelis'); perform public.ai_set_kind(a, r4, 'text');
  perform public.ai_reserve(a, r5, 10, 100, 'modelis'); perform public.ai_set_kind(a, r5, 'photo');
  perform test_helpers.ok(public.ai_search_count_today(a) = 2, 'texts without a search and photos are not counted');
  update public.ai_usage set local_date = local_date - 1 where request_id = r3;
  perform test_helpers.ok(public.ai_search_count_today(a) = 1, 'yesterday is not counted');
  perform public.ai_reserve(b, rb, 10, 100, 'modelis'); perform public.ai_set_kind(b, rb, 'text_search');
  perform test_helpers.ok(public.ai_search_count_today(a) = 1 and public.ai_search_count_today(b) = 1, 'each person has their own count');
  -- all kinds still share the same place counting (a text takes a place like a photo)
  perform test_helpers.ok((public.ai_reserve(a, gen_random_uuid(), 9, 100, 'modelis') ->> 'used_day')::int = 4, 'the day count includes the texts and the search (3 earlier places + this one)');
  -- the table still refuses other kinds
  perform test_helpers.expect_error(format($q$insert into public.ai_usage (user_id, request_id, kind, local_date, month_start, status) values (%L, gen_random_uuid(), 'kita', current_date, current_date, 'reserved')$q$, a), array['23514']);
  perform test_helpers.ok(exists (select 1 from public.ai_usage where kind = 'text'), 'the table keeps the text kind');
end $$;

-- the new function and ai_set_kind are the server's only
select set_config('request.jwt.claims', '{"sub":"bbc00000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select test_helpers.expect_error($q$select public.ai_search_count_today('bbc00000-0000-4000-8000-0000000000a1')$q$, array['42501']);
select test_helpers.expect_error($q$select public.ai_set_kind('bbc00000-0000-4000-8000-0000000000a1', 'bbc10000-0000-4000-8000-000000000001', 'text')$q$, array['42501']);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select test_helpers.expect_error($q$select public.ai_search_count_today('bbc00000-0000-4000-8000-0000000000a1')$q$, array['42501']);
reset role;
set local role service_role;
select test_helpers.ok(public.ai_search_count_today('bbc00000-0000-4000-8000-0000000000a1') = 1, 'the server may call it');
reset role;

-- ---------- foods with web values ----------
select set_config('request.jwt.claims', '{"sub":"bbc00000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  f uuid := 'bbc20000-0000-4000-8000-000000000001';
  old uuid := 'bbc20000-0000-4000-8000-000000000002';
  r record;
begin
  -- an old-style food has no source
  insert into public.foods (id, name, kcal_per100, value_origin) values (old, 'Senas savas', 100, 'manual');
  select source_url, source_name into r from public.foods where id = old;
  perform test_helpers.ok(r.source_url is null and r.source_name is null, 'a food without a source has null (not empty) source fields');

  -- a web food needs an https source
  perform test_helpers.expect_error($q$insert into public.foods (name, kcal_per100, value_origin) values ('be saltinio', 200, 'web')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, kcal_per100, value_origin, source_url) values ('http', 200, 'web', 'http://circlek.lt/x')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, kcal_per100, value_origin, source_url) values ('ilgas', 200, 'web', 'https://circlek.lt/' || repeat('a', 500))$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, kcal_per100, value_origin, source_url, source_name) values ('vardas', 200, 'web', 'https://circlek.lt/x', '   ')$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, kcal_per100, value_origin, source_url, source_name) values ('vardas', 200, 'web', 'https://circlek.lt/x', repeat('a', 101))$q$, array['23514']);
  perform test_helpers.expect_error($q$insert into public.foods (name, kcal_per100, value_origin) values ('kita kilme', 200, 'internetas')$q$, array['23514']);
  insert into public.foods (id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, value_origin, source_url, source_name)
    values (f, 'Bandomasis wrapas', 210, 12, 9, 20, 'web', 'https://circlek.lt/bandomasis', 'Circle K');
  select verification, value_origin, source_url, source_name, label_checked_at into r from public.foods where id = f;
  perform test_helpers.ok(r.verification = 'unverified' and r.value_origin = 'web' and r.source_url = 'https://circlek.lt/bandomasis' and r.source_name = 'Circle K' and r.label_checked_at is null, 'a web food is saved unverified with its source');

  -- never verified: not at insert, not by the tick
  perform test_helpers.expect_error($q$insert into public.foods (name, kcal_per100, verification, value_origin, source_url) values ('patvirtintas', 200, 'verified', 'web', 'https://circlek.lt/x')$q$, array['23514']);
  perform test_helpers.expect_error(format($q$update public.foods set verification = 'verified' where id = %L$q$, f), array['23514']);
  perform test_helpers.ok((select verification from public.foods where id = f) = 'unverified', 'still unverified');

  -- the source can be changed (the person owns the food) and the web origin cannot lose the source
  update public.foods set source_name = 'Circle K Lietuva', source_url = 'https://circlek.lt/kitas' where id = f;
  perform test_helpers.ok((select source_name from public.foods where id = f) = 'Circle K Lietuva', 'the source name can be changed');
  perform test_helpers.expect_error(format($q$update public.foods set source_url = null where id = %L$q$, f), array['23514']);
  perform test_helpers.expect_error(format($q$update public.foods set source_url = 'http://circlek.lt/x' where id = %L$q$, f), array['23514']);
  -- a food whose values the person checks against a label later: origin label, the tick works, the source may stay as a note
  update public.foods set value_origin = 'label', kcal_per100 = 205 where id = f;
  update public.foods set verification = 'verified' where id = f;
  perform test_helpers.ok((select verification from public.foods where id = f) = 'verified' and (select label_checked_at from public.foods where id = f) is not null, 'label values can be ticked');
  -- changing the source takes the tick away like changing a value does
  update public.foods set source_name = 'Kitas pavadinimas' where id = f;
  perform test_helpers.ok((select verification from public.foods where id = f) = 'unverified' and (select label_checked_at from public.foods where id = f) is null, 'a changed source takes the tick away');
end $$;
reset role;

-- the claim of a web food is capped at "Neaišku" (unclear): in the diary entry and in a recipe
select set_config('request.jwt.claims', '{"sub":"bbc00000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  w uuid := 'bbc20000-0000-4000-8000-0000000000f1';
  rc uuid := 'bbc30000-0000-4000-8000-0000000000f1';
  e public.log_entries;
  p record;
begin
  insert into public.foods (id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, value_origin, source_url, source_name)
    values (w, 'Bandomasis wrapas iš tinklalapio', 250, 12, 10, 28, 'web', 'https://example.invalid/wrap', 'Bandomasis tinklalapis');
  select * into e from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'food_id', w, 'grams', 200, 'confidence', 'verified')));
  perform test_helpers.ok(e.confidence = 'unclear', 'a web food is "unclear" in the diary even when "verified" was asked for');
  select * into e from public.log_meal(gen_random_uuid(), null, 'pietus', 'manual',
    jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'food_id', w, 'grams', 100, 'confidence', 'estimated')));
  perform test_helpers.ok(e.confidence = 'unclear', 'a web food is "unclear" when "estimated" was asked for');
  perform public.save_recipe(rc, 'Receptas su tinklalapio produktu', 1, 150, true, null,
    jsonb_build_array(jsonb_build_object('item_id', gen_random_uuid(), 'food_id', w, 'grams', 150)));
  select * into p from public.recipe_per100(rc);
  perform test_helpers.ok(p.confidence = 'unclear', 'a recipe with a web ingredient is "unclear"');
end $$;
reset role;

-- another person sees and changes nothing of it
select set_config('request.jwt.claims', '{"sub":"bbc00000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform test_helpers.ok((select count(*) from public.foods) = 0, 'the other person sees no foods');
  update public.foods set source_name = 'hack';
  perform test_helpers.ok(not exists (select 1 from public.foods where source_name = 'hack'), 'the other person changed nothing');
  perform test_helpers.ok(has_column_privilege('authenticated', 'public.foods', 'source_url', 'update') and has_column_privilege('authenticated', 'public.foods', 'source_name', 'update'), 'the source columns may be updated by the owner of the row');
  perform test_helpers.ok(not has_column_privilege('anon', 'public.foods', 'source_url', 'select'), 'anon cannot read the source');
end $$;
reset role;
set local role postgres;
do $$
begin
  perform test_helpers.ok((select count(*) from public.foods where source_name = 'hack') = 0, 'the database holds no change of the other person');
  perform test_helpers.ok((select count(*) from public.foods where user_id = 'bbc00000-0000-4000-8000-0000000000a1') = 3, 'person 1 kept their three foods');
end $$;

rollback;
