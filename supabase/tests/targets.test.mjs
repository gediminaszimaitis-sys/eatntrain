// The daily targets through the real API of Supabase's LOCAL stack (GitHub Actions job "database"), with the SAME data code the
// app uses (src/data/targets.ts). Run: npm run test:db (SUPABASE_URL and SUPABASE_KEY set). Only against a local stack.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

import { createTargetsApi, TargetsError } from '../../src/data/targets.ts';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
assert.ok(url && key, 'Nustatyk SUPABASE_URL ir SUPABASE_KEY.');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const A = { email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const B = { email: 'testas.b@example.invalid', password: 'Testas-B-12345' };
async function signedIn(who) {
  const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword(who);
  assert.equal(error, null, error?.message);
  return c;
}
const userId = (c) => async () => (await c.auth.getSession()).data.session?.user.id ?? null;

describe('daily targets through the real API', () => {
  let a, b, api, apiB;
  before(async () => {
    a = await signedIn(A);
    b = await signedIn(B);
    api = createTargetsApi(a, userId(a));
    apiB = createTargetsApi(b, userId(b));
  });

  it('the seeded target applies, fat/carbs/water are carried over to a new one, earlier days keep the old target', async () => {
    const before = await api.forDay('2090-01-01');
    assert.equal(before?.kcal, 2300);
    assert.equal(before?.proteinG, 150);
    const saved = await api.save({ kcal: 2100, proteinG: 140.5 }, '2090-06-01');
    assert.equal(saved.validFrom, '2090-06-01');
    assert.equal(saved.kcal, 2100);
    assert.equal(saved.proteinG, 140.5);
    assert.equal(saved.fatG, 75, 'fat is carried over');
    assert.equal(saved.carbsG, 250, 'carbs are carried over');
    assert.equal(saved.waterMl, 2000, 'water is carried over');
    assert.equal((await api.forDay('2090-05-31'))?.kcal, 2300, 'the day before keeps the old target');
    assert.equal((await api.forDay('2090-06-01'))?.kcal, 2100);
    assert.equal((await api.forDay('2090-12-31'))?.kcal, 2100, 'a later day without its own row follows the latest one');
  });

  it('the same day again updates that row (no "permission denied", no second row)', async () => {
    const again = await api.save({ kcal: 2000, proteinG: null }, '2090-06-01');
    assert.equal(again.kcal, 2000);
    assert.equal(again.proteinG, null, 'an emptied protein target is null, not 0');
    assert.equal(again.fatG, 75, 'untouched columns stay');
    const { data } = await a.from('targets').select('id').eq('valid_from', '2090-06-01');
    assert.equal(data.length, 1);
  });

  it('two taps at the same time: both succeed, one row', async () => {
    const results = await Promise.allSettled([
      api.save({ kcal: 1800, proteinG: 120 }, '2090-07-01'),
      api.save({ kcal: 1800, proteinG: 120 }, '2090-07-01'),
      api.save({ kcal: 1800, proteinG: 120 }, '2090-07-01'),
    ]);
    for (const r of results) assert.equal(r.status, 'fulfilled', r.status === 'rejected' ? String(r.reason) : '');
    const { data } = await a.from('targets').select('id, kcal').eq('valid_from', '2090-07-01');
    assert.equal(data.length, 1);
    assert.equal(data[0].kcal, 1800);
  });

  it('the person cannot write for someone else, and sees only their own targets', async () => {
    const other = (await b.auth.getSession()).data.session.user.id;
    const ins = await a.from('targets').insert({ user_id: other, valid_from: '2090-08-01', kcal: 1000 });
    assert.ok(ins.error, 'RLS must refuse a row for another user');
    const seenByB = await apiB.forDay('2090-12-31');
    assert.equal(seenByB?.kcal, 1900, 'B sees B\'s own (seeded) target only');
    const { data } = await b.from('targets').select('user_id');
    assert.ok(data.every((r) => r.user_id === other));
  });

  it('a value outside the database limits is refused, and a signed-out client fails clearly', async () => {
    await assert.rejects(api.save({ kcal: 20, proteinG: 100 }, '2090-09-01'), (e) => e instanceof TargetsError);
    const anon = createClient(url, key, { auth: { persistSession: false } });
    await assert.rejects(createTargetsApi(anon, async () => null).save({ kcal: 2000, proteinG: 100 }, '2090-10-01'), (e) => e instanceof TargetsError && e.kind === 'auth');
  });
});
