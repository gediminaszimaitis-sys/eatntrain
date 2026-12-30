import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectPrep, PREP_RULES, PREP_VALUES } from '../domain/usda-prep';

const rawCases: [string, string, boolean?][] = [
  ['Chicken, broilers or fryers, breast, meat only, raw', 'raw'],
  ['Chicken, broilers or fryers, breast, meat only, cooked, roasted', 'baked'],
  ['Beef, ground, 85% lean meat / 15% fat, patty, cooked, pan-broiled', 'pan_fried'],
  ['Beef, ground, 90% lean meat / 10% fat, patty, cooked, broiled', 'grilled'],
  ['Pork, fresh, loin, whole, separable lean and fat, cooked, braised', 'stewed'],
  ['Fish, salmon, Atlantic, farmed, cooked, dry heat', 'baked'],
  ['Crustaceans, shrimp, mixed species, cooked, moist heat', 'boiled'],
  ['Egg, whole, cooked, hard-boiled', 'boiled'],
  ['Egg, whole, cooked, fried', 'pan_fried', true],
  ['Potatoes, french fried, all types, salt added in processing, frozen, home-prepared, oven heated', 'baked'],
  ['Potato, french fries, from fresh, fried in vegetable oil', 'deep_fried'],
  ['Chicken, broilers or fryers, drumstick, meat and skin, cooked, fried, batter', 'breaded_fried'],
  ['Fish, tuna, light, canned in water, drained solids', 'processed'],
  ['Cucumber, with peel, raw', 'asis'],
  ['Apples, raw, with skin', 'asis'],
  ['Broccoli, raw', 'raw'],
  ['Rice, white, long-grain, regular, raw, unenriched', 'dry'],
  ['Rice, white, long-grain, regular, cooked, unenriched, without salt', 'boiled'],
  ['Pasta, cooked, enriched, without added salt', 'boiled'],
  ['Oil, olive, salad or cooking', 'unknown'],
  ['Milk, reduced fat, fluid, 2% milkfat', 'unknown'],
  ['Cheese, cheddar', 'unknown'],
  ['Bread, whole-wheat, commercially prepared', 'unknown'],
  ['Honey', 'unknown'],
  ['Sausage, Italian, pork, mild, cooked, pan-fried', 'pan_fried'],
  ['Frankfurter, beef, unheated', 'processed'],
  ['Bacon, cooked, baked', 'baked'],
  ['Fish, herring, Atlantic, pickled', 'cured'],
  ['Fish, salmon, Atlantic, wild, smoked', 'cured'],
  ['Beans, kidney, red, mature seeds, cooked, boiled, without salt', 'boiled'],
  ['Beans, kidney, red, mature seeds, canned, drained solids', 'processed'],
  ['Lentils, mature seeds, cooked, boiled, without salt', 'boiled'],
  ['Oats (Includes foods for USDA\'s Food Distribution Program)', 'unknown', true],
  ['Spinach, raw', 'asis'],
  ['Carrots, raw', 'asis'],
  ['Beets, raw', 'raw'],
  ['Mushrooms, white, raw', 'raw'],
  ['Pork, ground, 84% lean / 16% fat, cooked, pan-browned', 'pan_fried'],
  ['Beef, brisket, cooked, braised', 'stewed'],
  ['Turkey, breast, meat only, cooked, roasted', 'baked'],
  ['Squid, mixed species, cooked, fried', 'pan_fried', true],
  ['Soup, chicken noodle, canned, prepared with equal volume water', 'processed'],
  ['Nuts, almonds', 'unknown'],
  ['Beef, cooked', 'unknown', true],
];

const cases: [string, string, boolean][] = rawCases.map(([d, p, b]) => [d, p, b === true]);

describe('detectPrep: rules table on real USDA descriptions', () => {
  it.each(cases)('%s -> %s', (description, prep, doubt) => {
    const r = detectPrep(description);
    expect({ prep: r.prep, doubt: r.doubt }).toEqual({ prep, doubt });
  });
  it('has at least 40 real descriptions here and only valid prep values in the rules', () => {
    expect(cases.length).toBeGreaterThanOrEqual(40);
    for (const [, prep] of cases) expect(PREP_VALUES).toContain(prep);
    expect(new Set(PREP_RULES.map((r) => r.id)).size).toBe(PREP_RULES.length);
  });
  it('flags an unmatched description as a doubt, not a guess', () => {
    expect(detectPrep('Zzz qqq')).toEqual({ prep: 'unknown', doubt: true, rule: 'no-rule' });
  });
});

// The 76 foods of the base before 1.9 got their prep by hand (supabase/migrations/20270108090100_reference_data_prep.sql).
const backfill = '171077 raw,171477 baked,173627 raw,172388 baked,171098 raw,171496 baked,174030 raw,171793 pan_fried,171819 raw,167818 raw,168312 raw,167849 raw,175167 raw,175168 baked,171955 raw,171956 baked,173709 processed,175116 raw,175179 raw,175180 boiled,171287 raw,173424 boiled,172183 raw,171267 unknown,171304 unknown,170894 unknown,170845 unknown,173414 unknown,171241 unknown,173430 unknown,171257 unknown,173904 dry,173905 boiled,170685 dry,170686 boiled,168877 dry,168878 boiled,169736 dry,169737 boiled,170026 raw,170440 boiled,168482 raw,168484 boiled,172688 unknown,172421 boiled,173757 boiled,173740 boiled,168409 asis,170457 asis,170393 asis,169975 asis,747447 raw,170108 asis,170000 asis,168462 asis,169249 asis,169145 raw,169291 raw,169251 raw,173944 asis,171688 asis,169917 asis,169118 asis,174683 asis,171711 asis,167762 asis,171705 asis,171413 unknown,171025 unknown,170567 unknown,170187 unknown,174266 unknown,169640 unknown,169655 unknown,170273 unknown,171890 unknown'
  .split(',').map((x) => x.split(' ') as [string, string]);

describe('detectPrep agrees with the PR 1 backfill of the 76 existing foods', () => {
  const csv = readFileSync(join(__dirname, '../../data/usda/foods.csv'), 'utf8').trim().split('\n');
  const head = csv[0]!.split(';');
  const descById = new Map(csv.slice(1).map((l) => { const c = l.split(';'); return [c[head.indexOf('fdc_id')]!, c[head.indexOf('usda_description')]!]; }));
  it('covers all 76', () => expect(backfill.length).toBe(76));
  it.each(backfill)('%s -> %s', (id, prep) => {
    const description = descById.get(id);
    expect(description).toBeDefined();
    const r = detectPrep(description!);
    expect({ prep: r.prep, doubt: r.doubt }).toEqual({ prep, doubt: false });
  });
});
