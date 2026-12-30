import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fixture from './fixtures/usda-stage1-fake.json';
import { convertUsdaFood } from '../domain/usda-import';
import {
  buildStage1, checkName, checkQuality, COMMON_MAX, curatedFromCsv, DEFERRED_REASON, foldName, foodsRow, FOODS_COLUMNS, parseCsv,
  reviewsFromCsv, STAGE1_FOODS_COLUMNS, toCsv, type Curated, type Review, type UsdaEntry, type UsdaFoodRaw,
} from '../domain/usda-stage1';
import { composeDish, DISHES, dishFinalWeightG, ING, LICENSE_TEXT, compositionJson } from '../domain/lt-dishes';
import { checkNumbers } from '../domain/label-check';
import { NUTRIENT_KEYS, type NutrientValues } from '../domain/entry-totals';

const dataDir = join(__dirname, '../../data/usda');
const readCsv = (f: string) => parseCsv(readFileSync(join(dataDir, f), 'utf8'));

const usda = new Map<number, UsdaEntry>();
for (const [dataset, list] of Object.entries(fixture as unknown as Record<string, UsdaFoodRaw[]>)) {
  for (const food of list) usda.set(food.fdcId, { dataset: dataset as UsdaEntry['dataset'], version: 'test', food });
}
const cur = (fdc: number, lt: string, o: Partial<Curated> = {}): Curated => ({ fdc_id: String(fdc), lt_name: lt, aliases: '', food_group: 'mėsa', common: false, name_doubt: false, name_reviewed: false, prep: '', note: '', ...o });
const run = (curated: Curated[], reviews: Review[] = []) => buildStage1({ usda, curated, reviews, existingIds: new Set(['171077']), existingNames: new Set([foldName('Jau esantis')]) });

describe('stage 1 selection (fake USDA fixture)', () => {
  const curated = [
    cur(9001, 'Vištienos krūtinėlė, žalia', { common: true }),
    cur(9005, 'Baltieji ryžiai, virti', { food_group: 'grūdai ir kruopos' }),
    cur(9007, 'Kola', { food_group: 'gėrimai' }),
    cur(9008, 'Sūris, paprastas', { food_group: 'pieno produktai' }),
    cur(9011, 'Troškinys', { food_group: 'patiekalai' }),
    cur(9002, 'Per daug', {}),
    cur(9003, 'Vaisius su cukrumi', {}),
    cur(9004, 'Batonėlis', {}),
    cur(9006, 'Jautiena, virta', {}),
    cur(9009, 'sūris,   paprastas', { food_group: 'pieno produktai' }),
    cur(9010, 'Bulvė, virta', { food_group: 'bulvės' }),
  ];
  const r = run(curated);

  it('is reproducible: the same input gives the same output', () => {
    expect(JSON.stringify(run(curated))).toBe(JSON.stringify(r));
  });
  it('selects good rows, with dataset, version, data_type and the prep rule', () => {
    const chicken = r.selected.find((s) => s.fdc_id === 9001)!;
    expect(chicken).toMatchObject({ source: 'Foundation', source_version: 'test', data_type: 'foundation', prep: 'raw', prep_doubt: false, common: true });
    expect(r.selected.find((s) => s.fdc_id === 9011)).toMatchObject({ source: 'FNDDS', data_type: 'fndds' });
    expect(r.selected.find((s) => s.fdc_id === 9005)).toMatchObject({ prep: 'boiled' });
  });
  it('routes drinks to deferred.csv with the reason, never to the selection', () => {
    expect(r.deferred.map((d) => d.fdc_id)).toEqual([9007]);
    expect(r.deferred[0]!.reason).toBe(DEFERRED_REASON);
    expect(r.selected.some((s) => s.fdc_id === 9007)).toBe(false);
  });
  const reasonOf = (id: string) => r.rejected.find((x) => x.fdc_id === id)?.kinds ?? [];
  it('rejects, with the reason, a row whose macros weigh more than 100 g', () => expect(reasonOf('9002')).toContain('macros-over-limit'));
  it('rejects sugar above carbohydrate', () => expect(reasonOf('9003')).toContain('sugar-over-carbs'));
  it('rejects energy that does not match the macros', () => expect(reasonOf('9004')).toContain('energy-macros'));
  it('rejects an unreviewed prep doubt (cooked meat with no method)', () => expect(reasonOf('9006')).toContain('prep-unreviewed'));
  it('rejects a duplicate Lithuanian name (folded)', () => expect(reasonOf('9009')).toContain('name-duplicate'));
  it('rejects a row with unknown fibre, because the carbohydrate cannot be derived (null, never 0)', () => expect(reasonOf('9010')).toContain('missing-core'));
  it('lists failures nobody has looked at', () => expect(r.unacknowledged.length).toBe(r.rejected.length));
  it('a reviewed decision (accept/reject) acknowledges a failure; an accepted issue lets the row through with the exception noted', () => {
    const ok = run(curated, [
      { fdc_id: '9004', decision: 'accept', kind: 'energy-macros', reason: 'test' },
      { fdc_id: '9002', decision: 'reject', kind: 'macros-over-limit', reason: 'test' },
    ]);
    expect(ok.selected.find((s) => s.fdc_id === 9004)!.exception).toContain('energy-macros');
    expect(ok.rejected.find((x) => x.fdc_id === '9002')!.acknowledged).toBe(true);
    expect(ok.unacknowledged.some((x) => x.fdc_id === '9002')).toBe(false);
  });
  it('a reviewed prep override is applied and marked as a doubt', () => {
    const o = run([cur(9006, 'Jautiena, virta', { prep: 'boiled' })]);
    expect(o.selected[0]).toMatchObject({ prep: 'boiled', prep_doubt: true });
    expect(o.prepOverrides).toHaveLength(1);
  });
  it('never selects one of the 76 existing foods again', () => {
    expect(() => run([cur(171077, 'Dar kartą')])).toThrow(/existing/);
  });
  it('fails on an id that is not in the USDA files and on a duplicate id', () => {
    expect(() => run([cur(1, 'Nėra')])).toThrow(/not found/);
    expect(() => run([cur(9001, 'A'), cur(9001, 'B')])).toThrow(/duplicate/);
  });
  it('writes the foods.csv column shape plus the new columns, and name_reviewed false by default', () => {
    const row = foodsRow(r.selected[0]!);
    expect(row).toHaveLength(STAGE1_FOODS_COLUMNS.length);
    expect(STAGE1_FOODS_COLUMNS.slice(0, FOODS_COLUMNS.length)).toEqual([...FOODS_COLUMNS]);
    expect(row[STAGE1_FOODS_COLUMNS.indexOf('name_reviewed')]).toBe(false);
    expect(() => toCsv(['a'], [['x;y']])).toThrow();
  });
});

describe('quality check', () => {
  const amounts = { 1008: 100, 1003: 5, 1004: 3, 1005: 15, 1079: 1 };
  it('passes a sound food', () => expect(checkQuality(amounts, convertUsdaFood(amounts))).toEqual([]));
  it('flags a value that turned from unknown into 0', () => {
    const c = convertUsdaFood(amounts);
    const bad = { ...c, values: { ...c.values, sugar: 0 } };
    expect(checkQuality(amounts, bad).map((i) => i.kind)).toContain('null-as-zero');
  });
  it('lets a real 0 from USDA through', () => {
    const a = { ...amounts, 2000: 0 };
    expect(checkQuality(a, convertUsdaFood(a))).toEqual([]);
  });
  it('flags sugar over carbohydrate by more than the 0,5 g the database allows, not less', () => {
    const near = { ...amounts, 2000: 14.3 };
    expect(checkQuality(near, convertUsdaFood(near)).map((i) => i.kind)).not.toContain('sugar-over-carbs');
    const over = { ...amounts, 2000: 15 };
    expect(checkQuality(over, convertUsdaFood(over)).map((i) => i.kind)).toContain('sugar-over-carbs');
  });
});

describe('Lithuanian names', () => {
  it('accepts a normal name and rejects English words, jargon, empty and long names', () => {
    expect(checkName('Vištienos krūtinėlė be odos, virta')).toEqual([]);
    expect(checkName('').map((i) => i.kind)).toEqual(['name-empty']);
    expect(checkName('Beef, raw').length).toBeGreaterThan(0);
    expect(checkName('Sriuba NFS').map((i) => i.kind)).toContain('name-jargon');
    expect(checkName('a'.repeat(201)).map((i) => i.kind)).toContain('name-long');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The committed result files
describe('committed stage 1 CSVs', () => {
  const existing = readCsv('foods.csv');
  const selected = readCsv('stage1-foods.csv');
  const existingIds = new Set(existing.flatMap((x) => [x.fdc_id, x.selected_fdc_id]));

  it('selection has 600-900 foods with the foods.csv columns plus the new ones', () => {
    expect(selected.length).toBeGreaterThanOrEqual(600);
    expect(selected.length).toBeLessThanOrEqual(900);
    expect(Object.keys(selected[0]!)).toEqual([...STAGE1_FOODS_COLUMNS]);
    expect(Object.keys(existing[0]!).every((c) => (STAGE1_FOODS_COLUMNS as readonly string[]).includes(c))).toBe(true);
  });
  it('unique fdc_id; none of the 76 existing foods is repeated or changed', () => {
    const ids = selected.map((x) => x.fdc_id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(existingIds.has(id)).toBe(false);
    expect(existing).toHaveLength(76);
  });
  it('names: valid, unique when folded, also against the 76 and the composed dishes', () => {
    const composed = readCsv('composed.csv');
    const all = [...existing.map((x) => x.lt_name), ...selected.map((x) => x.lt_name), ...composed.map((x) => x.lt_name)];
    for (const n of all) expect(checkName(n)).toEqual([]);
    expect(new Set(all.map(foldName)).size).toBe(all.length);
  });
  it('values: required ones known, null never 0 for unknowns, label-check clean', () => {
    for (const x of selected) {
      for (const k of ['kcal', 'protein_g', 'fat_g', 'carbs_g_eu'] as const) expect(x[k]).not.toBe('');
      const v = (k: string) => (x[k] === '' ? null : Number(x[k]));
      const issues = checkNumbers({ kcal: v('kcal'), protein: v('protein_g'), fat: v('fat_g'), carbs: v('carbs_g_eu'), fiber: v('fiber_g'), sugar: v('sugar_g'), satFat: v('sat_fat_g') }, { amount: 100, unit: 'g' });
      // sugar and saturates up to 0,5 g above their total and the accepted energy exceptions are listed in stage1-review.csv
      const open = issues.filter((i) => !(x.exception ?? '').includes(i.kind) && i.kind !== 'sugar-over-carbs' && i.kind !== 'sat-over-fat');
      expect({ id: x.fdc_id, open }).toEqual({ id: x.fdc_id, open: [] });
    }
  });
  it('prep values are valid, data_type fits the dataset, name_reviewed matches name_doubt, common is within the limit', () => {
    const types: Record<string, string> = { Foundation: 'foundation', 'SR Legacy': 'sr_legacy', FNDDS: 'fndds' };
    for (const x of selected) {
      expect(['raw', 'dry', 'boiled', 'stewed', 'baked', 'grilled', 'pan_fried', 'deep_fried', 'breaded_fried', 'cured', 'processed', 'asis', 'unknown']).toContain(x.prep);
      expect(x.data_type).toBe(types[x.source]);
      expect(['true', 'false']).toContain(x.name_reviewed);
      expect(x.name_doubt === 'true' && x.name_reviewed === 'true').toBe(false);
      expect(x.food_group.length).toBeGreaterThan(0);
      expect(x.food_group.length).toBeLessThanOrEqual(60);
    }
    expect(selected.filter((x) => x.common === 'true').length + readCsv('composed.csv').filter((x) => x.common === 'true').length).toBeLessThanOrEqual(COMMON_MAX);
  });
  it('selection.csv, rejected.csv and deferred.csv are consistent with the foods file', () => {
    const sel = readCsv('stage1-selection.csv');
    expect(sel.filter((x) => x.status === 'selected').map((x) => x.fdc_id).sort()).toEqual(selected.map((x) => x.fdc_id).sort());
    const rejected = readCsv('stage1-rejected.csv');
    expect(rejected.every((x) => x.acknowledged === 'true')).toBe(true);
    for (const x of rejected) expect(x.reason).not.toBe('');
    const deferred = readCsv('deferred.csv');
    expect(deferred.length).toBe(sel.filter((x) => x.status === 'deferred').length);
    for (const x of deferred) expect(x.reason).toBe(DEFERRED_REASON);
    expect(sel.length).toBe(selected.length + rejected.length + deferred.length);
  });
  it('the doubtful-name list for the owner has at most 60 rows, all of them selected foods', () => {
    const review = readCsv('stage1-name-review.csv');
    expect(review.length).toBeGreaterThanOrEqual(40);
    expect(review.length).toBeLessThanOrEqual(60);
    const ids = new Set(selected.map((x) => x.fdc_id));
    for (const x of review) expect(ids.has(x.fdc_id)).toBe(true);
  });
  it('the owner decided 55 names: exactly those, nothing else reviewed, the rest still doubtful', () => {
    const doubts = readCsv('stage1-name-doubts.csv');
    const decided = doubts.filter((x) => x.owner_name !== '');
    expect(decided).toHaveLength(55);
    const byId = new Map(selected.map((x) => [x.fdc_id, x]));
    for (const x of decided) {
      expect(byId.get(x.fdc_id)!.lt_name).toBe(x.owner_name);
      expect(byId.get(x.fdc_id)!.name_reviewed).toBe('true');
      expect(byId.get(x.fdc_id)!.name_doubt).toBe('false');
    }
    expect(selected.filter((x) => x.name_reviewed === 'true').map((x) => x.fdc_id).sort()).toEqual(decided.map((x) => x.fdc_id).sort());
    expect(selected.filter((x) => x.name_doubt === 'true')).toHaveLength(17);
  });
  it('"rūgpienis" is not a synonym of Pasukos (buttermilk), and aliases fit the 500 character limit', () => {
    const pasukos = selected.find((x) => x.fdc_id === '167697')!;
    expect(foldName(pasukos.aliases!.split('|').join(' '))).not.toContain('rugpienis');
    for (const x of selected) expect(x.aliases!.split('|').join(' ').length).toBeLessThanOrEqual(500);
  });
  it('the corrected raw strip steak is raw and named raw', () => {
    const x = selected.find((y) => y.fdc_id === '171775')!;
    expect(x.lt_name).toBe('Jautienos nugarinė (stripas), žalia');
    expect(x.prep).toBe('raw');
  });
  it('the curated list and the reviews parse', () => {
    expect(curatedFromCsv(readCsv('stage1-curated.csv')).length).toBe(readCsv('stage1-selection.csv').length);
    expect(reviewsFromCsv(readCsv('stage1-review.csv')).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('composed Lithuanian dishes', () => {
  const foods = new Map<number, NutrientValues>();
  const names = new Map<number, string>();
  for (const f of ['foods.csv', 'stage1-foods.csv']) {
    for (const r of readCsv(f)) {
      const n = (s: string | undefined) => (s === '' || s === undefined ? null : Number(s));
      foods.set(Number(r.fdc_id), { kcal: n(r.kcal), protein_g: n(r.protein_g), fat_g: n(r.fat_g), carbs_g: n(r.carbs_g_eu), fiber_g: n(r.fiber_g), sugar_g: n(r.sugar_g), sat_fat_g: n(r.sat_fat_g), salt_g: n(r.salt_g) });
      names.set(Number(r.fdc_id), r.lt_name!);
    }
  }
  const csv = readCsv('composed.csv');
  const items = readCsv('composed-items.csv');

  it('has 30-50 dishes and the CSV equals a fresh recomputation of every dish', () => {
    expect(DISHES.length).toBeGreaterThanOrEqual(30);
    expect(DISHES.length).toBeLessThanOrEqual(50);
    expect(csv.map((x) => x.source_id)).toEqual(DISHES.map((x) => x.slug));
    for (const dish of DISHES) {
      const row = csv.find((x) => x.source_id === dish.slug)!;
      const c = composeDish(dish, (id) => foods.get(id));
      expect(Number(row.final_weight_g)).toBe(dishFinalWeightG(dish));
      for (const k of NUTRIENT_KEYS) expect(row[k] === '' ? null : Number(row[k])).toBe(c.per100[k]);
      expect(row.composition).toBe(compositionJson(dish));
    }
  });
  it('source_id pattern, data_type, licence, estimate flag, composition size', () => {
    for (const x of csv) {
      expect(x.source_id).toMatch(/^LT-[a-z0-9-]+$/);
      expect(x.data_type).toBe('composed');
      expect(x.license).toBe(LICENSE_TEXT);
      expect(x.estimated).toBe('true');
      expect(x.composition!.length).toBeLessThanOrEqual(4000);
      const comp = JSON.parse(x.composition!) as { items: { source_id: string; grams: number }[]; assumptions: string };
      expect(comp.items.length).toBeGreaterThan(0);
      expect(comp.assumptions.length).toBeGreaterThan(20);
    }
  });
  it('every ingredient exists in the base (the 76 or the selection) and is listed in composed-items.csv', () => {
    for (const dish of DISHES) {
      for (const i of dish.items) {
        expect(foods.has(i.fdc)).toBe(true);
        expect(i.grams).toBeGreaterThan(0);
      }
      expect(items.filter((x) => x.source_id === dish.slug).map((x) => Number(x.ingredient_fdc_id))).toEqual(dish.items.map((i) => i.fdc));
    }
    for (const id of Object.values(ING)) expect(foods.has(id)).toBe(true);
  });
  it('macro sum and energy rules hold for each dish (label-check)', () => {
    for (const dish of DISHES) {
      const v = composeDish(dish, (id) => foods.get(id)).per100;
      expect(v.protein_g! + v.fat_g! + v.carbs_g! + (v.fiber_g ?? 0)).toBeLessThanOrEqual(100.5);
      const issues = checkNumbers({ kcal: v.kcal, protein: v.protein_g, fat: v.fat_g, carbs: v.carbs_g, fiber: v.fiber_g, sugar: v.sugar_g, satFat: v.sat_fat_g }, { amount: 100, unit: 'g' });
      expect({ dish: dish.slug, issues }).toEqual({ dish: dish.slug, issues: [] });
    }
  });
  it('an unknown ingredient value makes the dish value null, never a smaller number', () => {
    const dish = DISHES.find((x) => x.slug === 'LT-bulviu-kugelis')!;
    const c = composeDish(dish, (id) => (id === ING.egg ? { ...foods.get(id)!, fiber_g: null } : foods.get(id)));
    expect(c.per100.fiber_g).toBeNull();
    expect(c.per100.kcal).not.toBeNull();
  });
  it('names the dishes the owner asked for', () => {
    const all = csv.map((x) => foldName(x.lt_name!)).join('|');
    for (const w of ['cepelinai', 'saltibarsciai', 'kibinai', 'balandeliai', 'kugelis', 'juoda ruginė duona', 'silkė pataluose', 'bulviniai blynai', 'vėdarai', 'šakotis', 'kotletai', 'koldūnai', 'virtiniai', 'varškės sūrelis']) {
      expect(all).toContain(foldName(w));
    }
  });
});
