// The food and diary model through the real API of Supabase's LOCAL stack (GitHub Actions job "database").
// Run: npm run test:db  (with SUPABASE_URL and SUPABASE_KEY set)
// It covers the whole way of a value: what is typed or imported -> src/domain -> API -> database -> back,
// and checks that the database and the app compute the same sums (supabase/tests/fixtures/day-totals.json).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';

import { createClient } from '@supabase/supabase-js';

import { dayTotals, entryTotals, NUTRIENT_KEYS, totalsAfterChange, UNKNOWN_VALUES } from '../../src/domain/entry-totals.ts';
import { parseNutrientInput } from '../../src/domain/nutrient-input.ts';

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const key = process.env.SUPABASE_KEY ?? process.env.PUBLISHABLE_KEY ?? process.env.ANON_KEY;
assert.ok(url && key, 'Nustatyk SUPABASE_URL ir SUPABASE_KEY.');
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, 'Šis testas leidžiamas tik prieš VIETINĘ Supabase.');

const fixture = JSON.parse(readFileSync(new URL('./fixtures/day-totals.json', import.meta.url), 'utf8'));
const changes = JSON.parse(readFileSync(new URL('./fixtures/totals-changes.json', import.meta.url), 'utf8'));

const A = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'testas.a@example.invalid', password: 'Testas-A-12345' };
const B = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'testas.b@example.invalid', password: 'Testas-B-12345' };

async function signedIn(who) {
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email: who.email, password: who.password });
  assert.equal(error, null, `prisijungimas ${who.email}: ${error?.message}`);
  return client;
}

/** Writes a value from a typed/imported field the way the app will: through the parser. */
const field = (raw, options = undefined) => {
  const r = parseNutrientInput(raw, options);
  assert.ok(r.ok, `field ${JSON.stringify(raw)} must parse`);
  return r.value;
};

const PER100_COLUMNS = {
  kcal: 'kcal_per100', protein_g: 'protein_g_per100', fat_g: 'fat_g_per100', carbs_g: 'carbs_g_per100',
  fiber_g: 'fiber_g_per100', sugar_g: 'sugar_g_per100', sat_fat_g: 'sat_fat_g_per100', salt_g: 'salt_g_per100',
};

const entryRow = (e, date) => {
  const row = {
    client_id: randomUUID(), local_date: date, meal: e.meal, name: e.name,
    confidence: 'verified', method: 'manual', grams: e.grams,
  };
  for (const k of NUTRIENT_KEYS) {
    row[PER100_COLUMNS[k]] = e.per100[k] ?? null;
    if (e.given[k] !== undefined) row[k] = e.given[k];
  }
  return row;
};

describe('the whole way of a value: typed or imported -> API -> database -> back', () => {
  let a;
  before(async () => { a = await signedIn(A); });

  it('an empty field becomes NULL, a typed 0 stays 0 (form)', async () => {
    const { data, error } = await a.from('foods').insert({
      name: `Forma ${randomUUID()}`,
      kcal_per100: field('', { decimals: 1 }), protein_g_per100: field('0'), fat_g_per100: field('  '),
      carbs_g_per100: field('12,5'), sugar_g_per100: field('0,0'), salt_g_per100: field('0,04'),
    }).select().single();
    assert.equal(error, null, error?.message);
    assert.equal(data.kcal_per100, null);
    assert.equal(data.fat_g_per100, null);
    assert.equal(data.fiber_g_per100, null);
    assert.equal(data.protein_g_per100, 0);
    assert.equal(data.sugar_g_per100, 0);
    assert.equal(data.carbs_g_per100, 12.5);
    assert.equal(data.salt_g_per100, 0.04); // small values keep their digits
    await a.from('foods').update({ deleted_at: new Date().toISOString() }).eq('id', data.id);
  });

  it('a missing value in an import record becomes NULL, a 0 stays 0 (import)', async () => {
    const record = { kcal: 250, protein: undefined, fat: null, sugar: 0, salt: '' };
    const { data, error } = await a.from('foods').insert({
      name: `Importas ${randomUUID()}`,
      kcal_per100: field(record.kcal), protein_g_per100: field(record.protein), fat_g_per100: field(record.fat),
      sugar_g_per100: field(record.sugar), salt_g_per100: field(record.salt),
    }).select().single();
    assert.equal(error, null, error?.message);
    assert.equal(data.kcal_per100, 250);
    assert.equal(data.protein_g_per100, null);
    assert.equal(data.fat_g_per100, null);
    assert.equal(data.sugar_g_per100, 0);
    assert.equal(data.salt_g_per100, null);
    await a.from('foods').update({ deleted_at: new Date().toISOString() }).eq('id', data.id);
  });

  it('negative or impossible values that get past the app are refused by the database', async () => {
    for (const bad of [{ kcal_per100: -1 }, { protein_g_per100: 150 }, { kcal_per100: 5000 }]) {
      const { error } = await a.from('foods').insert({ name: 'x', ...bad });
      assert.ok(error, `${JSON.stringify(bad)} must be refused`);
      assert.ok(['23514', '22003'].includes(error.code), `unexpected ${error.code}: ${error.message}`);
    }
    const { error } = await a.from('foods').insert({ name: 'x', extra_nutrients: { nezinomas_raktas: 1 } });
    assert.equal(error?.code, '23514');
  });
});

describe('sums: the database and the app agree', () => {
  let a;
  const rows = [];
  before(async () => {
    a = await signedIn(A);
    for (const e of fixture.entries) {
      const row = entryRow(e, fixture.date);
      const { data, error } = await a.from('log_entries').insert(row).select().single();
      assert.equal(error, null, error?.message);
      if (e.deleted) {
        const { error: delError } = await a.from('log_entries').update({ deleted_at: new Date().toISOString() }).eq('id', data.id);
        assert.equal(delError, null);
      }
      rows.push({ e, id: data.id, stored: data });
    }
  });
  after(async () => {
    for (const r of rows) await a.from('log_entries').update({ deleted_at: new Date().toISOString() }).eq('id', r.id);
  });

  it('every stored whole-portion value equals what the app computes', () => {
    for (const { e, stored } of rows) {
      const per100 = { ...UNKNOWN_VALUES, ...e.per100 };
      const given = { ...UNKNOWN_VALUES, ...e.given };
      const expected = entryTotals(per100, e.grams, given);
      for (const k of NUTRIENT_KEYS) {
        assert.equal(stored[k], expected[k], `${e.name}: ${k}`);
      }
    }
  });

  it('day_totals gives the sums, the known counts and NULL for what nobody knows', async () => {
    const { data, error } = await a.rpc('day_totals', { p_date: fixture.date });
    assert.equal(error, null, error?.message);
    const row = Array.isArray(data) ? data[0] : data;
    assert.equal(row.entries, fixture.expected.entries);
    for (const k of NUTRIENT_KEYS) {
      const expected = fixture.expected.values[k];
      assert.equal(row[k], expected.sum, `${k} sum`);
      assert.equal(row[`${k}_known`], expected.known, `${k} known`);
    }
    // the app's function on the same entries gives the same
    const ours = dayTotals(rows.map(({ e }) => ({
      deleted: e.deleted === true,
      totals: entryTotals({ ...UNKNOWN_VALUES, ...e.per100 }, e.grams, { ...UNKNOWN_VALUES, ...e.given }),
    })));
    assert.deepEqual(ours, fixture.expected);
  });

  it('"only 650 kcal known, no grams" is stored as such', () => {
    const r = rows.find((x) => x.e.name === 'Restorano pietūs').stored;
    assert.equal(r.kcal, 650);
    assert.equal(r.grams, null);
    assert.equal(r.protein_g, null);
  });
});

describe('what happens to the stored values when an entry is changed', () => {
  let a;
  const ids = [];
  before(async () => { a = await signedIn(A); });
  after(async () => {
    for (const id of ids) await a.from('log_entries').update({ deleted_at: new Date().toISOString() }).eq('id', id);
  });

  const COLUMNS = { ...PER100_COLUMNS };
  const columnsOf = (per100) => Object.fromEntries(Object.entries(per100).map(([k, v]) => [COLUMNS[k], v]));

  for (const c of changes.cases) {
    it(c.name, async () => {
      const row = {
        client_id: randomUUID(), local_date: '2027-07-01', meal: 'pietus', name: c.name.slice(0, 100),
        confidence: 'verified', method: 'manual', grams: c.insert.grams, ...columnsOf(c.insert.per100), ...(c.insert.totals ?? {}),
      };
      const inserted = await a.from('log_entries').insert(row).select().single();
      assert.equal(inserted.error, null, inserted.error?.message);
      ids.push(inserted.data.id);

      const patch = { ...columnsOf(c.update.per100 ?? {}), ...(c.update.totals ?? {}) };
      if ('grams' in c.update) patch.grams = c.update.grams;
      if ('note' in c.update) patch.note = c.update.note;
      const updated = await a.from('log_entries').update(patch).eq('id', inserted.data.id).select().single();
      assert.equal(updated.error, null, updated.error?.message);

      for (const [k, expected] of Object.entries(c.expect)) assert.equal(updated.data[k], expected, `${k}`);

      // the app's function gives the same on the same case
      const first = { grams: c.insert.grams, per100: { ...UNKNOWN_VALUES, ...c.insert.per100 }, totals: { ...UNKNOWN_VALUES, ...(c.insert.totals ?? {}) } };
      const stored = entryTotals(first.per100, first.grams, first.totals);
      const before = { ...first, totals: stored };
      const after = {
        grams: 'grams' in c.update ? c.update.grams : before.grams,
        per100: { ...before.per100, ...(c.update.per100 ?? {}) },
        totals: { ...before.totals, ...(c.update.totals ?? {}) },
      };
      const ours = totalsAfterChange(before, after);
      for (const k of NUTRIENT_KEYS) assert.equal(updated.data[k], ours[k], `database and app agree on ${k}`);
    });
  }
});

describe('days, time and repeated submits', () => {
  let a;
  const ids = [];
  before(async () => { a = await signedIn(A); });
  after(async () => {
    for (const id of ids) await a.from('log_entries').update({ deleted_at: new Date().toISOString() }).eq('id', id);
  });

  it('a 00:30 snack belongs to the chosen (previous) day; an entry without time is fine', async () => {
    const date = '2027-06-20';
    const { data, error } = await a.from('log_entries').insert({
      client_id: randomUUID(), local_date: date, eaten_at: '2027-06-21T00:30:00+03:00',
      meal: 'uzkandziai', name: 'Naktinis sumuštinis', confidence: 'estimated', method: 'manual', kcal: 300,
    }).select().single();
    assert.equal(error, null, error?.message);
    ids.push(data.id);
    assert.equal(data.local_date, date);
    assert.equal(new Date(data.eaten_at).toISOString(), '2027-06-20T21:30:00.000Z');
    const noTime = await a.from('log_entries').insert({
      client_id: randomUUID(), local_date: date, meal: 'pietus', name: 'Be laiko', confidence: 'unclear', method: 'manual',
    }).select().single();
    assert.equal(noTime.error, null, noTime.error?.message);
    ids.push(noTime.data.id);
    assert.equal(noTime.data.eaten_at, null);
    const day = (await a.rpc('day_totals', { p_date: date })).data;
    assert.equal((Array.isArray(day) ? day[0] : day).entries, 2);
    const next = (await a.rpc('day_totals', { p_date: '2027-06-21' })).data;
    assert.equal((Array.isArray(next) ? next[0] : next).entries, 0);
  });

  it('the same submit twice makes one row', async () => {
    const row = { client_id: randomUUID(), local_date: '2027-06-22', meal: 'pietus', name: 'Dukart', confidence: 'unclear', method: 'manual' };
    for (let i = 0; i < 2; i += 1) {
      const { error } = await a.from('log_entries').upsert(row, { onConflict: 'user_id,client_id', ignoreDuplicates: true });
      assert.equal(error, null, error?.message);
    }
    const { data } = await a.from('log_entries').select('id').eq('client_id', row.client_id);
    assert.equal(data.length, 1);
    ids.push(data[0].id);
    const plain = await a.from('log_entries').insert(row);
    assert.equal(plain.error?.code, '23505');
  });
});

describe('another person sees nothing and cannot link to it', () => {
  let a;
  let b;
  let foodId;
  before(async () => {
    a = await signedIn(A);
    b = await signedIn(B);
    const { data, error } = await a.from('foods').insert({ name: `Tik A ${randomUUID()}`, kcal_per100: 10 }).select().single();
    assert.equal(error, null, error?.message);
    foodId = data.id;
  });
  after(async () => {
    await a.from('foods').update({ deleted_at: new Date().toISOString() }).eq('id', foodId);
  });

  it('B cannot read the foods, diary or sums of A', async () => {
    for (const table of ['foods', 'log_entries', 'recipes', 'recipe_items', 'portions']) {
      const { data, error } = await b.from(table).select('user_id');
      assert.equal(error, null, error?.message);
      assert.ok(data.every((r) => r.user_id === B.id || r.user_id === null), `${table}: B sees rows of someone else`);
    }
    const day = (await b.rpc('day_totals', { p_date: fixture.date })).data;
    assert.equal((Array.isArray(day) ? day[0] : day).entries, 0);
  });

  it('B cannot link a diary entry or an ingredient to the food of A', async () => {
    const entry = await b.from('log_entries').insert({
      client_id: randomUUID(), meal: 'pietus', name: 'x', confidence: 'unclear', method: 'manual', food_id: foodId,
    });
    assert.equal(entry.error?.code, '23503');
    const portion = await b.from('portions').insert({ food_id: foodId, label: 'svetima', grams: 10 });
    assert.equal(portion.error?.code, '23503');
  });

  it('nobody can write the shared reference foods through the API', async () => {
    const { error } = await a.from('reference_foods').insert({
      source_id: '1', name: 'x', license: 'CC0', source_url: 'u', source_version: 'v', import_batch: randomUUID(),
    });
    assert.ok(error, 'writing reference foods must fail');
    const read = await a.from('reference_foods').select('id').limit(1);
    assert.equal(read.error, null);
  });
});
