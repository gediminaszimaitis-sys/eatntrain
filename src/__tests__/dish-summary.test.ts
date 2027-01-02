/** @jest-environment node */
// UI.3 3a (photo-log): one plate = one dish, a one-sentence summary, counters in the log. The AI is always a fake here (no real call):
// the tests check what the SERVER does with a given AI answer (dish names, lone parts, hidden fat, summary checks, log), and what the
// prompts tell the AI. Whether the real AI groups well is only known from the phone test.
import { ANSWER_SCHEMA, TEXT_ANSWER_SCHEMA, validateAnswer, validateSummary } from '../../supabase/functions/photo-log/answer.ts';
import { type CatalogFood } from '../../supabase/functions/photo-log/catalog.ts';
import { readConfig } from '../../supabase/functions/photo-log/config.ts';
import { handle, type Deps, type Refine, type Reserve } from '../../supabase/functions/photo-log/handler.ts';
import { REFINE_RULES, SYSTEM_RULES, TEXT_RULES } from '../../supabase/functions/photo-log/prompt.ts';
import { AI_SCHEMAS } from '../../supabase/functions/photo-log/schemas.ts';

const ORIGIN = 'https://eatntrain.example.test';
const USER = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-23T10:00:00Z');
const TODAY = '2026-12-23';
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]).toString('base64');
const FOODS: CatalogFood[] = [
  { id: 'f0000000-0000-4000-8000-000000000001', name: 'Vištiena, virta', nameEn: null, sourceId: '1' },
  { id: 'f0000000-0000-4000-8000-000000000002', name: 'Ryžiai, virti', nameEn: null, sourceId: '2' },
];
const item = (over: Record<string, unknown> = {}) => ({ name: 'Vištiena', dish_name: null, prepared: 'cooked', kind: 'food', grams: 150, catalog_number: 1, alternatives: [], estimate_per_100g: null, ...over });
const textItem = (over: Record<string, unknown> = {}) => item({ day: null, meal: 'vakariene', ...over });
const PLATE = 'Vištiena su ryžiais ir salotomis';
const chickenPlate = () => [item({ dish_name: PLATE }), item({ name: 'Ryžiai', dish_name: PLATE, catalog_number: 2 }), item({ name: 'Salotos', dish_name: PLATE, catalog_number: null })];
const dishes = (raw: unknown, text?: { today: string }) => validateAnswer(raw, text)!.items.map((i) => i.dish);

describe('one plate is one dish (the server side of the AI answer)', () => {
  it('a plate of chicken, rice and salad: one group of three parts, the parts stay separate items', () => {
    const r = validateAnswer({ items: chickenPlate() })!;
    expect(r.items.map((i) => i.dish)).toEqual([PLATE, PLATE, PLATE]);
    expect(r.items.map((i) => i.name)).toEqual(['Vištiena', 'Ryžiai', 'Salotos']);
    expect(r.items.map((i) => i.grams)).toEqual([150, 150, 150]);
  });
  it('every part gets the name of the first part, however the AI spelled it', () => {
    expect(dishes({ items: [item({ dish_name: 'Vištiena su ryžiais' }), item({ name: 'Ryžiai', dish_name: 'vištiena  su RYŽIAIS' })] })).toEqual(['Vištiena su ryžiais', 'Vištiena su ryžiais']);
  });
  it('a single food on a plate has no dish', () => {
    expect(dishes({ items: [item({ dish_name: 'Vištiena' })] })).toEqual([null]);
  });
  it('a cup or a drink next to the plate stays separate (dish null)', () => {
    const drink = item({ name: 'Arbata', dish_name: null, grams: 250, prepared: 'unknown' });
    expect(dishes({ items: [item({ dish_name: 'Kiaušiniai su duona' }), item({ name: 'Duona', dish_name: 'Kiaušiniai su duona' }), drink] })).toEqual(['Kiaušiniai su duona', 'Kiaušiniai su duona', null]);
  });
  it('a second plate has its own name and group; a second plate with one food is a separate food', () => {
    const two = [...chickenPlate(), item({ name: 'Obuolys', dish_name: 'Desertas' }), item({ name: 'Sūris', dish_name: 'Desertas' })];
    expect(dishes({ items: two })).toEqual([PLATE, PLATE, PLATE, 'Desertas', 'Desertas']);
    expect(dishes({ items: [...chickenPlate(), item({ name: 'Obuolys', dish_name: 'Desertas' })] })).toEqual([PLATE, PLATE, PLATE, null]);
  });
  it('a Caesar salad and a soup are still dishes', () => {
    expect(dishes({ items: [item({ name: 'Salotos', dish_name: 'Cezario salotos' }), item({ name: 'Vištiena', dish_name: 'Cezario salotos' })] })).toEqual(['Cezario salotos', 'Cezario salotos']);
    expect(dishes({ items: [item({ name: 'Sultinys', dish_name: 'Sriuba' }), item({ name: 'Morka', dish_name: 'Sriuba' })] })).toEqual(['Sriuba', 'Sriuba']);
  });
  it('for a text: "vištiena su ryžiais ir salotomis" is grouped; "kava, sumuštinis, obuolys" (no dish names) is not', () => {
    const t = { today: TODAY };
    expect(dishes({ items: chickenPlate().map((i) => ({ ...i, day: null, meal: 'vakariene' })) }, t)).toEqual([PLATE, PLATE, PLATE]);
    expect(dishes({ items: [textItem({ name: 'Kava' }), textItem({ name: 'Sumuštinis' }), textItem({ name: 'Obuolys' })] }, t)).toEqual([null, null, null]);
  });
  it('for a text the parts of one dish must share the day and the meal (else they are separate foods)', () => {
    const t = { today: TODAY };
    expect(dishes({ items: [textItem({ dish_name: PLATE }), textItem({ name: 'Ryžiai', dish_name: PLATE, meal: 'pietus' })] }, t)).toEqual([null, null]);
  });
});

describe('a hidden fat of a dish (decision: it may carry the dish name as an optional part)', () => {
  const fat = (over: Record<string, unknown> = {}) => item({ name: 'Aliejus', kind: 'hidden_fat', grams: 10, prepared: 'unknown', dish_name: PLATE, ...over });
  it('carries the name of the plate and is not included by default', () => {
    const r = validateAnswer({ items: [...chickenPlate(), fat()] })!;
    expect(r.items.map((i) => i.dish)).toEqual([PLATE, PLATE, PLATE, PLATE]);
  });
  it('never counts toward the two parts: one food plus a fat is NOT a dish, and the fat loses the name too', () => {
    expect(dishes({ items: [item({ dish_name: PLATE }), fat()] })).toEqual([null, null]);
    expect(dishes({ items: [fat(), fat({ name: 'Sviestas' })] })).toEqual([null, null]);
  });
  it('a fat named for a dish that does not exist has no dish; a fat with no name has none', () => {
    expect(dishes({ items: [...chickenPlate(), fat({ dish_name: 'Kita lėkštė' }), fat({ name: 'Sviestas', dish_name: null })] })).toEqual([PLATE, PLATE, PLATE, null, null]);
  });
  it('a fat takes the first FOOD part name even when it comes first', () => {
    expect(dishes({ items: [fat({ dish_name: 'plate' }), item({ dish_name: 'Plate' }), item({ name: 'Ryžiai', dish_name: 'Plate' })] })).toEqual(['Plate', 'Plate', 'Plate']);
  });
  it('for a text the fat must share the day and the meal of the dish', () => {
    const t = { today: TODAY };
    const a = [textItem({ dish_name: PLATE }), textItem({ name: 'Ryžiai', dish_name: PLATE })];
    expect(dishes({ items: [...a, textItem({ name: 'Aliejus', kind: 'hidden_fat', dish_name: PLATE })] }, t)).toEqual([PLATE, PLATE, PLATE]);
    expect(dishes({ items: [...a, textItem({ name: 'Aliejus', kind: 'hidden_fat', dish_name: PLATE, meal: 'pietus' })] }, t)).toEqual([PLATE, PLATE, null]);
  });
});

describe('the summary the AI gives', () => {
  const ok = (v: unknown) => validateSummary(v);
  it('a normal sentence is kept (grams and portions are allowed)', () => {
    expect(ok('Vištienos troškinys su ryžiais ir salotomis, ~450 g')).toEqual({ summary: 'Vištienos troškinys su ryžiais ir salotomis, ~450 g', state: 'present' });
    expect(ok('Nenugriebtas UHT pienas, 3,5 % riebumo, 250 ml').state).toBe('present');
  });
  it('null and a missing field are "missing", not an error', () => {
    expect(ok(null)).toEqual({ summary: null, state: 'missing' });
    expect(ok(undefined)).toEqual({ summary: null, state: 'missing' });
  });
  it('empty, blank, too long and not text are invalid (null)', () => {
    for (const v of ['', '   ', 'x'.repeat(201), 'x'.repeat(5000), 5, {}, ['a'], true]) expect(ok(v)).toEqual({ summary: null, state: 'invalid' });
    expect(ok('x'.repeat(200)).state).toBe('present');
  });
  it('control characters and angle brackets are cleaned, blanks collapsed', () => {
    expect(ok('  Pica \u0000 su\n\tsūriu <script>alert(1)</script>  ').summary).toBe('Pica su sūriu script alert(1) /script');
    expect(ok('\u0001\u0002').state).toBe('invalid');
  });
  it('a nutrition value is refused, in either order and in several words', () => {
    for (const v of ['Pica, 450 kcal', 'Pica, apie 450 kJ', 'Pica, kcal 450', '30 g baltymų, vištiena', 'Riebalų 20 g', 'Ryžiai, 60 g angliavandenių', 'Desertas su 25 g cukraus', 'Pica, 450 KCAL']) {
      expect([v, ok(v).state]).toEqual([v, 'invalid']);
    }
    expect(ok('Pica, 450 g').state).toBe('present');
    expect(ok('Vištiena su ryžiais, riebesnė kepta, 300 g').state).toBe('present'); // a word without a number next to it
  });
});

describe('the prompts', () => {
  it('the photo rules: one plate is one dish, drinks and other plates are separate, a hidden fat is an optional part, a summary is asked for', () => {
    expect(SYSTEM_RULES).toMatch(/ONE plate, bowl or tray with a meal on it is ONE dish/);
    expect(SYSTEM_RULES).toMatch(/Vištiena su ryžiais ir salotomis/);
    expect(SYSTEM_RULES).toMatch(/drink or a cup/);
    expect(SYSTEM_RULES).toMatch(/A drink never belongs to a dish/);
    expect(SYSTEM_RULES).toMatch(/every other plate or bowl/);
    expect(SYSTEM_RULES).toMatch(/single food on a plate has "dish_name": null/);
    expect(SYSTEM_RULES).toMatch(/hidden fat[^.]*same "dish_name"[^.]*optional part[^.]*never counts as one of the two parts/);
    expect(SYSTEM_RULES).toMatch(/"summary"[^.]*ONE short sentence in Lithuanian \(at most 200 characters\)/);
    expect(SYSTEM_RULES).toMatch(/NEVER write kcal/);
  });
  it('the text rules: foods named as one meal are a dish, a list of separate things is not, a drink is never in it, a summary is asked for', () => {
    expect(TEXT_RULES).toMatch(/ONE meal served together on one plate or in one bowl/);
    expect(TEXT_RULES).toMatch(/"vištiena su ryžiais ir salotomis"/);
    expect(TEXT_RULES).toMatch(/"kava, sumuštinis, obuolys"\) is NOT a dish/);
    expect(TEXT_RULES).toMatch(/never belongs to a dish, even when it is named in the same sentence/);
    expect(TEXT_RULES).toMatch(/same day and the same meal/);
    expect(TEXT_RULES).toMatch(/hidden fat[^.]*same "dish_name"[^.]*optional part[^.]*never counts as one of the two parts/);
    expect(TEXT_RULES).toMatch(/SUMMARY: set "summary" to ONE short sentence in Lithuanian/);
  });
  it('the old "served side by side is NOT a dish" sentence is gone from both', () => {
    for (const rules of [SYSTEM_RULES, TEXT_RULES]) {
      expect(rules).not.toMatch(/side by side/);
      expect(rules).not.toMatch(/a steak with rice and a salad/);
      expect(rules).not.toMatch(/eggs, bread and tea\) are NOT a dish/);
    }
  });
  it('a correction asks for the summary again and keeps the dish names', () => {
    expect(REFINE_RULES).toMatch(/Keep the same "dish_name"/);
    expect(REFINE_RULES).toMatch(/Set "summary" again/);
  });
});

describe('the schemas', () => {
  it('summary is a required top-level property (string or null, no length limit in the schema) of the photo and text answer', () => {
    for (const s of [ANSWER_SCHEMA, TEXT_ANSWER_SCHEMA, AI_SCHEMAS.answer, AI_SCHEMAS.text_answer]) {
      expect(s.required).toContain('summary');
      expect(s.properties.summary).toEqual({ type: ['string', 'null'] });
    }
    expect(AI_SCHEMAS.label.required).not.toContain('summary');
  });
});

// ---- the whole request with a fake AI ----
type Calls = { photo: { refine?: Refine }[]; text: { refine?: Refine }[] };
function makeDeps(answer: unknown, logs: Record<string, unknown>[] = []) {
  const calls: Calls = { photo: [], text: [] };
  const store = new Map<string, { status: 'reserved' | 'done'; response?: unknown }>();
  const deps: Deps = {
    config: readConfig((n) => ({ ALLOWED_ORIGINS: ORIGIN, ANTHROPIC_API_KEY: 'test-key' } as Record<string, string>)[n]),
    auth: async (t) => (t === 'good' ? { id: USER } : null),
    usage: {
      reserve: async (_u, rid): Promise<Reserve> => { if (store.has(rid)) return { state: 'running' }; store.set(rid, { status: 'reserved' }); return { state: 'go' }; },
      finish: async (_u, rid, p) => { store.set(rid, { status: 'done', response: p.response }); },
      fail: async (_u, rid) => { store.delete(rid); },
      setKind: async () => undefined,
    },
    loadFoods: async () => FOODS,
    recognize: async (i) => { calls.photo.push({ refine: i.refine }); return { raw: answer, tokens: { input: 1000, output: 300 } }; },
    recognizeText: async (i) => { calls.text.push({ refine: i.refine }); return { raw: answer, tokens: { input: 1000, output: 300 } }; },
    now: () => NOW,
    log: (e) => logs.push(e),
  };
  return { deps, calls, logs };
}
let n = 0;
const reqId = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, '0')}`;
const call = async (deps: Deps, body: Record<string, unknown>) => {
  const res = await handle(new Request('https://fn.example.test/photo-log', {
    method: 'POST',
    headers: { origin: ORIGIN, authorization: 'Bearer good', 'content-type': 'application/json' },
    body: JSON.stringify({ request_id: reqId(), ...body }),
  }), deps);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const photo = (extra: Record<string, unknown> = {}) => ({ image_base64: jpeg, media_type: 'image/jpeg', ...extra });
const okLine = (logs: Record<string, unknown>[]) => logs.find((l) => l.outcome === 'ok')!;

describe('the response and the log of a request', () => {
  it('a photo of a plate: one dish group of 3 parts, a summary, and counters in the log', async () => {
    const logs: Record<string, unknown>[] = [];
    const { deps } = makeDeps({ summary: 'Vištiena su ryžiais ir salotomis, ~450 g', items: [...chickenPlate(), item({ name: 'Arbata', grams: 250, dish_name: null })] }, logs);
    const r = await call(deps, photo());
    expect(r.status).toBe(200);
    expect(r.body.summary).toBe('Vištiena su ryžiais ir salotomis, ~450 g');
    const items = r.body.items as { dish: string | null }[];
    expect(items.map((i) => i.dish)).toEqual([PLATE, PLATE, PLATE, null]);
    expect(r.body).toMatchObject({ dropped: 0, model: expect.any(String), request_id: expect.any(String) });
    expect(okLine(logs)).toMatchObject({ items: 4, dish_groups: 1, dish_parts: 3, summary: 'present' });
  });
  it('a hidden fat on the plate is returned as an optional part of the dish', async () => {
    const { deps } = makeDeps({ summary: null, items: [...chickenPlate(), item({ name: 'Aliejus', kind: 'hidden_fat', grams: 10, dish_name: PLATE })] });
    const r = await call(deps, photo());
    const items = r.body.items as { dish: string | null; kind: string; include_by_default: boolean }[];
    expect(items.map((i) => [i.dish, i.kind, i.include_by_default])).toEqual([[PLATE, 'food', true], [PLATE, 'food', true], [PLATE, 'food', true], [PLATE, 'hidden_fat', false]]);
  });
  it('an old-style AI answer without summary gives summary null and works as before', async () => {
    const logs: Record<string, unknown>[] = [];
    const { deps } = makeDeps({ items: [item()] }, logs);
    const r = await call(deps, photo());
    expect(r.status).toBe(200);
    expect(r.body.summary).toBeNull();
    expect(okLine(logs)).toMatchObject({ items: 1, dish_groups: 0, dish_parts: 0, summary: 'missing' });
  });
  it('a summary with a nutrition value is dropped (null) and counted as invalid; the items are untouched', async () => {
    const logs: Record<string, unknown>[] = [];
    const { deps } = makeDeps({ summary: 'Vištiena, 450 kcal', items: [item()] }, logs);
    const r = await call(deps, photo());
    expect(r.status).toBe(200);
    expect(r.body.summary).toBeNull();
    expect((r.body.items as unknown[]).length).toBe(1);
    expect(okLine(logs)).toMatchObject({ summary: 'invalid' });
  });
  it('no food: no summary, even if the AI wrote one', async () => {
    const logs: Record<string, unknown>[] = [];
    const { deps } = makeDeps({ summary: 'Nieko nėra', items: [] }, logs);
    const r = await call(deps, photo());
    expect(r.body.summary).toBeNull();
    expect(okLine(logs)).toMatchObject({ items: 0, dish_groups: 0, dish_parts: 0, summary: 'missing' });
  });
  it('the log holds counters only: no item name, dish name or summary text', async () => {
    const logs: Record<string, unknown>[] = [];
    const { deps } = makeDeps({ summary: 'SECRET-SUMMARY lėkštė', items: [item({ name: 'SECRET-ITEM', dish_name: 'SECRET-DISH' }), item({ name: 'SECRET-ITEM2', dish_name: 'SECRET-DISH' })] }, logs);
    await call(deps, photo({ note: 'SECRET-NOTE' }));
    await call(deps, { mode: 'text', text: 'SECRET-TEXT vištiena su ryžiais' });
    const all = JSON.stringify(logs);
    for (const s of ['SECRET', 'secret']) expect(all).not.toContain(s);
    expect(logs.filter((l) => l.outcome === 'ok')).toHaveLength(2);
  });
  it('a text: one dish for "vištiena su ryžiais ir salotomis", the kefir stays separate, one sentence for the whole description', async () => {
    const logs: Record<string, unknown>[] = [];
    const { deps } = makeDeps({
      summary: 'Vištiena su ryžiais ir salotomis, ~450 g, ir stiklinė kefyro',
      items: [...chickenPlate().map((i) => ({ ...i, day: null, meal: 'vakariene' })), textItem({ name: 'Kefyras', grams: 250, dish_name: null })],
    }, logs);
    const r = await call(deps, { mode: 'text', text: 'vakarienei valgiau vištieną su ryžiais ir salotomis, gėriau kefyrą' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ mode: 'text', today: TODAY, summary: 'Vištiena su ryžiais ir salotomis, ~450 g, ir stiklinė kefyro' });
    expect((r.body.items as { dish: string | null }[]).map((i) => i.dish)).toEqual([PLATE, PLATE, PLATE, null]);
    expect(okLine(logs)).toMatchObject({ items: 4, dish_groups: 1, dish_parts: 3, summary: 'present' });
  });
  it('a text list of separate things is not a dish', async () => {
    const logs: Record<string, unknown>[] = [];
    const { deps } = makeDeps({ summary: 'Kava, sumuštinis ir obuolys', items: [textItem({ name: 'Kava' }), textItem({ name: 'Sumuštinis' }), textItem({ name: 'Obuolys' })] }, logs);
    const r = await call(deps, { mode: 'text', text: 'kava, sumuštinis, obuolys' });
    expect((r.body.items as { dish: string | null }[]).map((i) => i.dish)).toEqual([null, null, null]);
    expect(okLine(logs)).toMatchObject({ dish_groups: 0, dish_parts: 0 });
  });
  it('a correction: the new answer keeps the dish name and has a new summary', async () => {
    const { deps, calls } = makeDeps({ summary: 'Vištiena su ryžiais, ~300 g', items: [item({ dish_name: 'Vištiena su ryžiais' }), item({ name: 'Ryžiai', dish_name: 'Vištiena su ryžiais', catalog_number: 2 })] });
    const r = await call(deps, photo({ correction: 'be salotų', previous_answer: { items: [{ name: 'Vištiena', grams: 150, locked: false }, { name: 'Salotos', grams: 100, locked: true, removed: true }] } }));
    expect(r.status).toBe(200);
    expect(calls.photo[0].refine?.correction).toBe('be salotų');
    expect(r.body.summary).toBe('Vištiena su ryžiais, ~300 g');
    expect((r.body.items as { dish: string | null }[]).map((i) => i.dish)).toEqual(['Vištiena su ryžiais', 'Vištiena su ryžiais']);
  });
  it('a label reading has no summary and is unchanged', async () => {
    const { deps } = makeDeps({});
    deps.readLabel = async () => ({ raw: { name: 'x', variants: [] }, tokens: { input: 1, output: 1 } });
    const r = await call(deps, photo({ mode: 'label' }));
    expect(r.body).not.toHaveProperty('summary');
  });
});
