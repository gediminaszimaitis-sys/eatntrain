// 1.3 PR B through the real API of Supabase's LOCAL stack: who may write off_foods, log_meal with off_food_id, and the request limit
// (the same calls and parameter names the Edge Function barcode-lookup will use). The service key is only ever used against the local stack.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_KEY ?? process.env.SERVICE_ROLE_KEY ?? process.env.SECRET_KEY;
assert.ok(url && key && serviceKey, 'Nustatyk SUPABASE_URL, SUPABASE_KEY ir vietinį tarnybos raktą.');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const A = { email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const B = { email: 'testas.b@example.invalid', password: 'Testas-B-12345' };
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
async function signedIn(who) {
  const c = createClient(url, key, opts);
  const { data, error } = await c.auth.signInWithPassword(who);
  assert.equal(error, null, error?.message);
  return { c, id: data.user.id };
}

describe('Open Food Facts rows and the diary, through the API', () => {
  const server = createClient(url, serviceKey, opts);
  const anon = createClient(url, key, opts);
  // a code that is valid for the database (6-14 digits) and unique to this run
  const code = `47799${String(Date.now()).slice(-8)}`;
  const row = (over = {}) => ({
    barcode: code, name: 'Bandomasis jogurtas (OFF)', kcal_per100: 61, protein_g_per100: 3.5, fat_g_per100: 3, carbs_g_per100: 4.7, salt_g_per100: 0.1,
    license: 'ODbL 1.0', source_url: `https://world.openfoodfacts.org/product/${code}`, source_version: 'api 3.6', import_batch: randomUUID(), ...over,
  });
  let a, b, offId;
  before(async () => {
    a = await signedIn(A);
    b = await signedIn(B);
  });
  const log = (who, item, extra = {}) =>
    who.c.rpc('log_meal', { p_batch_id: randomUUID(), p_local_date: '2026-08-02', p_meal: 'pietus', p_method: 'barcode', p_items: [item], ...extra });

  it('only the server writes off_foods; people and visitors cannot', async () => {
    const made = await server.from('off_foods').upsert(row(), { onConflict: 'barcode' }).select('id').single();
    assert.equal(made.error, null, made.error?.message);
    offId = made.data.id;
    assert.equal((await a.c.from('off_foods').select('id').eq('id', offId)).data.length, 1, 'a signed-in person can read it');
    assert.ok((await a.c.from('off_foods').insert(row({ barcode: `${code}1`.slice(0, 14) }))).error, 'a person cannot insert');
    const upd = await a.c.from('off_foods').update({ name: 'hacked' }).eq('id', offId).select();
    assert.ok(upd.error || upd.data.length === 0, 'a person cannot update');
    const del = await a.c.from('off_foods').delete().eq('id', offId).select();
    assert.ok(del.error || del.data.length === 0, 'a person cannot delete');
    assert.ok((await anon.from('off_foods').select('id')).error, 'a visitor cannot even read');
    assert.ok((await server.from('off_foods').delete().eq('id', offId)).error, 'not even the server deletes');
    assert.equal((await server.from('off_foods').select('name').eq('id', offId).single()).data.name, 'Bandomasis jogurtas (OFF)');
  });

  it('log_meal copies name and values from the row, caps the claim, and refuses values that come with the id', async () => {
    const id = randomUUID();
    const r = await log(a, { client_id: id, off_food_id: offId, confidence: 'verified', grams: 200 });
    assert.equal(r.error, null, r.error?.message);
    const e = r.data[0];
    assert.equal(e.off_food_id, offId);
    assert.equal(e.name, 'Bandomasis jogurtas (OFF)');
    assert.equal(Number(e.kcal_per100), 61);
    assert.equal(e.fiber_g_per100, null);
    assert.equal(e.confidence, 'estimated');
    assert.ok(Math.abs(Number(e.kcal) - 122) < 0.01);
    for (const extra of [{ kcal_per100: 1 }, { name: 'Kitas' }]) {
      const bad = await log(a, { client_id: randomUUID(), off_food_id: offId, confidence: 'estimated', grams: 100, ...extra });
      assert.ok(bad.error, 'values sent with the id are refused');
    }
    assert.ok((await log(a, { client_id: randomUUID(), off_food_id: randomUUID(), confidence: 'estimated', grams: 100 })).error, 'an unknown id is not found');
  });

  it('the same client_id after the OFF copy was refreshed is the same entry; another person has their own', async () => {
    const id = randomUUID();
    const batch = randomUUID();
    const send = (who) => who.c.rpc('log_meal', { p_batch_id: batch, p_local_date: '2026-08-02', p_meal: 'pietus', p_method: 'barcode', p_items: [{ client_id: id, off_food_id: offId, confidence: 'estimated', grams: 100 }] });
    const first = await send(a);
    assert.equal(first.error, null, first.error?.message);
    const up = await server.from('off_foods').update({ name: 'Naujas pavadinimas', kcal_per100: 99, imported_at: new Date().toISOString() }).eq('id', offId);
    assert.equal(up.error, null, up.error?.message);
    const again = await send(a);
    assert.equal(again.error, null, again.error?.message);
    assert.equal(again.data[0].id, first.data[0].id);
    assert.equal(Number(again.data[0].kcal_per100), 61, 'the entry keeps the values of its time');
    const mine = await send(b);
    assert.equal(mine.error, null, mine.error?.message);
    assert.notEqual(mine.data[0].id, first.data[0].id);
    assert.equal(Number(mine.data[0].kcal_per100), 99, 'a new entry gets the refreshed copy');
    await server.from('off_foods').update({ name: 'Bandomasis jogurtas (OFF)', kcal_per100: 61 }).eq('id', offId);
  });

  it('the request limit: only the server may call it; the same code at once is "repeat"; a person limit; bad settings are refused', async () => {
    const args = (user, barcode, over = {}) => ({ p_user: user, p_barcode: barcode, p_global_per_min: 10, p_user_per_min: 14, p_repeat_seconds: 5, ...over });
    assert.ok((await a.c.rpc('off_take_slot', args(a.id, code))).error, 'a signed-in person cannot call it');
    assert.ok((await anon.rpc('off_take_slot', args(a.id, code))).error, 'a visitor cannot call it');
    assert.ok((await a.c.from('off_calls').select('*')).error, 'the limit table is closed to people');
    const first = await server.rpc('off_take_slot', args(b.id, `${code}`.slice(0, 13) + '7'));
    assert.equal(first.error, null, first.error?.message);
    assert.equal(first.data.ok, true);
    const rep = await server.rpc('off_take_slot', args(b.id, `${code}`.slice(0, 13) + '7'));
    assert.equal(rep.data.ok, false);
    assert.equal(rep.data.reason, 'repeat');
    assert.ok(rep.data.retry_after >= 1);
    assert.ok((await server.rpc('off_take_slot', args(b.id, code, { p_global_per_min: 15 }))).error, 'above 14 is refused');
  });
});
