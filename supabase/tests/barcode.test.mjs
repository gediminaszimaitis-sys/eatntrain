// 1.3: barcodes on own foods, through the real API of Supabase's LOCAL stack and the app's own data code (src/data/own-foods.ts):
// one live product per code and person, a deleted product does not hold its code, and nobody sees another person's codes.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';

import { createClient } from '@supabase/supabase-js';

import { createOwnFoodsApi, OwnFoodsError } from '../../src/data/own-foods.ts';
import { emptyText, parseOwnFoodForm } from '../../src/domain/own-food.ts';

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
  return { c, id: data.user.id, api: createOwnFoodsApi(c, async () => data.user.id) };
}
const input = (name, barcode) => {
  const parsed = parseOwnFoodForm(name, '', { ...emptyText(), kcal: '50' });
  assert.ok(parsed.ok, 'bad test form');
  return { name, brand: null, values: parsed.values, origin: 'manual', form: null, tick: false, ...(barcode === undefined ? {} : { barcode }) };
};

describe('barcodes on own foods', () => {
  let a, b;
  // a code that is valid for the database (6-14 digits) and unique to this run
  const code = `59${String(Date.now()).slice(-11)}`;
  const tag = randomUUID().slice(0, 8);
  const one = randomUUID();
  const two = randomUUID();
  before(async () => {
    a = await signedIn(A);
    b = await signedIn(B);
  });

  it('a product can be saved with a code, and found by it', async () => {
    const f = await a.api.create(one, input(`Kodas pirmas ${tag}`, code));
    assert.equal(f.own.barcode, code);
    assert.equal((await a.api.findByBarcode(code))?.id, one);
  });
  it('the same code on a second live product of the same person is refused, with the first product named', async () => {
    await assert.rejects(a.api.create(two, input(`Kodas antras ${tag}`, code)), (e) => {
      assert.ok(e instanceof OwnFoodsError);
      assert.equal(e.kind, 'barcode-taken');
      assert.equal(e.holder?.id, one);
      return true;
    });
    // the product itself can still be saved, without the code
    const f = await a.api.create(two, input(`Kodas antras ${tag}`));
    assert.equal(f.own.barcode, null);
    await assert.rejects(a.api.setBarcode(two, code), (e) => e instanceof OwnFoodsError && e.kind === 'barcode-taken' && e.holder?.id === one);
  });
  it('another person has nothing of it: B finds nothing, and B may use the same code', async () => {
    assert.equal(await b.api.findByBarcode(code), null);
    const f = await b.api.create(randomUUID(), input(`Kodas B ${tag}`, code));
    assert.equal(f.own.barcode, code);
    assert.equal((await a.api.findByBarcode(code))?.id, one); // A still gets A's own
  });
  it('a deleted product does not hold its code; bringing it back after the code was given away is refused, or works without the code', async () => {
    await a.api.setDeleted(one, true);
    assert.equal(await a.api.findByBarcode(code), null);
    await a.api.setBarcode(two, code); // free now
    await assert.rejects(a.api.setDeleted(one, false), (e) => e instanceof OwnFoodsError && e.kind === 'barcode-taken' && e.holder?.id === two);
    const back = await a.api.setDeleted(one, false, { clearBarcode: true });
    assert.equal(back.own.deleted, false);
    assert.equal(back.own.barcode, null);
    assert.equal((await a.api.findByBarcode(code))?.id, two);
  });
  it('a code can be removed, and then the product is no longer found by it', async () => {
    const f = await a.api.setBarcode(two, null);
    assert.equal(f.own.barcode, null);
    assert.equal(await a.api.findByBarcode(code), null);
  });
  it('a code of the wrong shape is refused by the database', async () => {
    await assert.rejects(a.api.setBarcode(two, '12ab'), (e) => e instanceof OwnFoodsError);
  });
});
