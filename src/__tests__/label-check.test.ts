import { checkInputFromText, checkLabelColumn, checkNumbers, flaggedFields, type CheckInput } from '@/domain/label-check';
import { emptyText, type LabelNutrients } from '@/domain/own-food';

const nut = (over: Partial<LabelNutrients>): LabelNutrients => ({ kj: null, kcal: null, protein_g: null, fat_g: null, carbs_g: null, sugar_g: null, sat_fat_g: null, fiber_g: null, salt_g: null, sodium_mg: null, less_than: [], ...over });
const inp = (over: Partial<CheckInput>): CheckInput => ({ kcal: null, kj: null, protein: null, fat: null, carbs: null, fiber: null, sugar: null, satFat: null, ...over });
const g100 = { amount: 100, unit: 'g' as const };
const kinds = (l: { kind: string }[]) => l.map((i) => i.kind).sort();

// The owner's real test (Jacobs 3in1, 2026-12-29): kJ 1847, fat 25, carbs 74, protein 7.7, sugar 63, saturates 15 per 100 g
const JACOBS = nut({ kj: 1847, fat_g: 25, carbs_g: 74, protein_g: 7.7, sugar_g: 63, sat_fat_g: 15 });

describe('the label check: the Jacobs case', () => {
  it('fat + carbohydrate + protein = 106,7 g per 100 g is an error and the three fields are flagged', () => {
    const issues = checkLabelColumn(JACOBS, 'per_100g');
    const macro = issues.find((i) => i.kind === 'macros-over-limit');
    expect(macro).toMatchObject({ severity: 'error', sum: 106.7 });
    expect(macro?.fields).toEqual(['protein', 'fat', 'carbs']);
    expect(flaggedFields(issues)).toEqual(expect.arrayContaining(['protein', 'fat', 'carbs']));
    // sugar 63 <= carbs 74 and saturates 15 <= fat 25: those two are fine
    expect(issues.some((i) => i.kind === 'sugar-over-carbs' || i.kind === 'sat-over-fat')).toBe(false);
  });

  it('with the fat read as 15 g (what 1847 kJ = 441 kcal says) there is no error and no energy warning', () => {
    const issues = checkLabelColumn({ ...JACOBS, fat_g: 15 }, 'per_100g');
    expect(issues).toEqual([]); // 7,7 + 74 + 15 = 96,7 g; macros 462 kcal against 441 kcal = 4,6 %
  });

  it('the wrong fat also makes the energy fit badly (warning), the right one does not', () => {
    expect(checkLabelColumn(JACOBS, 'per_100g').map((i) => i.kind)).toContain('energy-macros');
  });
});

describe('the label check: sums', () => {
  it('a normal label has no issue', () => {
    expect(checkNumbers(inp({ kcal: 250, protein: 8, fat: 2, carbs: 40, fiber: 8, sugar: 5, satFat: 0.5 }), g100)).toEqual([]);
  });
  it('fibre is part of the sum when printed', () => {
    expect(checkNumbers(inp({ protein: 30, fat: 30, carbs: 35 }), g100)).toEqual([]); // 95
    const issues = checkNumbers(inp({ protein: 30, fat: 30, carbs: 35, fiber: 8 }), g100); // 103
    expect(issues[0]).toMatchObject({ kind: 'macros-over-limit', sum: 103, fields: ['protein', 'fat', 'carbs', 'fiber'] });
  });
  it('rounding: 100,4 g is still fine, 100,6 g is not (food)', () => {
    expect(checkNumbers(inp({ protein: 40.2, fat: 30.1, carbs: 30.1 }), g100)).toEqual([]);
    expect(kinds(checkNumbers(inp({ protein: 40.2, fat: 30.2, carbs: 30.2 }), g100))).toEqual(['macros-over-limit']);
  });
  it('a drink: 5 % slack per 100 ml, an error above', () => {
    const ml = { amount: 100, unit: 'ml' as const };
    expect(checkNumbers(inp({ carbs: 104 }), ml)).toEqual([]); // alone it cannot be judged: protein / fat unknown -> skipped
    expect(checkNumbers(inp({ protein: 0, fat: 0, carbs: 104 }), ml)).toEqual([]);
    expect(kinds(checkNumbers(inp({ protein: 0, fat: 0, carbs: 106 }), ml))).toEqual(['macros-over-limit']);
    expect(kinds(checkNumbers(inp({ protein: 0, fat: 0, carbs: 106 }), g100))).toEqual(['macros-over-limit']);
  });
  it('a missing macro skips the sum: unknown is never guessed and never 0', () => {
    expect(checkNumbers(inp({ protein: 60, fat: 60 }), g100)).toEqual([]);
    expect(checkNumbers(inp({ protein: 60, fat: 60, carbs: null }), g100)).toEqual([]);
  });
  it('a column per portion is judged against the portion weight, and skipped when it is not known', () => {
    const n = nut({ protein_g: 10, fat_g: 10, carbs_g: 15 }); // 35 g
    expect(checkLabelColumn(n, 'per_portion', { portion_g: 30, portion_ml: null }).map((i) => i.kind)).toEqual(['macros-over-limit']);
    expect(checkLabelColumn(n, 'per_portion', { portion_g: 40, portion_ml: null })).toEqual([]);
    expect(checkLabelColumn(n, 'per_portion', { portion_g: null, portion_ml: null })).toEqual([]);
    expect(checkLabelColumn(n, 'per_portion', { portion_g: null, portion_ml: 30 }).map((i) => i.kind)).toEqual(['macros-over-limit']); // 35 > 31,5
    // the parts still count without the portion size
    expect(checkLabelColumn(nut({ carbs_g: 5, sugar_g: 9 }), 'per_portion').map((i) => i.kind)).toEqual(['sugar-over-carbs']);
  });
  it('a 100 ml column uses the 5 % slack', () => {
    expect(checkLabelColumn(nut({ protein_g: 0, fat_g: 0, carbs_g: 104 }), 'per_100ml')).toEqual([]);
    expect(checkLabelColumn(nut({ protein_g: 0, fat_g: 0, carbs_g: 106 }), 'per_100ml').map((i) => i.kind)).toEqual(['macros-over-limit']);
  });
});

describe('the label check: parts and energy', () => {
  it('sugars above carbohydrate is an error on both fields; 0,1 g of printed rounding is allowed', () => {
    const i = checkNumbers(inp({ carbs: 10, sugar: 10.5 }), g100);
    expect(i).toEqual([{ kind: 'sugar-over-carbs', severity: 'error', fields: ['sugar', 'carbs'] }]);
    expect(checkNumbers(inp({ carbs: 10, sugar: 10.1 }), g100)).toEqual([]);
  });
  it('saturates above fat is an error on both fields', () => {
    expect(checkNumbers(inp({ fat: 3, satFat: 4 }), g100)).toEqual([{ kind: 'sat-over-fat', severity: 'error', fields: ['satFat', 'fat'] }]);
    expect(checkNumbers(inp({ fat: 3, satFat: 3.1 }), g100)).toEqual([]);
  });
  it('kcal more than 15 % away from the macros is a warning only', () => {
    const w = checkNumbers(inp({ kcal: 300, protein: 4, fat: 3, carbs: 5 }), g100);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ kind: 'energy-macros', severity: 'warning', kcal: 300 });
    expect(checkNumbers(inp({ kcal: 250, protein: 8, fat: 2, carbs: 40, fiber: 8 }), g100)).toEqual([]);
  });
  it('only kJ printed: kJ / 4,184 is compared with the macros', () => {
    expect(checkNumbers(inp({ kj: 1255, protein: 4, fat: 3, carbs: 5 }), g100).map((i) => i.kind)).toEqual(['energy-macros']); // 300 kcal
    expect(checkNumbers(inp({ kj: 251, protein: 4, fat: 0.5, carbs: 5 }), g100)).toEqual([]); // 60 kcal, fibre unknown
  });
  it('kcal and kJ both printed must agree within about 5 %', () => {
    expect(checkNumbers(inp({ kcal: 441, kj: 1847 }), g100)).toEqual([]);
    const w = checkNumbers(inp({ kcal: 300, kj: 1847 }), g100);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ kind: 'energy-kj', severity: 'warning', fields: ['kcal'], kj: 1847, expectedLow: 441 });
  });
  it('nothing needed -> nothing checked (unknown stays unknown)', () => {
    expect(checkNumbers(inp({}), g100)).toEqual([]);
    expect(checkNumbers(inp({ kcal: 500 }), g100)).toEqual([]);
    expect(checkNumbers(inp({ kcal: 500, protein: 1, fat: 1 }), g100)).toEqual([]);
  });
  it('typed text: empty and unreadable text are unknown, not 0', () => {
    const t = { ...emptyText(), fat: '15', carbs: '74', protein: '7,7', sugar: 'abc', kcal: '' };
    expect(checkInputFromText(t, 1847)).toMatchObject({ fat: 15, carbs: 74, protein: 7.7, sugar: null, kcal: null, kj: 1847, fiber: null });
  });
});
