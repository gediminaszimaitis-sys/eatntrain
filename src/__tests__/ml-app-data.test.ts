import { createDiaryApi, DiaryError, type DiaryClient } from '@/data/diary';
import { createOwnFoodsApi, OwnFoodsError, type OwnFoodsClient } from '@/data/own-foods';
import { amountUnit, DIARY_ENTRY_COLUMNS, repeatAmount, toDiaryEntry, toRecentFood, type DiaryEntryRow, type RecentFood, type RecentFoodRow } from '@/domain/diary';
import { draftFromLabelUnit, alcoholGPer100ml, toOwnFood, valueColumns, emptyText, parseOwnFoodForm, type LabelNutrients, type LabelVariant, type OwnFoodRow, OWN_FOOD_COLUMNS } from '@/domain/own-food';
import { OFF_FOOD_COLUMNS, toOffFood, type OffFoodRow } from '@/domain/off-food';
import { foodBasis } from '@/domain/reference-food';

type Call = { kind: string; args: unknown[] };
type Reply = { data?: unknown; error?: { message?: string; code?: string } | null; status?: number };
function fake(replies: Reply[]) {
  const calls: Call[] = [];
  let i = 0;
  const result = () => { const r = replies[Math.min(i++, replies.length - 1)]; return Promise.resolve({ data: r.data ?? null, error: r.error ?? null, status: r.status }); };
  const chain = (name: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const m of ['eq', 'is', 'order', 'retry', 'select', 'maybeSingle', 'single', 'limit']) c[m] = (...args: unknown[]) => (calls.push({ kind: `${name}.${m}`, args }), c);
    c.then = (a: never, b: never) => result().then(a, b);
    return c;
  };
  const client = {
    rpc: (name: string, args?: Record<string, unknown>) => (calls.push({ kind: `rpc.${name}`, args: [args] }), result()),
    from: (table: string) => ({
      select: (cols: string) => (calls.push({ kind: `${table}.select`, args: [cols] }), chain(table)),
      insert: (values: Record<string, unknown>) => (calls.push({ kind: `${table}.insert`, args: [values] }), chain(table)),
      update: (values: Record<string, unknown>) => (calls.push({ kind: `${table}.update`, args: [values] }), chain(table)),
    }),
  };
  return { client, calls };
}

const ENTRY: DiaryEntryRow = {
  id: 'e1', client_id: 'c1', batch_id: 'b1', local_date: '2026-12-16', meal: 'pietus', name: 'Cola', reference_food_id: null, food_id: 'f1', confidence: 'estimated',
  note: null, grams: null, basis: 'ml', ml: '330.0', portion_label: null, portion_count: null, kcal: '138.6', protein_g: null, fat_g: null, carbs_g: null,
  fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null,
};

describe('diary entry in ml', () => {
  it('reads basis and ml; an old row without them is grams', () => {
    const e = toDiaryEntry(ENTRY);
    expect(e).toMatchObject({ basis: 'ml', ml: 330, grams: null });
    const old = toDiaryEntry({ ...ENTRY, basis: undefined, ml: undefined, grams: '100' });
    expect(old).toMatchObject({ basis: 'g', ml: null, grams: 100 });
    expect(DIARY_ENTRY_COLUMNS).toContain('basis,ml');
  });
  it('sends ml (never grams) for a drink, for own and OFF products and for free text', async () => {
    const { client, calls } = fake([{ data: [ENTRY] }]);
    await createDiaryApi(client as unknown as DiaryClient).logMeal({
      batchId: 'b1', localDate: '2026-12-16', meal: 'pietus',
      items: [
        { clientId: 'a', foodId: 'f1', ml: 330 },
        { clientId: 'b', offFoodId: 'o1', ml: 250 },
        { clientId: 'c', foodId: 'f2', grams: 40 },
        { clientId: 'd', referenceFoodId: null, name: 'Sultys', ml: 200 },
      ],
    });
    const items = (calls[0].args[0] as { p_items: Array<Record<string, unknown>> }).p_items;
    expect(items[0]).toEqual({ client_id: 'a', food_id: 'f1', confidence: 'estimated', ml: 330 });
    expect(items[1]).toEqual({ client_id: 'b', off_food_id: 'o1', confidence: 'estimated', ml: 250 });
    expect(items[2]).toEqual({ client_id: 'c', food_id: 'f2', confidence: 'estimated', grams: 40 });
    expect(items[3]).toMatchObject({ name: 'Sultys', ml: 200 });
    expect(items[3]).not.toHaveProperty('grams');
  });
  it('changing an amount writes only the ml column, never the unit', async () => {
    const { client, calls } = fake([{ data: ENTRY }]);
    await createDiaryApi(client as unknown as DiaryClient).updateEntry('e1', { amount: { kind: 'ml', ml: 250 } });
    expect(calls[0]).toEqual({ kind: 'log_entries.update', args: [{ ml: 250 }] });
  });
  it('keeps unit_mismatch and unit_cannot_change as the reason of a failed request', async () => {
    for (const [msg, kind] of [['unit_mismatch', 'unit_mismatch'], ['ml_required', 'unit_mismatch'], ['unit_cannot_change', 'unit_cannot_change']]) {
      const { client } = fake([{ error: { code: 'PT400', message: msg } }]);
      const err = await createDiaryApi(client as unknown as DiaryClient).updateEntry('e1', { amount: { kind: 'ml', ml: 1 } }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(DiaryError);
      expect((err as DiaryError).kind).toBe('failed');
      expect((err as DiaryError).reason).toBe(kind);
    }
  });
  it('amountUnit tells the unit of an amount', () => {
    expect(amountUnit({ kind: 'ml', ml: 5 })).toBe('ml');
    expect(amountUnit({ kind: 'grams', grams: 5 })).toBe('g');
  });
});

const RECENT: RecentFoodRow = { kind: 'own', product_id: 'f1', name: 'Cola', last_grams: null, last_ml: '330', last_basis: 'ml', product_basis: 'ml', last_portion_label: null, last_portion_count: null, last_meal: 'pietus', last_local_date: '2026-12-16', times_logged: 2 };
describe('quick "+" (repeatAmount)', () => {
  it('repeats the same ml when the unit of the last entry and of the product agree', () => {
    expect(repeatAmount(toRecentFood(RECENT), [])).toEqual({ kind: 'ml', ml: 330 });
  });
  it('does NOT carry a number over when the last entry was in the other unit than the product is now', () => {
    const f: RecentFood = toRecentFood({ ...RECENT, last_grams: '330', last_ml: null, last_basis: 'g', product_basis: 'ml' });
    expect(repeatAmount(f, [])).toBeNull();
    const g: RecentFood = toRecentFood({ ...RECENT, last_grams: null, last_ml: '330', last_basis: 'ml', product_basis: 'g' });
    expect(repeatAmount(g, [])).toBeNull();
  });
  it('an old answer without the new columns is grams as before', () => {
    const f = toRecentFood({ kind: 'reference', product_id: 'r', name: 'Egg', last_grams: '100', last_portion_label: null, last_portion_count: null, last_meal: null, last_local_date: null, times_logged: 1 });
    expect(f).toMatchObject({ lastBasis: 'g', productBasis: 'g', lastMl: null });
    expect(repeatAmount(f, [])).toEqual({ kind: 'grams', grams: 100 });
  });
});

const OWN: OwnFoodRow = {
  id: 'f1', name: 'Cola', brand: null, verification: 'unverified', value_origin: 'label', form: null, barcode: '5449000000996', basis: 'ml', package_ml: '330', serving_ml: null,
  label_checked_at: null, kcal_per100: '42', protein_g_per100: '0', fat_g_per100: '0', carbs_g_per100: '10.6', fiber_g_per100: null, sugar_g_per100: '10.6',
  sat_fat_g_per100: null, salt_g_per100: null, extra_nutrients: {}, deleted_at: null,
};
describe('own products in ml', () => {
  it('reads basis and package size; an old row is grams', () => {
    expect(toOwnFood(OWN)).toMatchObject({ basis: 'ml', own: { packageMl: 330, servingMl: null } });
    expect(toOwnFood({ ...OWN, basis: undefined, package_ml: undefined })).toMatchObject({ basis: 'g', own: { packageMl: null } });
    expect(foodBasis(toOwnFood(OWN))).toBe('ml');
    expect(OWN_FOOD_COLUMNS).toContain('basis,package_ml,serving_ml');
  });
  const input = (over = {}) => {
    const p = parseOwnFoodForm('Cola', '', { ...emptyText(), kcal: '42' });
    if (!p.ok) throw new Error('bad');
    return { name: 'Cola', brand: null, values: p.values, origin: 'label' as const, form: null, tick: false, ...over };
  };
  it('writes the unit when a product is made, and never when it is changed', async () => {
    const a = fake([{ data: [OWN] }]);
    await createOwnFoodsApi(a.client as unknown as OwnFoodsClient, async () => 'u').create('f1', input({ basis: 'ml', packageMl: 330 }));
    expect(a.calls.find((c) => c.kind === 'foods.insert')!.args[0]).toMatchObject({ basis: 'ml', package_ml: 330 });
    const b = fake([{ data: [OWN] }]);
    await createOwnFoodsApi(b.client as unknown as OwnFoodsClient, async () => 'u').update('f1', input({ basis: 'ml', packageMl: 500 }));
    const upd = b.calls.find((c) => c.kind === 'foods.update')!.args[0] as Record<string, unknown>;
    expect(upd).not.toHaveProperty('basis');
    expect(upd).toMatchObject({ package_ml: 500 });
  });
  it('a product made without a unit is grams', async () => {
    const a = fake([{ data: [{ ...OWN, basis: 'g', package_ml: null }] }]);
    await createOwnFoodsApi(a.client as unknown as OwnFoodsClient, async () => 'u').create('f1', input());
    expect(a.calls.find((c) => c.kind === 'foods.insert')!.args[0]).toMatchObject({ basis: 'g' });
  });
  it('moves the code only AFTER the new product exists, without a code of its own, in one database call', async () => {
    const { client, calls } = fake([{ data: [{ ...OWN, id: 'new', barcode: null }] }, { data: null }, { data: { ...OWN, id: 'new' } }]);
    const food = await createOwnFoodsApi(client as unknown as OwnFoodsClient, async () => 'u').createWithMovedBarcode('new', input({ basis: 'ml', barcode: '5449000000996' }), 'old');
    const kinds = calls.map((c) => c.kind);
    expect(kinds.indexOf('foods.insert')).toBeLessThan(kinds.indexOf('rpc.move_food_barcode'));
    expect(calls.find((c) => c.kind === 'foods.insert')!.args[0]).not.toHaveProperty('barcode');
    expect(calls.find((c) => c.kind === 'rpc.move_food_barcode')!.args[0]).toEqual({ p_from: 'old', p_to: 'new' });
    expect(food.id).toBe('new');
  });
  it('when the move fails the old product keeps its code and the error is reported (the same call can be repeated)', async () => {
    const { client, calls } = fake([{ data: [{ ...OWN, id: 'new', barcode: null }] }, { error: { message: 'boom', code: 'XX000' }, status: 500 }]);
    const err = await createOwnFoodsApi(client as unknown as OwnFoodsClient, async () => 'u').createWithMovedBarcode('new', input({ basis: 'ml' }), 'old').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OwnFoodsError);
    expect((err as OwnFoodsError).kind).toBe('failed');
    // nothing changed the old product
    expect(calls.some((c) => c.kind === 'foods.update')).toBe(false);
  });
  it('an old product without a code (any more): nothing to move, the new product stays', async () => {
    const { client } = fake([{ data: [{ ...OWN, id: 'new', barcode: null }] }, { error: { message: 'no_barcode_to_move', code: 'PT409' } }, { data: { ...OWN, id: 'new', barcode: null } }]);
    const food = await createOwnFoodsApi(client as unknown as OwnFoodsClient, async () => 'u').createWithMovedBarcode('new', input({ basis: 'ml' }), 'old');
    expect(food.id).toBe('new');
  });
  it('writes alcohol into extra_nutrients and package size only when given', () => {
    const p = parseOwnFoodForm('Alus', '', { ...emptyText(), kcal: '43', alcohol: '3.9' });
    if (!p.ok) throw new Error('bad');
    expect(valueColumns(p.values).extra_nutrients).toEqual({ alcohol_g: 3.9 });
  });
});

describe('OFF products in ml', () => {
  const OFF: OffFoodRow = {
    id: 'o1', barcode: '9002490100070', name: 'Red Bull', brand: 'Red Bull', serving_g: null, basis: 'ml', package_ml: 250, serving_ml: null, extra_nutrients: { alcohol_g: 3.1 },
    kcal_per100: 45, protein_g_per100: 0, fat_g_per100: 0, carbs_g_per100: 11, fiber_g_per100: null, sugar_g_per100: 11, sat_fat_g_per100: 0, salt_g_per100: 0.1,
    value_marks: {}, license: 'ODbL 1.0', source_url: '', source_version: 'v', imported_at: '2026-12-20T10:00:00Z',
  };
  it('reads unit, package and alcohol; an old row is grams', () => {
    const f = toOffFood(OFF);
    expect(f.basis).toBe('ml');
    expect(f.off).toMatchObject({ packageMl: 250, servingMl: null, alcoholG: 3.1 });
    const old = toOffFood({ ...OFF, basis: undefined, package_ml: undefined, extra_nutrients: undefined });
    expect(old.basis).toBe('g');
    expect(old.off.alcoholG).toBeNull();
    expect(OFF_FOOD_COLUMNS).toContain('basis,package_ml,serving_ml,extra_nutrients');
  });
});

const N = (o: Partial<Record<keyof LabelNutrients, number>>): LabelNutrients => ({ kj: null, kcal: null, protein_g: null, fat_g: null, carbs_g: null, sugar_g: null, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: null, less_than: [], ...o } as LabelNutrients);
const V = (o: Partial<LabelVariant>): LabelVariant => ({ form: 'as_sold', per_100g: null, per_100ml: null, per_portion: null, portion_g: null, portion_ml: null, ...o });
const LBL = { name: 'Gėrimas', brand: null };
describe('label -> draft per 100 g or 100 ml (no density)', () => {
  it('a per 100 ml column is saved as 100 ml, values untouched', () => {
    const r = draftFromLabelUnit(V({ per_100ml: N({ kcal: 42, carbs_g: 10.6, sugar_g: 10.6 }) }), LBL);
    expect(r).toMatchObject({ status: 'ok', unit: 'ml' });
    if (r.status !== 'ok') return;
    expect(r.draft.text.kcal).toBe('42');
    expect(r.draft.text.carbs).toBe('10,6');
    expect(r.draft.provenance).toMatchObject({ column: 'per_100ml', unit: 'ml' });
    expect(r.draft.provenance).not.toHaveProperty('gramsPer100ml');
  });
  it('a portion given only in ml is scaled to 100 ml and says so', () => {
    const r = draftFromLabelUnit(V({ per_portion: N({ kcal: 139, carbs_g: 35 }), portion_ml: 330 }), LBL);
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.unit).toBe('ml');
    expect(r.draft.text.kcal).toBe('42,1');
    expect(r.draft.provenance).toMatchObject({ column: 'per_portion', portionMl: 330, portionG: null });
    expect(r.draft.provenance.portionFactor).toBeCloseTo(100 / 330, 6);
  });
  it('a per 100 g label stays grams', () => {
    const r = draftFromLabelUnit(V({ per_100g: N({ kcal: 60 }) }), LBL);
    expect(r).toMatchObject({ status: 'ok', unit: 'g' });
  });
  it('both a 100 g and a 100 ml column: the person chooses, nothing is guessed', () => {
    const v = V({ per_100g: N({ kcal: 60 }), per_100ml: N({ kcal: 62 }) });
    expect(draftFromLabelUnit(v, LBL)).toEqual({ status: 'choose-unit', units: ['g', 'ml'] });
    expect(draftFromLabelUnit(v, LBL, { unit: 'ml' })).toMatchObject({ status: 'ok', unit: 'ml' });
    const g = draftFromLabelUnit(v, LBL, { unit: 'g' });
    expect(g.status === 'ok' && g.draft.text.kcal).toBe('60');
  });
  it('a portion with no size gives nothing', () => {
    expect(draftFromLabelUnit(V({ per_portion: N({ kcal: 75 }) }), LBL)).toEqual({ status: 'none' });
  });
  it('kcal from kJ works per 100 ml too', () => {
    const r = draftFromLabelUnit(V({ per_100ml: N({ kj: 180 }) }), LBL);
    expect(r.status === 'ok' && r.draft.text.kcal).toBe('43');
  });
  it('alcohol % vol -> g per 100 ml (x 0.789)', () => {
    expect(alcoholGPer100ml(40)).toBe(31.56);
    expect(alcoholGPer100ml(4.5)).toBe(3.551);
  });
});

import { blockers, canLog, chooseFood, lineValues, linesFromResponse, logItems, parsePhotoResponse, readiness, withFraction, type PhotoResponse } from '@/domain/photo';
import { toReferenceFood } from '@/domain/reference-food';

describe('photo review with a drink', () => {
  const resp = (): PhotoResponse => ({
    request_id: 'r', model: 'm', dropped: 0,
    items: [
      { key: 'i1', name: 'cola', grams: 330, kind: 'food', include_by_default: true, prepared: 'unknown', match: 'matched', food_id: 'd1', food_source: 'own', suggested_food_id: 'd1', candidates: [{ food_id: 'd1', name: 'Cola', state: '', source: 'own', unit: 'ml' }], warning: null, estimate: null },
      { key: 'i2', name: 'ryžiai', grams: 150, kind: 'food', include_by_default: true, prepared: 'cooked', match: 'matched', food_id: 'r1', food_source: 'reference', suggested_food_id: 'r1', candidates: [{ food_id: 'r1', name: 'Ryžiai', state: '', source: 'reference', unit: 'g' }], warning: null, estimate: null },
    ],
  });
  it('reads the unit of a candidate (a missing one is grams)', () => {
    const p = parsePhotoResponse({ items: [{ key: 'a', name: 'x', grams: 5, candidates: [{ food_id: 'f', name: 'F', source: 'own', unit: 'ml' }, { food_id: 'g', name: 'G', source: 'own' }], match: 'choose' }] });
    expect(p!.items[0].candidates.map((c) => c.unit)).toEqual(['ml', 'g']);
  });
  it('a drink line starts with an EMPTY ml field: the AI grams are not carried over, and the line waits for the amount', () => {
    const lines = linesFromResponse(resp(), () => 'id');
    expect(lines[0]).toMatchObject({ foodUnit: 'ml', ml: '', aiGrams: 330 });
    expect(readiness(lines[0])).toBe('needs_ml');
    expect(blockers(lines)).toEqual({ choice: 0, grams: 0, ml: 1 });
    expect(canLog(lines)).toBe(false);
    expect(() => logItems(lines)).toThrow('line_not_ready');
  });
  it('once the ml is typed the line logs ml (no grams, no AI estimate), the food line keeps grams', () => {
    const lines = linesFromResponse(resp(), (() => { let n = 0; return () => `id${n++}`; })());
    lines[0] = { ...lines[0], ml: '250' };
    expect(canLog(lines)).toBe(true);
    const items = logItems(lines, 0.5);
    expect(items[0]).toEqual({ clientId: 'id0', foodId: 'd1', ml: 250, confidence: 'estimated', aiGramsEstimate: null, eatenFraction: null });
    expect(items[1]).toMatchObject({ referenceFoodId: 'r1', grams: 150 });
  });
  it('the share of the meal does not touch a drink', () => {
    const l = linesFromResponse(resp(), () => 'id')[0];
    expect(withFraction({ ...l, ml: '300' }, 0.5)).toMatchObject({ ml: '300', grams: '330' });
  });
  it('choosing a drink empties ml; choosing food again goes back to grams', () => {
    const food = linesFromResponse(resp(), () => 'id')[1];
    const drink = chooseFood(food, { id: 'd1', name: 'Cola', source: 'own', basis: 'ml' });
    expect(drink).toMatchObject({ foodUnit: 'ml', ml: '' });
    expect(readiness(drink)).toBe('needs_ml');
    expect(chooseFood({ ...drink, ml: '200' }, { id: 'd1', name: 'Cola', source: 'own', basis: 'ml' }).ml).toBe('200'); // same product: nothing lost
    expect(chooseFood({ ...drink, ml: '200' }, { id: 'd2', name: 'Fanta', source: 'own', basis: 'ml' }).ml).toBe('');
    expect(chooseFood(drink, { id: 'r1', name: 'Ryžiai', source: 'usda' }).foodUnit).toBe('g');
  });
  it('values of a drink are per 100 ml of the typed ml, never of grams', () => {
    const cola = { ...toReferenceFood({ id: 'd1', source: 'usda', name: 'Cola', kcal_per100: 42, protein_g_per100: 0, fat_g_per100: 0, carbs_g_per100: 10.6, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, note: null, doubtful: false, source_version: '' }), basis: 'ml' as const };
    const l = { ...linesFromResponse(resp(), () => 'id')[0], ml: '330' };
    expect(lineValues(l, cola).kcal).toBeCloseTo(138.6, 6);
    expect(lineValues({ ...l, ml: '' }, cola).kcal).toBeNull();
  });
});
