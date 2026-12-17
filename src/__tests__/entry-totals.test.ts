import fixture from '../../supabase/tests/fixtures/day-totals.json';
import { localDate } from '@/domain/dates';
import {
  dayTotals,
  entryTotals,
  NUTRIENT_KEYS,
  scalePer100g,
  UNKNOWN_VALUES,
  type NutrientValues,
} from '@/domain/entry-totals';

const values = (partial: Partial<NutrientValues>): NutrientValues => ({ ...UNKNOWN_VALUES, ...partial });

describe('scalePer100g (the same cases as supabase/tests/model.sql)', () => {
  it.each([
    [12.5, 33.3, 4.16],
    [0.5, 1.0, 0.01], // half rounds up: 0.005 -> 0.01
    [0.5, 10.1, 0.05],
    [0, 250, 0], // a real zero stays 0
    [999.9, 20000, 199980],
    [52.5, 200, 105],
    [250, 33.3, 83.25],
    [8.5, 33.3, 2.83],
    [48, 33.3, 15.98],
    [6.5, 33.3, 2.16],
    [1.2, 33.3, 0.4],
  ])('%d per 100 g x %d g = %d', (per100, grams, expected) => {
    expect(scalePer100g(per100, grams)).toBe(expected);
  });

  it('unknown stays unknown', () => {
    expect(scalePer100g(null, 100)).toBeNull();
    expect(scalePer100g(100, null)).toBeNull();
    expect(scalePer100g(null, null)).toBeNull();
  });

  it('is exact where floating point is not (1.005-like cases)', () => {
    expect(scalePer100g(10.1, 0.5)).toBe(0.05); // 0.0505
    expect(scalePer100g(0.7, 0.5)).toBe(0); // 0.0035
    expect(scalePer100g(0.7, 0.8)).toBe(0.01); // 0.0056
  });
});

describe('entryTotals', () => {
  it('"only 650 kcal is known, no grams"', () => {
    const t = entryTotals(UNKNOWN_VALUES, null, values({ kcal: 650 }));
    expect(t.kcal).toBe(650);
    for (const key of NUTRIENT_KEYS.filter((k) => k !== 'kcal')) expect(t[key]).toBeNull();
  });

  it('known grams and values per 100 g: computed, and replace a wrong given value', () => {
    const t = entryTotals(values({ kcal: 52.5, protein_g: 0.3 }), 200, values({ kcal: 999, fiber_g: 3 }));
    expect(t).toEqual(values({ kcal: 105, protein_g: 0.6, fiber_g: 3 }));
  });

  it('known grams but nothing per 100 g: the given values stay', () => {
    expect(entryTotals(UNKNOWN_VALUES, 120, values({ kcal: 300 })).kcal).toBe(300);
  });

  it('unknown grams: the given values are the answer, per 100 g is not used', () => {
    expect(entryTotals(values({ kcal: 500 }), null, UNKNOWN_VALUES).kcal).toBeNull();
  });
});

describe('dayTotals (the shared fixture; the database gives the same through the API)', () => {
  const entries = fixture.entries.map((e) => ({
    deleted: 'deleted' in e && e.deleted === true,
    totals: entryTotals(
      values(e.per100 as Partial<NutrientValues>),
      e.grams,
      values(e.given as Partial<NutrientValues>),
    ),
  }));

  it('adds only known values, ignores deleted entries, and says how much was known', () => {
    expect(dayTotals(entries)).toEqual(fixture.expected);
  });

  it('a nutrient nobody knows is null, not 0', () => {
    const t = dayTotals(entries);
    expect(t.values.sat_fat_g).toEqual({ sum: null, known: 0 });
  });

  it('an empty day', () => {
    const t = dayTotals([]);
    expect(t.entries).toBe(0);
    for (const key of NUTRIENT_KEYS) expect(t.values[key]).toEqual({ sum: null, known: 0 });
  });

  it('a day with only deleted entries is empty', () => {
    expect(dayTotals(entries.map((e) => ({ ...e, deleted: true }))).entries).toBe(0);
  });

  it('adds cents exactly (0.1 + 0.2)', () => {
    const t = dayTotals([{ totals: values({ kcal: 0.1 }) }, { totals: values({ kcal: 0.2 }) }]);
    expect(t.values.kcal.sum).toBe(0.3);
  });
});

describe('the diary day in Europe/Vilnius (the same instants as supabase/tests/model.sql)', () => {
  it.each([
    ['2027-01-15T21:59:59Z', '2027-01-15'],
    ['2027-01-15T22:00:00Z', '2027-01-16'],
    ['2027-06-14T20:59:59Z', '2027-06-14'],
    ['2027-06-14T21:00:00Z', '2027-06-15'],
    ['2027-03-27T21:59:59Z', '2027-03-27'],
    ['2027-03-27T22:00:00Z', '2027-03-28'],
    ['2027-03-28T00:59:59Z', '2027-03-28'],
    ['2027-03-28T01:00:00Z', '2027-03-28'],
    ['2027-03-28T20:59:59Z', '2027-03-28'],
    ['2027-03-28T21:00:00Z', '2027-03-29'],
    ['2027-10-30T20:59:59Z', '2027-10-30'],
    ['2027-10-30T21:00:00Z', '2027-10-31'],
    ['2027-10-31T00:59:59Z', '2027-10-31'],
    ['2027-10-31T01:00:00Z', '2027-10-31'],
    ['2027-10-31T21:59:59Z', '2027-10-31'],
    ['2027-10-31T22:00:00Z', '2027-11-01'],
  ])('%s -> %s', (instant, expected) => {
    expect(localDate(new Date(instant))).toBe(expected);
  });
});
