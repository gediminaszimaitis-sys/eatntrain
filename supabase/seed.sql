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
