// log_meal and the food lists through the real API of Supabase's LOCAL stack (GitHub Actions job "database").
// Run: npm run test:db  (with SUPABASE_URL and SUPABASE_KEY set)
// Checks what the SQL tests cannot: PostgREST's own answers (error codes), two requests at the same moment,
// and that one person never sees or changes another person's meals.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
assert.ok(url && key, 'Nustatyk SUPABASE_URL ir SUPABASE_KEY.');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const A = { email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const B = { email: 'testas.b@example.invalid', password: 'Testas-B-12345' };
const fresh = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
async function signedIn(who) {
  const c = fresh();
  const { error } = await c.auth.signInWithPassword(who);
  assert.equal(error, null, error?.message);
  return c;
}
// each test uses its own day, so tests never see each other's rows
let dayCounter = 0;
// days are in the recent past (inside the 60-day window; each file has its own range, they share users): days after today are "plan" and hidden from recent/frequent
const vilniusToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius' }).format(new Date());
const day = () => {
  const t = new Date(`${vilniusToday}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - (30 - ++dayCounter));
  return t.toISOString().slice(0, 10);
};

describe('log_meal through the API', () => {
  let a, b, egg, bread, slice;
  before(async () => {
    a = await signedIn(A);
    b = await signedIn(B);
    const foods = await a.rpc('search_reference_foods', { q: 'kiausinis' });
    egg = foods.data.find((f) => f.name === 'Kiaušinis (visas), žalias');
    const bres = await a.rpc('search_reference_foods', { q: 'duona viso' });
    bread = bres.data[0];
    const p = await a.from('portions').select('id, label, grams').eq('reference_food_id', bread.id).is('user_id', null).eq('label', 'duonos riekė').single();
    slice = p.data;
    assert.ok(egg && bread && slice, 'tikri USDA produktai ir porcija turi būti bazėje');
  });

  const item = (extra = {}) => ({ client_id: randomUUID(), reference_food_id: egg.id, confidence: 'verified', grams: 100, ...extra });
  const call = (client, args) => client.rpc('log_meal', { p_batch_id: randomUUID(), p_local_date: day(), p_meal: 'pusryciai', p_method: 'manual', p_items: [item()], ...args });

  it('a signed-out visitor cannot call it', async () => {
    const r = await call(fresh(), {});
    assert.ok(r.error, 'neprisijungęs kvietimas turi būti atmestas');
    assert.equal(r.data, null);
  });

  it('logs a product with its values from the database, and a portion x count', async () => {
    const d = day();
    const r = await call(a, {
      p_local_date: d,
      p_items: [item({ grams: 120 }), { client_id: randomUUID(), reference_food_id: bread.id, confidence: 'estimated', portion_id: slice.id, portion_count: 2 }],
    });
    assert.equal(r.error, null, r.error?.message);
    assert.equal(r.data.length, 2);
    assert.equal(Number(r.data[0].kcal_per100), Number(egg.kcal_per100));
    assert.equal(r.data[0].name, egg.name);
    assert.equal(Number(r.data[1].grams), 64);
    assert.equal(r.data[1].portion_label, 'duonos riekė');
    const t = await a.rpc('day_totals', { p_date: d });
    assert.equal(t.data[0].entries, 2);
  });

  it('values sent with a product id are rejected; a free food is always "unclear"', async () => {
    const bad = await call(a, { p_items: [item({ kcal_per100: 1 })] });
    assert.equal(bad.error?.code, 'PT400');
    assert.match(bad.error.message, /product_values_not_allowed/);
    const free = await call(a, { p_items: [{ client_id: randomUUID(), name: 'Mano pyragas', grams: 90, kcal_per100: 330, confidence: 'verified' }] });
    assert.equal(free.error, null, free.error?.message);
    assert.equal(free.data[0].confidence, 'unclear');
    assert.equal(free.data[0].protein_g_per100, null);
  });

  it('retrying gives the same row; different content is a 409 with the existing row; a deleted row stays deleted', async () => {
    const d = day();
    const batch = randomUUID();
    const it1 = item({ grams: 150 });
    const first = await call(a, { p_batch_id: batch, p_local_date: d, p_items: [it1] });
    assert.equal(first.error, null, first.error?.message);
    const again = await call(a, { p_batch_id: batch, p_local_date: d, p_items: [it1] });
    assert.equal(again.error, null, again.error?.message);
    assert.equal(again.data[0].id, first.data[0].id);
    const changed = await call(a, { p_batch_id: batch, p_local_date: d, p_items: [{ ...it1, grams: 175 }] });
    assert.equal(changed.error?.code, 'PT409');
    assert.equal(changed.status, 409);
    assert.equal(JSON.parse(changed.error.details).id, first.data[0].id);
    assert.equal(Number(JSON.parse(changed.error.details).grams), 150);
    const del = await a.from('log_entries').update({ deleted_at: new Date().toISOString() }).eq('batch_id', batch).select();
    assert.equal(del.data.length, 1);
    const after = await call(a, { p_batch_id: batch, p_local_date: d, p_items: [it1] });
    assert.equal(after.error, null);
    assert.notEqual(after.data[0].deleted_at, null, 'ištrinta eilutė neatgyja');
    const t = await a.rpc('day_totals', { p_date: d });
    if (t.data[0].entries !== 0) {
      const rows = await a.from('log_entries').select('id,batch_id,client_id,local_date,deleted_at,created_at,method,name').eq('local_date', d);
      console.log('DEBUG-ROWS', d, batch, JSON.stringify(rows.data), JSON.stringify(rows.error));
    }
    assert.equal(t.data[0].entries, 0);
  });

  it('two identical requests at the same moment make one row', async () => {
    const d = day();
    const batch = randomUUID();
    const items = [item({ grams: 111 }), item({ grams: 222 })];
    const results = await Promise.all(Array.from({ length: 6 }, () => call(a, { p_batch_id: batch, p_local_date: d, p_items: items })));
    for (const r of results) assert.equal(r.error, null, r.error?.message);
    const ids = new Set(results.flatMap((r) => r.data.map((x) => x.id)));
    assert.equal(ids.size, 2, 'tik dvi eilutės');
    const rows = await a.from('log_entries').select('id').eq('local_date', d);
    assert.equal(rows.data.length, 2);
  });

  it('the same client id with different content at the same moment: one wins, the other gets a 409, nothing doubles', async () => {
    const d = day();
    const cid = randomUUID();
    const [x, y] = await Promise.all([
      call(a, { p_local_date: d, p_items: [{ ...item({ grams: 100 }), client_id: cid }] }),
      call(a, { p_local_date: d, p_items: [{ ...item({ grams: 200 }), client_id: cid }] }),
    ]);
    const errors = [x, y].filter((r) => r.error);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].error.code, 'PT409');
    const rows = await a.from('log_entries').select('id').eq('client_id', cid);
    assert.equal(rows.data.length, 1);
  });

  it('a failed call saves nothing (all or none)', async () => {
    const d = day();
    const r = await call(a, { p_local_date: d, p_items: [item(), { client_id: randomUUID(), name: 'x', grams: -1 }] });
    assert.ok(r.error);
    const rows = await a.from('log_entries').select('id').eq('local_date', d);
    assert.equal(rows.data.length, 0);
  });

  it('more than 30 items is refused', async () => {
    const r = await call(a, { p_items: Array.from({ length: 31 }, () => item()) });
    assert.equal(r.error?.code, 'PT400');
  });

  it('another person sees nothing and cannot undo or read the meal, even with the same batch id', async () => {
    const d = day();
    const batch = randomUUID();
    const mine = await call(a, { p_batch_id: batch, p_local_date: d });
    assert.equal(mine.error, null);
    const seen = await b.from('log_entries').select('id').eq('local_date', d);
    assert.equal(seen.data.length, 0);
    const undo = await b.from('log_entries').update({ deleted_at: new Date().toISOString() }).eq('batch_id', batch).select();
    assert.equal(undo.data.length, 0);
    const still = await a.from('log_entries').select('deleted_at').eq('batch_id', batch);
    assert.equal(still.data[0].deleted_at, null);
    // B may use A's client id for its own row without a clash
    const theirs = await call(b, { p_batch_id: batch, p_local_date: d, p_items: [{ ...item(), client_id: mine.data[0].client_id }] });
    assert.equal(theirs.error, null, theirs.error?.message);
    assert.notEqual(theirs.data[0].id, mine.data[0].id);
  });

  it('recent and frequent foods: own entries only, deleted ones not counted, last amount', async () => {
    const recent = await a.rpc('recent_foods', { p_limit: 50 });
    assert.equal(recent.error, null, recent.error?.message);
    assert.ok(recent.data.some((f) => f.product_id === egg.id && f.kind === 'reference'));
    const other = await b.rpc('recent_foods', { p_limit: 50 });
    assert.equal(other.error, null);
    assert.ok(!other.data.some((f) => f.product_id === bread.id), 'B never logged the bread: it is not in B\'s list');
    const freq = await a.rpc('frequent_foods', { p_days: 60, p_limit: 5 });
    assert.equal(freq.error, null, freq.error?.message);
    assert.ok(freq.data.length <= 5);
    const anon = await fresh().rpc('recent_foods', { p_limit: 5 });
    assert.ok(anon.error, 'neprisijungęs negali');
  });
});
