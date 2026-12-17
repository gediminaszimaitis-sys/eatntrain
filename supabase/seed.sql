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
   '2027-05-10', null, 'pietus', 'Restorano pietūs', null, 'estimated', 'manual', null, null, null, 650, null),
  ('a1000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002',
   '2027-05-10', '2027-05-10 06:30:00+00', 'pusryciai', 'Testinis jogurtas (A)', 'a0000000-0000-4000-8000-000000000001', 'verified', 'manual', 100,
   52, 0.3, null, null),
  ('a1000000-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000003',
   '2027-05-10', null, 'vakariene', 'Ištrintas įrašas', null, 'unclear', 'manual', null, null, null, 999, now()),
  ('b1000000-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000001',
   '2027-05-10', null, 'uzkandziai', 'Testinė duona (B)', 'b0000000-0000-4000-8000-000000000001', 'verified', 'manual', 250,
   40, null, null, null);
