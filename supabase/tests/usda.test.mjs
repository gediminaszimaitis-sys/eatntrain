// The USDA reference foods through the real API of Supabase's LOCAL stack (GitHub Actions job "database").
// Run: npm run test:db  (with SUPABASE_URL and SUPABASE_KEY set)
// Checks that what the migration put into the database equals the reviewed table data/usda/foods.csv, that a signed-in
// person can search and read it, and that nobody can change it through the API.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it, before } from 'node:test';

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
assert.ok(url && key, 'Nustatyk SUPABASE_URL ir SUPABASE_KEY.');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const A = { email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const BATCH = '5d1a0000-0000-4000-8000-000000000001';

const [head, ...lines] = readFileSync(new URL('../../data/usda/foods.csv', import.meta.url), 'utf8').trim().split('\n');
const cols = head.split(';');
const csv = lines.map((l) => Object.fromEntries(l.split(';').map((v, i) => [cols[i], v])));
const toNum = (s) => (s === '' ? null : Number(s));

describe('USDA reference foods', () => {
  let a;
  let rows;
  before(async () => {
    a = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await a.auth.signInWithPassword(A);
    assert.equal(error, null, error?.message);
    const r = await a.from('reference_foods').select('*').eq('import_batch', BATCH).limit(1000);
    assert.equal(r.error, null, r.error?.message);
    rows = r.data;
  });

  it('every row of the reviewed table is in the database with exactly the same values (unknown is null, not 0)', () => {
    assert.equal(rows.length, csv.length);
    const bySource = new Map(rows.map((r) => [r.source_id, r]));
    for (const c of csv) {
      const r = bySource.get(c.fdc_id);
      assert.ok(r, `missing ${c.fdc_id} ${c.lt_name}`);
      assert.equal(r.name, c.lt_name);
      assert.equal(r.name_en, c.usda_description);
      const expected = {
        kcal_per100: c.kcal, protein_g_per100: c.protein_g, fat_g_per100: c.fat_g, carbs_g_per100: c.carbs_g_eu,
        fiber_g_per100: c.fiber_g, sugar_g_per100: c.sugar_g, sat_fat_g_per100: c.sat_fat_g, salt_g_per100: c.salt_g,
        carbs_by_difference_g_per100: c.carbs_by_difference_g,
      };
      for (const [column, raw] of Object.entries(expected)) {
        assert.equal(r[column] === null ? null : Number(r[column]), toNum(raw), `${c.fdc_id} ${c.lt_name}: ${column}`);
      }
      assert.deepEqual(r.extra_nutrients, c.sodium_mg === '' ? {} : { sodium_mg: Number(c.sodium_mg) });
      assert.equal(r.source, 'usda');
      assert.equal(r.source_version, `${c.source} ${c.source_version}`);
      assert.equal(r.aliases, c.aliases.split('|').join(' '));
      assert.equal(r.doubtful, c.doubt.startsWith('Abejoju'));
      assert.match(r.license, /CC0/);
    }
  });

  it('a person can search without Lithuanian letters', async () => {
    const r = await a.rpc('search_reference_foods', { q: 'kiausinis' });
    assert.equal(r.error, null, r.error?.message);
    assert.ok(r.data.some((f) => f.name === 'Kiaušinis (visas), žalias'));
    const r2 = await a.rpc('search_reference_foods', { q: 'lasisa' });
    assert.ok(r2.data.some((f) => f.name.startsWith('Lašiša')));
  });

  it('the shared USDA portions equal the reviewed portions table, and are readable but not writable', async () => {
    const [phead, ...plines] = readFileSync(new URL('../../data/usda/portions.csv', import.meta.url), 'utf8').trim().split('\n');
    const pcols = phead.split(';');
    const csvPortions = plines.map((l) => Object.fromEntries(l.split(';').map((v, i) => [pcols[i], v])));
    const byId = new Map(rows.map((r) => [r.id, r.source_id]));
    const r = await a.from('portions').select('id, label, grams, user_id, reference_food_id').is('user_id', null).in('reference_food_id', rows.map((x) => x.id));
    assert.equal(r.error, null, r.error?.message);
    assert.equal(r.data.length, csvPortions.length);
    const got = new Map(r.data.map((p) => [`${byId.get(p.reference_food_id)}|${p.label}`, Number(p.grams)]));
    for (const c of csvPortions) assert.equal(got.get(`${c.fdc_id}|${c.label}`), Number(c.grams), `${c.fdc_id} ${c.label}`);
    const upd = await a.from('portions').update({ grams: 1 }).eq('id', r.data[0].id).select();
    assert.ok(upd.error || upd.data.length === 0, 'a shared portion must not be changeable');
    const ins = await a.from('portions').insert({ reference_food_id: r.data[0].reference_food_id, label: 'mano', grams: 5 });
    assert.ok(ins.error, 'nobody adds a shared portion through the API');
  });

  it('nobody can change the table through the API', async () => {
    const target = rows[0];
    const upd = await a.from('reference_foods').update({ name: 'hacked' }).eq('id', target.id).select();
    assert.ok(upd.error || upd.data.length === 0, 'update must not work');
    const del = await a.from('reference_foods').delete().eq('id', target.id).select();
    assert.ok(del.error || del.data.length === 0, 'delete must not work');
    const ins = await a.from('reference_foods').insert({ source_id: 'x', name: 'x', license: 'x', source_url: 'x', source_version: 'x', import_batch: BATCH });
    assert.ok(ins.error, 'insert must not work');
    const again = await a.from('reference_foods').select('name').eq('id', target.id).single();
    assert.equal(again.data.name, target.name);
  });

  it('not signed in: nothing can be read', async () => {
    const anon = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const r = await anon.from('reference_foods').select('id').limit(1);
    assert.ok(r.error || r.data.length === 0);
    const s = await anon.rpc('search_reference_foods', { q: 'kiausinis' });
    assert.ok(s.error, 'search must need a signed-in person');
  });
});
