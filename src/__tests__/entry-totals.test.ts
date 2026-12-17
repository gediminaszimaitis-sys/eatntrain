import fixture from '../../supabase/tests/fixtures/day-totals.json';
import totalsChanges from '../../supabase/tests/fixtures/totals-changes.json';
import { localDate } from '@/domain/dates';
import { formatAmount } from '@/i18n/format';
import {
  dayTotals,
  entryTotals,
  NUTRIENT_KEYS,
  scalePer100g,
  totalsAfterChange,
  UNKNOWN_VALUES,
  type NutrientValues,
} from '@/domain/entry-totals';

const values = (partial: Partial<NutrientValues>): NutrientValues => ({ ...UNKNOWN_VALUES, ...partial });

describe('scalePer100g is exact, nothing is rounded (the same cases as supabase/tests/model.sql)', () => {
  it.each([
    [12.5, 33.3, 4.1625],
    [0.5, 1.0, 0.005],
    [0.5, 10.1, 0.0505],
    [0, 250, 0], // a real zero stays 0
    [999.9, 20000, 199980],
    [52.5, 200, 105],
    [250, 33.3, 83.25],
    [8.5, 33.3, 2.8305],
    [48, 33.3, 15.984],
    [6.5, 33.3, 2.1645],
    [1.2, 33.3, 0.3996],
    // small amounts keep their digits (salt 0,04 and 0,13 per 100 g used to become 0,0 and 0,1)
    [0.04, 100, 0.04],
    [0.13, 100, 0.13],
    [0.004, 100, 0.004],
    [0.004, 5, 0.0002],
    [0.001, 0.1, 0.000001],
  ])('%d per 100 g x %d g = %d', (per100, grams, expected) => {
    expect(scalePer100g(per100, grams)).toBe(expected);
  });

  it('unknown stays unknown', () => {
    expect(scalePer100g(null, 100)).toBeNull();
    expect(scalePer100g(100, null)).toBeNull();
    expect(scalePer100g(null, null)).toBeNull();
  });

  it('a very small amount is never turned into 0', () => {
    for (const [per100, grams] of [[0.001, 0.1], [0.004, 5], [0.01, 1]] as const) {
      expect(scalePer100g(per100, grams)).toBeGreaterThan(0);
    }
  });
});

describe('a tiny amount is shown as "<0,01", never as a real 0', () => {
  it.each([
    [null, null],
    [0, '0'],
    [0.04, '0,04'],
    [0.13, '0,13'],
    [0.004, '<0,01'],
    [0.0002, '<0,01'],
    [0.0049, '<0,01'],
    [0.01, '0,01'],
    [0.5, '0,5'],
    [1234.5678, '1\u00a0234,57'],
  ])('%s -> %s', (value, text) => {
    expect(formatAmount(value as number | null)).toBe(text);
  });

  it('follows the number of decimals asked for', () => {
    expect(formatAmount(0.04, 1)).toBe('<0,1');
    expect(formatAmount(0.04, 3)).toBe('0,04');
    expect(formatAmount(0.0004, 3)).toBe('<0,001');
    expect(formatAmount(0.0004, 0)).toBe('<1');
  });

  it('a stored tiny amount from the database formula is shown as a small amount', () => {
    expect(formatAmount(scalePer100g(0.004, 5))).toBe('<0,01');
    expect(formatAmount(scalePer100g(0.04, 5))).toBe('<0,01'); // 0,002 g
    expect(formatAmount(scalePer100g(0.04, 100))).toBe('0,04');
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

  it('adds exactly (0.1 + 0.2) and keeps tiny amounts', () => {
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


describe('what happens to the stored values when an entry is changed (the same cases as through the database API)', () => {
  type Part = { kcal?: number | null; protein_g?: number | null; salt_g?: number | null };
  type Insert = { grams: number | null; per100: Part; totals?: Part };
  type Update = { grams?: number | null; per100?: Part; totals?: Part; note?: string };

  const toState = (grams: number | null, per100: Part, totals: Part) => ({
    grams,
    per100: values(per100 as Partial<NutrientValues>),
    totals: values(totals as Partial<NutrientValues>),
  });

  it.each(totalsChanges.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const insert = c.insert as Insert;
    const update = c.update as Update;
    const first = toState(insert.grams, insert.per100, insert.totals ?? {});
    const stored = entryTotals(first.per100, first.grams, first.totals);
    const before = { ...first, totals: stored };
    const after = {
      grams: update.grams !== undefined ? update.grams : before.grams,
      per100: { ...before.per100, ...(update.per100 ?? {}) },
      totals: { ...before.totals, ...(update.totals ?? {}) },
    };
    const result = totalsAfterChange(before, after);
    for (const [key, expected] of Object.entries(c.expect)) {
      expect(result[key as keyof NutrientValues]).toBe(expected);
    }
  });

  it('covers the cases the owner asked about', () => {
    const names = totalsChanges.cases.map((c) => c.name).join('\n');
    expect(names).toMatch(/value per 100 g becomes unknown/);
    expect(names).toMatch(/typed 650 kcal without a value per 100 g survives/);
    expect(names).toMatch(/null becomes grams/);
  });
});
