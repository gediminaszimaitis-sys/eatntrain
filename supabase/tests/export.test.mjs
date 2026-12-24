// "Atsisiųsti visus duomenis" (G7) through the real API of Supabase's LOCAL stack (GitHub Actions job "database"), with the SAME data code
// the app uses (src/data/export.ts): the person's file holds ONLY their own rows (row level security), whatever the other person has.
// Run: npm run test:db (SUPABASE_URL and SUPABASE_KEY set). Only against a local stack.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

import { createDiaryApi } from '../../src/data/diary.ts';
import { createExportApi } from '../../src/data/export.ts';
import { COPY_TABLES } from '../../src/domain/json-copy.ts';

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
const idOf = async (c) => (await c.auth.getSession()).data.session.user.id;

describe('the "all my data" file through the real API', () => {
  let a, b, idA, idB, egg, marker, weightMarker;
  before(async () => {
    a = await signedIn(A);
    b = await signedIn(B);
    idA = await idOf(a);
    idB = await idOf(b);
    const found = await a.rpc('search_reference_foods', { q: 'kiausinis', max_rows: 30 });
    assert.equal(found.error, null, found.error?.message);
    egg = found.data.find((f) => f.name === 'Kiaušinis (visas), žalias');
    assert.ok(egg, 'USDA kiaušinis turi būti bazėje');
    // a fresh entry of person A that only A may ever see
    marker = randomUUID();
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius' }).format(new Date());
    await createDiaryApi(a).logMeal({ batchId: randomUUID(), localDate: day, meal: 'pusryciai', items: [{ clientId: marker, referenceFoodId: egg.id, amount: { kind: 'grams', grams: 60 } }] });
    // and a weight that only A may ever see (82,4 kg = 82400 g)
    weightMarker = randomUUID();
    const w = await a.rpc('log_measurement', { p_client_id: weightMarker, p_kind: 'weight', p_amount: 82400 });
    assert.equal(w.error, null, w.error?.message);
  });

  it('A: every table is readable (the grants allow a full read), the file has the format and only A\'s rows', async () => {
    const { json, counts } = await createExportApi(a).build();
    const copy = JSON.parse(json);
    assert.equal(copy.format, 'eatntrain-json-copy-1');
    for (const t of COPY_TABLES) assert.ok(Array.isArray(copy[t]), `lentelė ${t}`);
    assert.deepEqual(copy.off_calls, []);
    assert.ok(copy.log_entries.some((e) => e.client_id === marker), 'A\'s naujas įrašas yra faile');
    for (const t of ['log_entries', 'foods', 'recipes', 'targets', 'ai_usage', 'measurements']) {
      for (const r of copy[t]) assert.equal(r.user_id, idA, `${t}: tik A eilutės`);
    }
    const weight = copy.measurements.find((m) => m.client_id === weightMarker);
    assert.ok(weight && weight.kind === 'weight' && weight.amount === 82400, 'A\'s svoris (gramais) yra faile');
    assert.deepEqual(copy.profiles.map((p) => p.user_id), [idA]);
    for (const p of copy.portions) assert.equal(p.user_id, idA, 'portions: tik A porcijos, jokių bendrų USDA porcijų');
    // the USDA food of the entry is in the map, with what a restore needs to find it again
    const ref = copy.reference_food_map.find((r) => r.id === egg.id);
    assert.ok(ref, 'USDA produktas žemėlapyje');
    assert.equal(typeof ref.source, 'string');
    assert.equal(typeof ref.source_id, 'string');
    for (const e of copy.log_entries.filter((x) => x.reference_food_id)) assert.ok(copy.reference_food_map.some((r) => r.id === e.reference_food_id), 'kiekvienas USDA ryšys turi žemėlapio eilutę');
    assert.equal(counts.log_entries, copy.log_entries.length);
    assert.equal(counts.off_calls, 0);
  });

  it('B never gets a single row of A (not the entry, not the person, not A\'s targets)', async () => {
    const { json } = await createExportApi(b).build();
    const copy = JSON.parse(json);
    assert.ok(!json.includes(marker), 'A\'s įrašo client_id B faile neturi būti');
    assert.ok(!json.includes(idA), 'A\'s id B faile neturi būti');
    assert.ok(!json.includes(weightMarker), 'A\'s svorio client_id B faile neturi būti');
    for (const t of ['log_entries', 'foods', 'recipes', 'targets', 'ai_usage', 'measurements']) {
      for (const r of copy[t]) assert.equal(r.user_id, idB, `${t}: tik B eilutės`);
    }
    assert.deepEqual(copy.profiles.map((p) => p.user_id), [idB]);
  });

  it('signed out: a clear "auth"-less failure or an empty file, never someone\'s data', async () => {
    const anonymous = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    let outcome;
    try {
      const { json } = await createExportApi(anonymous).build();
      outcome = JSON.parse(json);
    } catch (e) {
      outcome = e;
    }
    if (outcome instanceof Error) assert.ok(['auth', 'failed'].includes(outcome.kind), outcome.kind);
    else for (const t of COPY_TABLES) assert.equal(outcome[t].length, 0, `neprisijungus ${t} turi būti tuščia`);
  });
});
