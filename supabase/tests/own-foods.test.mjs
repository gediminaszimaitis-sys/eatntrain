// B-2: two people, own foods. What the photo function reads for the AI (supabase/functions/photo-log/load-foods.ts, called with the
// PERSON'S own sign-in) and what log_meal accepts. Through the real API of Supabase's LOCAL stack (GitHub Actions job "database").
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';

import { createClient } from '@supabase/supabase-js';

import { loadFoodsWith } from '../functions/photo-log/load-foods.ts';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
assert.ok(url && key, 'Nustatyk SUPABASE_URL ir SUPABASE_KEY.');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const A = { email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const B = { email: 'testas.b@example.invalid', password: 'Testas-B-12345' };
async function signedIn(who) {
  const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword(who);
  assert.equal(error, null, error?.message);
  return { c, id: data.user.id };
}

describe('own foods for the AI list and for logging, two people', () => {
  let a, b;
  const tag = randomUUID().slice(0, 8);
  const names = { live: `Savas A ${tag}`, gone: `Ištrintas A ${tag}`, b: `Savas B ${tag}` };
  const ids = {};
  before(async () => {
    a = await signedIn(A);
    b = await signedIn(B);
    for (const [k, who, name] of [['live', a, names.live], ['gone', a, names.gone], ['b', b, names.b]]) {
      const r = await who.c.from('foods').insert({ name, kcal_per100: 100, value_origin: 'manual' }).select('id').single();
      assert.equal(r.error, null, r.error?.message);
      ids[k] = r.data.id;
    }
    const d = await a.c.from('foods').update({ deleted_at: new Date().toISOString() }).eq('id', ids.gone);
    assert.equal(d.error, null, d.error?.message);
  });

  it('A gets only A\'s own, not deleted foods; B\'s food and the deleted one never reach the list', async () => {
    const list = await loadFoodsWith(a.c, [], a.id, true);
    const mine = list.filter((f) => f.own).map((f) => f.name);
    assert.ok(mine.includes(names.live));
    assert.ok(!mine.includes(names.gone), 'a deleted food is not listed');
    assert.ok(!mine.includes(names.b), 'another person\'s food is not listed');
  });

  it('B asking for A\'s id with B\'s own sign-in still gets nothing of A\'s (row level security)', async () => {
    const list = await loadFoodsWith(b.c, [], a.id, true);
    assert.deepEqual(list, []);
    const own = (await loadFoodsWith(b.c, [], b.id, true)).filter((f) => f.own).map((f) => f.name);
    assert.ok(own.includes(names.b), 'B gets its own food');
    assert.ok(!own.includes(names.live) && !own.includes(names.gone), 'and none of A\'s');
  });

  it('without the flag nothing of the own foods is read at all', async () => {
    const list = await loadFoodsWith(a.c, [], a.id, false);
    assert.deepEqual(list, []);
  });

  it('B cannot log A\'s food; A cannot log the deleted one; A can log its own, and the entry carries the food id', async () => {
    const item = (food_id) => [{ client_id: randomUUID(), food_id, confidence: 'estimated', grams: 100 }];
    const rb = await b.c.rpc('log_meal', { p_batch_id: randomUUID(), p_local_date: '2090-01-01', p_meal: 'pietus', p_method: 'manual', p_items: item(ids.live) });
    assert.ok(rb.error, 'B must not log A\'s food');
    assert.equal(rb.error.code, 'PT404');
    const rg = await a.c.rpc('log_meal', { p_batch_id: randomUUID(), p_local_date: '2090-01-01', p_meal: 'pietus', p_method: 'manual', p_items: item(ids.gone) });
    assert.equal(rg.error?.code, 'PT404');
    const ra = await a.c.rpc('log_meal', { p_batch_id: randomUUID(), p_local_date: '2090-01-01', p_meal: 'pietus', p_method: 'manual', p_items: item(ids.live) });
    assert.equal(ra.error, null, ra.error?.message);
    assert.equal(ra.data[0].food_id, ids.live);
    assert.equal(ra.data[0].name, names.live);
    assert.equal(ra.data[0].confidence, 'estimated');
  });
});
