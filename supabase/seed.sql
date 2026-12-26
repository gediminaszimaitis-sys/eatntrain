-- Fictional data for the LOCAL test database only (supabase start / db reset, and GitHub Actions).
-- It is never applied to the real project: the production workflow only runs migrations.
-- The two people below do not exist; ".invalid" is a reserved address that can never receive mail.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new
) values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'testas.a@example.invalid', extensions.crypt('Testas-A-12345', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-000000000002', 'authenticated', 'authenticated',
   'testas.b@example.invalid', extensions.crypt('Testas-B-12345', extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where u.email in ('testas.a@example.invalid', 'testas.b@example.invalid');

insert into public.profiles (user_id, height_cm, birth_year, sex, activity) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 175, 1990, 'male', 'moderate'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 163, 1985, 'female', null);

insert into public.targets (user_id, valid_from, kcal, protein_g, fat_g, carbs_g, water_ml, reason) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '2026-01-01', 2300, 150, 75, 250, 2000, 'Pradinis tikslas'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '2026-01-01', 1900, 110, 60, 210, 2000, 'Pradinis tikslas');

-- Fictional foods and diary for the two people (used by the backup/restore test in GitHub Actions).
insert into public.foods (id, user_id, name, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100) values
  ('a0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Testinis jogurtas (A)', 61, 3.5, 3.3, 4.7),
  ('b0000000-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', 'Testinė duona (B)', 250, 8.5, 3, 48);

insert into public.log_entries (id, user_id, client_id, local_date, eaten_at, meal, name, food_id, confidence, method, grams,
  kcal_per100, protein_g_per100, kcal, deleted_at) values
  ('a1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001',
   '2026-03-10', null, 'pietus', 'Restorano pietūs', null, 'estimated', 'manual', null, null, null, 650, null),
  ('a1000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002',
   '2026-03-10', '2026-03-10 06:30:00+00', 'pusryciai', 'Testinis jogurtas (A)', 'a0000000-0000-4000-8000-000000000001', 'verified', 'manual', 100,
   52, 0.3, null, null),
  ('a1000000-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000003',
   '2026-03-10', null, 'vakariene', 'Ištrintas įrašas', null, 'unclear', 'manual', null, null, null, 999, now()),
  ('b1000000-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000001',
   '2026-03-10', null, 'uzkandziai', 'Testinė duona (B)', 'b0000000-0000-4000-8000-000000000001', 'verified', 'manual', 250,
   40, null, null, null);

-- Shared reference foods (normally imported later), portions, a recipe, a diary entry from the recipe, and an entry that the
-- backup test makes "old" on purpose (see .github/workflows/check.yml): all fictional, so every table has rows.
insert into public.reference_foods (id, source_id, name, name_en, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, salt_g_per100,
  license, source_url, source_version, import_batch) values
  ('11111111-0000-4000-8000-000000000001', 'TEST-0001', 'Testinis obuolys', 'Test apple', 52, 0.3, 0.2, 14, 0.004,
   'CC0 1.0', 'https://example.invalid/usda/170000', 'test-2026', '99999999-0000-4000-8000-000000000001');
insert into public.off_foods (id, barcode, name, brand, serving_g, kcal_per100, protein_g_per100, salt_g_per100,
  license, source_url, source_version, import_batch) values
  ('22222222-0000-4000-8000-000000000001', '4770000000017', 'Testinis jogurtas (OFF)', 'Testas', 125, 61, 3.5, 0.13,
   'ODbL 1.0', 'https://example.invalid/off/4770000000017', 'test-2026', '99999999-0000-4000-8000-000000000002');
insert into public.portions (id, user_id, food_id, reference_food_id, label, grams) values
  ('a3000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', null, '1 puodelis', 125),
  ('a3000000-0000-4000-8000-000000000002', null, null, '11111111-0000-4000-8000-000000000001', '1 vidutinis obuolys', 182);
insert into public.recipes (id, user_id, name, servings, final_weight_g) values
  ('a4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Testinė sriuba', 4, 1200);
insert into public.recipe_items (id, recipe_id, user_id, food_id, reference_food_id, off_food_id, grams, position, deleted_at) values
  ('a5000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', null, null, 300, 0, null),
  ('a5000000-0000-4000-8000-000000000002', 'a4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', null, '11111111-0000-4000-8000-000000000001', null, 200, 1, null),
  ('a5000000-0000-4000-8000-000000000003', 'a4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', null, null, '22222222-0000-4000-8000-000000000001', 100, 2, now());
insert into public.log_entries (id, user_id, client_id, local_date, meal, name, recipe_id, confidence, method, grams,
  kcal_per100, salt_g_per100, extra_per100) values
  ('a1000000-0000-4000-8000-000000000005', 'aaaaaaaa-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000005',
   '2026-03-12', 'vakariene', 'Testinė sriuba', 'a4000000-0000-4000-8000-000000000001', 'estimated', 'manual', 400, 80, 0.04, '{"vitamin_c_mg": 3.5}'),
  ('a1000000-0000-4000-8000-000000000004', 'aaaaaaaa-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000004',
   '2026-03-11', 'pietus', 'Senas įrašas', null, 'verified', 'import', 100, 40, 0.13, '{}');
