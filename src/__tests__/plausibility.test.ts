import { FAKE_BIG_ENERGY_VALUES, FAKE_FOODS, FAKE_WIDE_OWN_VALUES } from '../../e2e/fake-foods';
import { FOODS } from '../mock/foods';
import { plausibilityWarnings } from '../domain/plausibility';
import type { OffPer100 } from '../domain/off-values';

const v = (o: Partial<OffPer100> = {}): OffPer100 => ({ kcal: 125, protein: 10, fat: 5, carbs: 10, fiber: null, sugar: null, satFat: null, salt: null, ...o });
const kinds = (o: Partial<OffPer100>, opts?: Parameters<typeof plausibilityWarnings>[1]) => plausibilityWarnings(v(o), opts).map((w) => w.kind);

describe('plausibilityWarnings (one rule for every source)', () => {
  it('numbers that fit together give no warning', () => {
    expect(kinds({})).toEqual([]);
    expect(kinds({ kcal: 165, protein: 31, fat: 3.6, carbs: 0, sugar: 0, satFat: 1 })).toEqual([]);
  });
  it('saturates more than fat', () => {
    expect(kinds({ fat: 0.3, satFat: 2 })).toEqual(['sat-over-fat']);
    expect(kinds({ fat: 0.3, satFat: 0.4 })).toEqual([]); // 0,1 g of printed rounding is allowed (same slack as a label check)
    expect(kinds({ fat: 0.3, satFat: 0.41 })).toEqual(['sat-over-fat']);
    expect(kinds({ fat: 0.3, satFat: 0.3 })).toEqual([]);
  });
  it('sugars more than carbohydrate', () => {
    expect(kinds({ carbs: 3, sugar: 10 })).toEqual(['sugar-over-carbs']);
    expect(kinds({ carbs: 3, sugar: 3.5 })).toEqual([]); // 0,5 g slack: USDA carbohydrate is by difference, minus fibre
    expect(kinds({ carbs: 3, sugar: 3.6 })).toEqual(['sugar-over-carbs']);
  });
  it('protein + fat + carbohydrate more than 100 g (0,5 g slack; fibre counts when known)', () => {
    const r = plausibilityWarnings(v({ kcal: 900, protein: 50, fat: 40, carbs: 40 }));
    expect(r).toContainEqual({ kind: 'macros-over-100', sum: 130, unit: 'g' });
    expect(kinds({ kcal: 500, protein: 40, fat: 30, carbs: 30 })).toEqual([]); // exactly 100
    expect(kinds({ kcal: 500, protein: 40, fat: 30, carbs: 30.5 })).toEqual([]);
    expect(kinds({ kcal: 500, protein: 40, fat: 30, carbs: 30.6 })).toContain('macros-over-100');
    expect(kinds({ kcal: 500, protein: 40, fat: 30, carbs: 25, fiber: 6 })).toContain('macros-over-100');
  });
  it('a drink: 100 ml has 5 % slack and the sum says ml', () => {
    expect(kinds({ kcal: 500, protein: 40, fat: 30, carbs: 34 }, { basis: 'ml' })).toEqual([]);
    expect(plausibilityWarnings(v({ kcal: 500, protein: 40, fat: 30, carbs: 36 }), { basis: 'ml' })).toContainEqual({ kind: 'macros-over-100', sum: 106, unit: 'ml' });
  });
  it('kcal far from the macros still warns, with the expected range', () => {
    expect(plausibilityWarnings(v({ kcal: 900 })).map((w) => w.kind)).toEqual(['kcal-mismatch']);
  });
  it('unknown (null) never warns and never counts as 0', () => {
    expect(kinds({ kcal: null, protein: null, fat: null, carbs: null })).toEqual([]);
    expect(kinds({ fat: null, satFat: 5 })).toEqual([]);
    expect(kinds({ carbs: null, sugar: 5 })).toEqual([]);
    expect(kinds({ kcal: 500, protein: 90, fat: 20, carbs: null })).toEqual([]); // the sum is not judged without all three
    expect(kinds({ kcal: 500, protein: 90, fat: null, carbs: 20 })).toEqual([]);
  });
  it('alcohol of a drink counts toward the expected kcal', () => {
    expect(kinds({ kcal: 235, protein: 0, fat: 0, carbs: 3 }, { basis: 'ml', alcoholG: 32 })).toEqual([]);
    expect(kinds({ kcal: 235, protein: 0, fat: 0, carbs: 3 }, { basis: 'ml' })).toEqual(['kcal-mismatch']);
  });
});

// The made-up foods of the app (sketch) and of the end-to-end tests must be possible: a screen that shows a warning shows it
// because the data came from a source, never because the sample data was careless.
type Row = { name: string; kcal: number | null; protein: number | null; fat: number | null; carbs: number | null; fiber: number | null; sugar: number | null; satFat: number | null; salt: number | null; basis?: 'g' | 'ml' };
const num = (x: unknown): number | null => (x === null || x === undefined ? null : Number(x));
const fromFake = (r: Record<string, unknown>): Row => ({
  name: String(r.name), kcal: num(r.kcal_per100), protein: num(r.protein_g_per100), fat: num(r.fat_g_per100), carbs: num(r.carbs_g_per100),
  fiber: num(r.fiber_g_per100), sugar: num(r.sugar_g_per100), satFat: num(r.sat_fat_g_per100), salt: num(r.salt_g_per100),
});
const datasets: [string, Row[]][] = [
  ['src/mock/foods.ts', FOODS.map((f) => ({ name: f.name, ...f.per100 }))],
  ['e2e/fake-foods.ts', FAKE_FOODS.map(fromFake)],
  ['e2e/fake-foods.ts big energy', [fromFake({ name: 'big', ...FAKE_BIG_ENERGY_VALUES })]],
  ['e2e/fake-foods.ts wide own', [fromFake({ name: 'wide', ...FAKE_WIDE_OWN_VALUES })]],
];

describe.each(datasets)('made-up foods: %s', (_file, rows) => {
  it('has rows', () => expect(rows.length).toBeGreaterThan(0));
  it.each(rows.map((r) => [r.name, r] as const))('%s: possible numbers', (_name, r) => {
    const all = [r.kcal, r.protein, r.fat, r.carbs, r.fiber, r.sugar, r.satFat, r.salt];
    for (const x of all) if (x !== null) expect(x).toBeGreaterThanOrEqual(0);
    if (r.satFat !== null && r.fat !== null) expect(r.satFat).toBeLessThanOrEqual(r.fat);
    if (r.sugar !== null && r.carbs !== null) expect(r.sugar).toBeLessThanOrEqual(r.carbs);
    if (r.protein !== null && r.fat !== null && r.carbs !== null) expect(r.protein + r.fat + r.carbs + (r.fiber ?? 0)).toBeLessThanOrEqual(100);
    // the same rule as the screens: no warning at all for made-up data
    const { name: _n, basis, ...per100 } = r;
    expect(plausibilityWarnings(per100, { basis })).toEqual([]);
  });
});

describe('made-up foods keep unknown as null', () => {
  it('cooked shrimp: carbohydrate and sugars are unknown, not 0', () => {
    const shrimp = FAKE_FOODS.find((f) => f.name === 'Krevetės, virtos')!;
    expect(shrimp.carbs_g_per100).toBeNull();
    expect(shrimp.sugar_g_per100).toBeNull();
  });
});
