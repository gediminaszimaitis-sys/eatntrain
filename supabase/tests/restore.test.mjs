// After a backup was restored into an empty database (GitHub Actions job "database"): the people, their login,
// and the data attached to the right person are all there. Run: node --test supabase/tests/restore.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
assert.ok(url && key, 'Nustatyk SUPABASE_URL ir SUPABASE_KEY.');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const A = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const B = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'testas.b@example.invalid', password: 'Testas-B-12345' };

async function signedIn(who) {
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email: who.email, password: who.password });
  assert.equal(error, null, `prisijungimas ${who.email}: ${error?.message}`);
  assert.equal(data.user.id, who.id, 'the person must have the same id as before the backup');
  return client;
}

const one = (data) => (Array.isArray(data) ? data[0] : data);

describe('after the restore', () => {
  it('each person logs in with the old password and has the same id', async () => {
    await signedIn(A);
    await signedIn(B);
  });

  it('the diary is attached to the right person and the day sums are as before', async () => {
    const a = await signedIn(A);
    const entries = (await a.from('log_entries').select('user_id, name')).data;
    assert.ok(entries.length > 0);
    assert.ok(entries.every((e) => e.user_id === A.id), 'A sees only own entries');

    const day = one((await a.rpc('day_totals', { p_date: '2027-05-10' })).data);
    assert.equal(day.entries, 2); // the third (deleted) entry is not counted
    assert.equal(day.kcal, 702); // 650 known without grams + 100 g x 52 per 100 g
    assert.equal(day.kcal_known, 2);
    assert.equal(day.protein_g, 0.3);
    assert.equal(day.protein_g_known, 1);
    assert.equal(day.fat_g, null);
    assert.equal(day.fat_g_known, 0);

    const b = await signedIn(B);
    const bDay = one((await b.rpc('day_totals', { p_date: '2027-05-10' })).data);
    assert.equal(bDay.entries, 1);
    assert.equal(bDay.kcal, 100); // 250 g x 40 per 100 g
    assert.equal(bDay.protein_g, null);
    const bEntries = (await b.from('log_entries').select('user_id')).data;
    assert.ok(bEntries.every((e) => e.user_id === B.id), 'B sees only own entries');
  });

  it('an old entry comes back with the value it had, not recalculated', async () => {
    const a = await signedIn(A);
    // the backup test made this entry "old": stored 111.111 kcal although 100 g x 40 per 100 g would give 40
    const { data } = await a.from('log_entries').select('kcal, kcal_per100, grams').eq('id', 'a1000000-0000-4000-8000-000000000004').single();
    assert.equal(data.kcal, 111.111);
    assert.equal(data.kcal_per100, 40);
    assert.equal(data.grams, 100);
    const day = one((await a.rpc('day_totals', { p_date: '2027-05-11' })).data);
    assert.equal(day.kcal, 111.111);
  });

  it('small amounts, recipes and shared foods are back with their exact values', async () => {
    const a = await signedIn(A);
    const entry = (await a.from('log_entries').select('salt_g, kcal, extra_per100, recipe_id').eq('id', 'a1000000-0000-4000-8000-000000000005').single()).data;
    assert.equal(entry.salt_g, 0.16); // 400 g x 0.04 per 100 g
    assert.equal(entry.kcal, 320);
    assert.deepEqual(entry.extra_per100, { vitamin_c_mg: 3.5 });
    assert.equal(entry.recipe_id, 'a4000000-0000-4000-8000-000000000001');
    const items = (await a.from('recipe_items').select('grams, deleted_at').eq('recipe_id', entry.recipe_id)).data;
    assert.equal(items.length, 3);
    assert.equal(items.filter((i) => i.deleted_at !== null).length, 1);
    const ref = (await a.from('reference_foods').select('salt_g_per100, license').eq('id', '11111111-0000-4000-8000-000000000001').single()).data;
    assert.equal(ref.salt_g_per100, 0.004);
    assert.equal(ref.license, 'CC0 1.0');
    const off = (await a.from('off_foods').select('salt_g_per100, license, barcode').eq('barcode', '4770000000017').single()).data;
    assert.equal(off.salt_g_per100, 0.13);
    assert.equal(off.license, 'ODbL 1.0');
    // the person's own portion and the fictional shared one (the real shared USDA portions are there too)
    const portions = (await a.from('portions').select('label')).data.map((p) => p.label);
    assert.ok(portions.includes('1 puodelis') && portions.includes('1 vidutinis obuolys'));
    assert.ok(portions.includes('duonos riekė'), 'shared USDA portions are back');
  });

  it('the foods and profiles are attached to the right person too', async () => {
    const a = await signedIn(A);
    const foods = (await a.from('foods').select('user_id, name').like('name', 'Testinis jogurtas%')).data;
    assert.equal(foods.length, 1);
    assert.equal(foods[0].user_id, A.id);
    const profile = (await a.from('profiles').select('user_id, height_cm')).data;
    assert.equal(profile.length, 1);
    assert.equal(profile[0].user_id, A.id);
  });
});
