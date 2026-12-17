// End-to-end checks against Supabase's own LOCAL stack (GitHub Actions job "database"; needs `supabase start`).
// It logs in as the two fictional people from supabase/seed.sql and talks to the real API with the
// same kind of key the app has, so it checks the seed, the login and row level security together.
// Run: npm run test:db  (with SUPABASE_URL and SUPABASE_KEY set; fails if they are missing)
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
assert.ok(url && key, 'Nustatyk SUPABASE_URL ir SUPABASE_KEY (CI paima jas iš `supabase status -o env`).');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const A = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const B = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'testas.b@example.invalid', password: 'Testas-B-12345' };

const fresh = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function signedIn(who) {
  const client = fresh();
  const { data, error } = await client.auth.signInWithPassword({ email: who.email, password: who.password });
  assert.equal(error, null, `prisijungimas ${who.email}: ${error?.message}`);
  assert.equal(data.user.id, who.id);
  return client;
}

describe('login', () => {
  it('works for a seeded person', async () => {
    await signedIn(A);
  });

  it('answers a wrong password with the code the app relies on', async () => {
    const { error } = await fresh().auth.signInWithPassword({ email: A.email, password: 'blogas-slaptazodis' });
    assert.equal(error?.code, 'invalid_credentials');
  });

  it('answers an unknown e-mail the same way', async () => {
    const { error } = await fresh().auth.signInWithPassword({ email: 'nera.tokio@example.invalid', password: 'Testas-A-12345' });
    assert.equal(error?.code, 'invalid_credentials');
  });

  it('is closed to new sign-ups', async () => {
    const { data, error } = await fresh().auth.signUp({ email: 'naujas@example.invalid', password: 'Naujas-12345-slaptazodis' });
    assert.ok(error, 'registracija turi būti išjungta');
    assert.equal(data.session, null);
  });
});

describe('row level security through the API', () => {
  let a;
  let b;
  before(async () => {
    a = await signedIn(A);
    b = await signedIn(B);
  });

  it('an anonymous visitor gets nothing', async () => {
    const anon = fresh();
    for (const table of ['profiles', 'targets']) {
      const { data, error } = await anon.from(table).select('*');
      assert.ok(error || data.length === 0, `anon matė lentelę ${table}`);
      assert.deepEqual(data ?? [], []);
    }
  });

  it('each person sees only their own profile and targets', async () => {
    const pa = await a.from('profiles').select('*');
    assert.equal(pa.error, null);
    assert.deepEqual(pa.data.map((r) => r.user_id), [A.id]);
    assert.equal(pa.data[0].height_cm, 175);
    assert.equal(pa.data[0].activity, 'moderate');

    const pb = await b.from('profiles').select('*');
    assert.deepEqual(pb.data.map((r) => r.user_id), [B.id]);
    assert.equal(pb.data[0].activity, null, 'nežinoma reikšmė turi likti null');

    const ta = await a.from('targets').select('*');
    assert.deepEqual(ta.data.map((r) => [r.user_id, r.kcal]), [[A.id, 2300]]);
    const tb = await b.from('targets').select('*');
    assert.deepEqual(tb.data.map((r) => [r.user_id, r.kcal]), [[B.id, 1900]]);
  });

  it("A cannot read B's rows even when asking for them by id", async () => {
    const { data, error } = await a.from('profiles').select('*').eq('user_id', B.id);
    assert.equal(error, null);
    assert.deepEqual(data, []);
  });

  it("A cannot write B's rows", async () => {
    const upd = await a.from('profiles').update({ height_cm: 1 }).eq('user_id', B.id).select();
    assert.equal(upd.error, null);
    assert.deepEqual(upd.data, [], 'A pakeitė B profilį');
    const ins = await a.from('targets').insert({ user_id: B.id, valid_from: '2026-06-01', kcal: 1 });
    assert.ok(ins.error, 'A įrašė tikslą B vardu');
    const check = await b.from('profiles').select('height_cm');
    assert.equal(check.data[0].height_cm, 163);
  });

  it('a person cannot hand their row to someone else or delete it', async () => {
    const move = await a.from('profiles').update({ user_id: B.id }).eq('user_id', A.id);
    assert.ok(move.error, 'user_id keisti draudžiama');
    const del = await a.from('profiles').delete().eq('user_id', A.id).select();
    assert.ok(del.error || del.data.length === 0, 'trinti draudžiama');
    const still = await a.from('profiles').select('user_id');
    assert.equal(still.data.length, 1);
  });

  it('a person can change their own profile and the change shows up', async () => {
    const upd = await a.from('profiles').update({ height_cm: 176 }).eq('user_id', A.id).select();
    assert.equal(upd.error, null);
    assert.equal(upd.data[0].height_cm, 176);
    const back = await a.from('profiles').update({ height_cm: 175 }).eq('user_id', A.id);
    assert.equal(back.error, null);
  });
});
