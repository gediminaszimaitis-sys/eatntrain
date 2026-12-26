// The whole path of the diary screens through the real API of Supabase's LOCAL stack (GitHub Actions job "database"):
// search -> log -> Diena -> correct -> delete -> "Atšaukti", with the SAME data code the app uses (src/data/diary.ts).
// Run: npm run test:db  (with SUPABASE_URL and SUPABASE_KEY set). Node runs the TypeScript file as it is.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

import { createDiaryApi, DiaryError } from '../../src/data/diary.ts';
import { repeatAmount } from '../../src/domain/diary.ts';
import { addDays, expectCount, testToday } from './support/test-days.mjs';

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
let dayCounter = 0;
// days are in the recent past (inside the 60-day window; each file has its own range, they share users): days after today are "plan" and hidden from recent/frequent
// (TEST_TODAY=YYYY-MM-DD runs the file as if it were that day.)
const today = testToday();
const day = () => addDays(today, -(55 - ++dayCounter));

describe('the diary path through the real API', () => {
  let client, clientB, api, apiB, egg, portions;
  before(async () => {
    client = await signedIn(A);
    api = createDiaryApi(client);
    clientB = await signedIn(B);
    apiB = createDiaryApi(clientB);
    const found = await client.rpc('search_reference_foods', { q: 'kiausinis', max_rows: 30 });
    assert.equal(found.error, null, found.error?.message);
    egg = found.data.find((f) => f.name === 'Kiaušinis (visas), žalias');
    assert.ok(egg, 'USDA kiaušinis turi būti bazėje');
    portions = await api.portions(egg.id);
    assert.ok(portions.length >= 2, 'kiaušinio porcijos turi būti bazėje');
  });

  it('search -> log by portion -> Diena -> correct grams -> delete -> "Atšaukti"', async () => {
    const d = day();
    const m = portions.find((p) => p.label === 'kiaušinis, M dydis');
    assert.ok(m, 'porcija „kiaušinis, M dydis“');

    // log 2 medium eggs
    const [made] = await api.logMeal({ batchId: randomUUID(), localDate: d, meal: 'pusryciai', items: [{ clientId: randomUUID(), referenceFoodId: egg.id, amount: { kind: 'portion', portion: m, count: 2 } }] });
    assert.equal(made.grams, 100);
    assert.equal(made.portionLabel, 'kiaušinis, M dydis');
    assert.equal(made.portionCount, 2);
    assert.equal(made.confidence, 'verified');
    assert.equal(made.deleted, false);
    assert.ok(Math.abs(made.kcal - Number(egg.kcal_per100)) < 0.01, 'vertė paimta iš bazės (100 g)');

    // Diena
    let dayData = await api.day(d);
    await expectCount(client, d, dayData.entries.length, 1, 'Diena: entries');
    await expectCount(client, d, dayData.totals.entries, 1, 'Diena: totals.entries');
    assert.equal(dayData.totals.kcal.known, 1);
    assert.ok(dayData.totals.kcal.sum > 0);

    // correct grams by hand: the portion is dropped and the totals follow
    const before = dayData.totals.kcal.sum;
    const fixed = await api.updateEntry(made.id, { amount: { kind: 'grams', grams: 50 } });
    assert.equal(fixed.grams, 50);
    assert.equal(fixed.portionLabel, null);
    assert.equal(fixed.portionCount, null);
    dayData = await api.day(d);
    assert.ok(Math.abs(dayData.totals.kcal.sum - before / 2) < 0.01, 'sumos perskaičiuotos pagal naujus gramus');

    // the meal can be corrected too
    const moved = await api.updateEntry(made.id, { meal: 'pietus' });
    assert.equal(moved.meal, 'pietus');
    assert.equal(moved.grams, 50);

    // delete, and the day is empty
    const gone = await api.setDeleted(made.id, true);
    assert.equal(gone.deleted, true);
    dayData = await api.day(d);
    await expectCount(client, d, dayData.entries.length, 0, 'Diena: entries');
    await expectCount(client, d, dayData.totals.entries, 0, 'Diena: totals.entries');
    assert.equal(dayData.totals.kcal.sum, null, 'tuščia diena: sumos nėra (null), ne 0');

    // "Atšaukti"
    const back = await api.setDeleted(made.id, false);
    assert.equal(back.deleted, false);
    dayData = await api.day(d);
    await expectCount(client, d, dayData.entries.length, 1, 'Diena: entries');
  });

  it('recent and frequent foods give the last amount, and "+" repeats exactly that', async () => {
    const d = day();
    const m = portions.find((p) => p.label === 'kiaušinis, M dydis');
    await api.logMeal({ batchId: randomUUID(), localDate: d, meal: 'pietus', items: [{ clientId: randomUUID(), referenceFoodId: egg.id, amount: { kind: 'portion', portion: m, count: 3 } }] });
    const recent = (await api.recent(50)).find((f) => f.productId === egg.id);
    assert.ok(recent, 'kiaušinis tarp naujausių');
    assert.equal(recent.lastGrams, 150);
    assert.equal(recent.lastPortionLabel, 'kiaušinis, M dydis');
    assert.equal(recent.lastPortionCount, 3);
    const again = repeatAmount(recent, await api.portions(egg.id));
    assert.equal(again.kind, 'portion');
    assert.equal(again.count, 3);
    assert.ok((await api.frequent(50)).some((f) => f.productId === egg.id));
  });

  it('the same submit twice gives one entry; a different content is a conflict that carries the existing entry; deleted stays deleted', async () => {
    const d = day();
    const request = (grams, clientId, batchId) => ({ batchId, localDate: d, meal: 'vakariene', items: [{ clientId, referenceFoodId: egg.id, amount: { kind: 'grams', grams } }] });
    const cid = randomUUID();
    const batch = randomUUID();
    const [first] = await api.logMeal(request(80, cid, batch));
    const [second] = await api.logMeal(request(80, cid, batch));
    assert.equal(second.id, first.id);
    await expectCount(client, d, (await api.day(d)).entries.length, 1, 'Diena: entries');

    const err = await api.logMeal(request(90, cid, batch)).catch((e) => e);
    assert.ok(err instanceof DiaryError);
    assert.equal(err.kind, 'conflict');
    assert.equal(err.existing?.id, first.id);
    assert.equal(err.existing?.grams, 80);
    await expectCount(client, d, (await api.day(d)).entries.length, 1, 'antro įrašo nėra');

    await api.setDeleted(first.id, true);
    const [after] = await api.logMeal(request(80, cid, batch));
    assert.equal(after.id, first.id);
    assert.equal(after.deleted, true, 'ištrintas įrašas neatgyja');
    await expectCount(client, d, (await api.day(d)).entries.length, 0, 'Diena: entries');
  });

  it('another person sees nothing and cannot change or delete the entry', async () => {
    const d = day();
    const [mine] = await api.logMeal({ batchId: randomUUID(), localDate: d, meal: 'pusryciai', items: [{ clientId: randomUUID(), referenceFoodId: egg.id, amount: { kind: 'grams', grams: 40 } }] });
    await expectCount(clientB, d, (await apiB.day(d)).entries.length, 0, 'rows B sees');
    assert.equal(await apiB.entry(mine.id), null);
    await assert.rejects(apiB.updateEntry(mine.id, { amount: { kind: 'grams', grams: 1 } }));
    await assert.rejects(apiB.setDeleted(mine.id, true));
    const still = await api.entry(mine.id);
    assert.equal(still.grams, 40);
    assert.equal(still.deleted, false);
  });

  it('a dish: the dish columns are read; ONE request deletes all its parts and ONE brings back exactly those (a part deleted earlier stays deleted); another person cannot touch it', async () => {
    const d = day();
    const dishId = randomUUID();
    const dish = { dishId, dishName: 'Mano patiekalas' };
    const items = [10, 20, 30].map((g) => ({ clientId: randomUUID(), referenceFoodId: egg.id, amount: { kind: 'grams', grams: g }, ...dish }));
    const plain = { clientId: randomUUID(), referenceFoodId: egg.id, amount: { kind: 'grams', grams: 40 } };
    const made = await api.logMeal({ batchId: randomUUID(), localDate: d, meal: 'pietus', items: [...items, plain] });
    assert.deepEqual(made.map((e) => [e.dishId, e.dishName]), [[dishId, 'Mano patiekalas'], [dishId, 'Mano patiekalas'], [dishId, 'Mano patiekalas'], [null, null]]);
    // a part is deleted by itself first
    await api.setDeleted(made[2].id, true);
    const ref = { dishId, localDate: d, meal: 'pietus' };
    const gone = await api.deleteDish(ref);
    assert.equal(gone.count, 2, 'tik dar neištrintos dalys');
    assert.deepEqual((await api.day(d)).entries.map((e) => e.id), [made[3].id], 'liko tik paprastas įrašas');
    // another person's request changes nothing
    assert.equal((await apiB.deleteDish(ref)).count, 0);
    assert.equal(await apiB.restoreDish(ref, gone.deletedAt), 0);
    // "Atšaukti" brings back exactly the two parts deleted together
    assert.equal(await api.restoreDish(ref, gone.deletedAt), 2);
    assert.deepEqual((await api.day(d)).entries.map((e) => e.id).sort(), [made[0].id, made[1].id, made[3].id].sort());
    // doing it again changes nothing more
    assert.equal(await api.restoreDish(ref, gone.deletedAt), 0);
    assert.equal((await api.entry(made[2].id)).deleted, true, 'anksčiau ištrinta dalis negrįžta');
  });

  it('a signed-out visitor cannot read or write', async () => {
    const anon = createDiaryApi(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
    await assert.rejects(anon.logMeal({ batchId: randomUUID(), localDate: day(), meal: 'pietus', items: [{ clientId: randomUUID(), referenceFoodId: egg.id, amount: { kind: 'grams', grams: 10 } }] }));
    await assert.rejects(anon.recent());
  });
});
