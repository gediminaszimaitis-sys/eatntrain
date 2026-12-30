/** @jest-environment node */
// The AI food list is only the "common" foods, the state comes from the prep column, and the function never breaks
// while the database still lacks the columns (old behaviour: all foods, states from food-states.ts).
import { resolveItems, validateAnswer } from '../../supabase/functions/photo-log/answer.ts';
import { PREP_STATE, buildCatalog, foodState, type CatalogFood } from '../../supabase/functions/photo-log/catalog.ts';
import { blockedByCookingMethod } from '../../supabase/functions/photo-log/cooking-methods.ts';
import { isMissingColumn, loadFoodsWith, loadReferenceRows, type FoodsClient, type ReferenceClient } from '../../supabase/functions/photo-log/load-foods.ts';

type Res = { data: Record<string, unknown>[] | null; error: { code?: string; message?: string } | null };
/** Fake reads of reference_foods: `withCommon` answers the select with common/prep, `legacy` the old select. */
function fakeRef(withCommon: Res, legacy: Res, seen: string[] = []): ReferenceClient {
  return {
    from: () => ({
      select: (cols: string) => ({
        order: () => ({ limit: () => { seen.push(`legacy:${cols}`); return Promise.resolve(legacy); } }),
        eq: (col: string, v: boolean) => ({ order: () => ({ limit: () => { seen.push(`common:${cols}:${col}=${v}`); return Promise.resolve(withCommon); } }) }),
      }),
    }),
  };
}
const noOwn = {} as FoodsClient;
const row = (n: number, name: string, prep?: string, source = `9${n}`) => ({ id: `f0000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name, name_en: null, source_id: source, ...(prep ? { prep } : {}) });
const missing = { code: '42703', message: 'column reference_foods.common does not exist' };

let logs: string[];
beforeEach(() => { logs = []; jest.spyOn(console, 'log').mockImplementation((m: string) => { logs.push(m); }); });
afterEach(() => jest.restoreAllMocks());

describe('(a) the AI list is only the common foods', () => {
  it('asks for common = true with prep, and the list holds exactly those rows', async () => {
    const seen: string[] = [];
    const { rows, mode } = await loadReferenceRows(fakeRef({ data: [row(1, 'Bulvės, virtos', 'boiled'), row(2, 'Ryžiai, žali', 'dry')], error: null }, { data: [row(1, 'x'), row(2, 'y'), row(3, 'z')], error: null }, seen));
    expect(mode).toBe('common');
    expect(seen).toEqual(['common:id, name, name_en, source_id, prep:common=true']);
    const foods = await loadFoodsWith(noOwn, rows, 'u', false);
    expect(foods.map((f) => f.name)).toEqual(['Bulvės, virtos', 'Ryžiai, žali']);
    expect(logs.join()).toContain('"catalog_mode":"common"');
  });
});

describe('(b) prep -> state', () => {
  const table: [string, 'raw' | 'cooked' | 'asis' | 'unknown'][] = [
    ['raw', 'raw'], ['dry', 'raw'],
    ['boiled', 'cooked'], ['stewed', 'cooked'], ['baked', 'cooked'], ['grilled', 'cooked'], ['pan_fried', 'cooked'], ['deep_fried', 'cooked'], ['breaded_fried', 'cooked'],
    ['asis', 'asis'], ['unknown', 'unknown'], ['processed', 'unknown'], ['cured', 'unknown'], ['something_new', 'unknown'],
  ];
  it.each(table)('prep %s -> %s', (prep, state) => {
    expect(foodState({ sourceId: '170026', prep })).toBe(state); // 170026 is "raw" in food-states.ts: prep wins
  });
  it('lists every prep value of the database', () => {
    expect(Object.keys(PREP_STATE).sort()).toEqual(['asis', 'baked', 'boiled', 'breaded_fried', 'deep_fried', 'dry', 'grilled', 'pan_fried', 'raw', 'stewed']);
  });
  it('without prep (null / absent) food-states.ts decides; an own state wins over prep', () => {
    expect(foodState({ sourceId: '170026' })).toBe('raw');
    expect(foodState({ sourceId: '170026', prep: null })).toBe('raw');
    expect(foodState({ sourceId: 'LT-new' })).toBe('unknown');
    expect(foodState({ sourceId: '1', state: 'cooked', prep: 'raw' })).toBe('cooked');
  });
  it('the catalog text shows the state from prep', async () => {
    const foods = await loadFoodsWith(noOwn, [row(1, 'Aaa', 'raw'), row(2, 'Bbb', 'baked'), row(3, 'Ccc', 'asis'), row(4, 'Ddd', 'cured')], 'u', false);
    expect(buildCatalog(foods).text.split('\n').map((l) => l.split(' | ')[2])).toEqual(['žalias / sausas', 'paruoštas / virtas', 'valgomas žalias', 'nenurodyta']);
  });
});

describe('(c) the columns are not in the database yet: old behaviour', () => {
  it('missing-column error on the new select -> all foods, state from food-states.ts', async () => {
    const seen: string[] = [];
    const legacyRows = [row(1, 'Bulvės, žalios', undefined, '170026'), row(2, 'Kita'), row(3, 'Dar kita')];
    const { rows, mode } = await loadReferenceRows(fakeRef({ data: null, error: missing }, { data: legacyRows, error: null }, seen));
    expect(mode).toBe('legacy');
    expect(seen).toEqual(['common:id, name, name_en, source_id, prep:common=true', 'legacy:id, name, name_en, source_id']);
    const foods = await loadFoodsWith(noOwn, rows, 'u', false);
    expect(foods).toHaveLength(3);
    expect(foodState(foods[0])).toBe('raw');
    expect(logs.join()).toContain('"catalog_mode":"legacy"');
  });
  it('recognises the error by code or by message', () => {
    expect(isMissingColumn({ code: '42703' })).toBe(true);
    expect(isMissingColumn({ message: 'column reference_foods.prep does not exist' })).toBe(true);
    expect(isMissingColumn({ code: '500', message: 'boom' })).toBe(false);
    expect(isMissingColumn(null)).toBe(false);
  });
});

describe('(d) no common rows: old behaviour', () => {
  it('zero common rows -> all foods', async () => {
    const { rows, mode } = await loadReferenceRows(fakeRef({ data: [], error: null }, { data: [row(1, 'A'), row(2, 'B')], error: null }));
    expect(mode).toBe('legacy');
    expect(rows).toHaveLength(2);
  });
});

describe('(e) other errors still throw', () => {
  it('another error on the new select', async () => {
    await expect(loadReferenceRows(fakeRef({ data: null, error: { code: '57014', message: 'timeout' } }, { data: [row(1, 'A')], error: null }))).rejects.toThrow('foods');
  });
  it('an error on the old select (fallback path)', async () => {
    await expect(loadReferenceRows(fakeRef({ data: null, error: missing }, { data: null, error: { message: 'x' } }))).rejects.toThrow('foods');
  });
  it('an error on the old select (empty-common path)', async () => {
    await expect(loadReferenceRows(fakeRef({ data: [], error: null }, { data: null, error: { code: '500' } }))).rejects.toThrow('foods');
  });
});

describe('(f) the frying guard reads prep', () => {
  const f = (name: string, prep: string | null): CatalogFood => ({ id: `f0000000-0000-4000-8000-${String(name.length).padStart(12, '0')}`, name, nameEn: null, sourceId: 'LT-x', prep });
  it('boiled prep is blocked for "bulvytės fri", deep_fried and breaded_fried are not', () => {
    expect(blockedByCookingMethod('bulvytės fri', f('Bulvės', 'boiled'))).toBe(true);
    expect(blockedByCookingMethod('bulvytės fri', f('Bulvės', 'raw'))).toBe(true);
    expect(blockedByCookingMethod('bulvytės fri', f('Bulvytės', 'deep_fried'))).toBe(false);
    expect(blockedByCookingMethod('paniruota vištiena', f('Vištiena', 'breaded_fried'))).toBe(false);
  });
  it('prep decides even when the name has a frying word (the name is not trusted when prep exists)', () => {
    expect(blockedByCookingMethod('bulvytės fri', f('Bulvės fried', 'boiled'))).toBe(true);
  });
  it('plain "kepta" blocks a raw/dry food only; asis and unknown are never blocked', () => {
    expect(blockedByCookingMethod('kepta mėsa', f('Mėsa', 'raw'))).toBe(true);
    expect(blockedByCookingMethod('kepta mėsa', f('Mėsa', 'baked'))).toBe(false);
    expect(blockedByCookingMethod('bulvytės fri', f('Aliejus', 'unknown'))).toBe(false);
    expect(blockedByCookingMethod('bulvytės fri', f('Obuolys', 'asis'))).toBe(false);
  });
  it('end to end: the AI picks the boiled potato for fries -> not found; the deep-fried one is kept', () => {
    const foods = [f('Bulvės, virtos', 'boiled'), f('Bulvytės fri', 'deep_fried')];
    const catalog = buildCatalog(foods);
    const num = (name: string) => catalog.text.split('\n').findIndex((l) => l.includes(` | ${name} | `)) + 1;
    const ai = (n: number) => ({ items: [{ name: 'bulvytės fri', dish_name: null, prepared: 'cooked', kind: 'food', grams: 100, catalog_number: n, alternatives: [], estimate_per_100g: null }] });
    const bad = resolveItems(validateAnswer(ai(num('Bulvės, virtos')))!.items, catalog);
    const good = resolveItems(validateAnswer(ai(num('Bulvytės fri')))!.items, catalog);
    expect(JSON.stringify(bad)).not.toContain(foods[0].id);
    expect(JSON.stringify(good)).toContain(foods[1].id);
  });
});
