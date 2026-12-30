import { dayHeaderData } from '@/features/day-header/day-header-data';
import type { DayTotals } from '@/domain/diary';
import type { Target } from '@/domain/targets';
import { knownPercent, metricView, showKnown } from '@/features/day-header/day-header-math';
import { metricLabel, overText } from '@/features/day-header/day-header-parts';
import { DAY_HEADER_EXAMPLES } from '@/features/design/day-header-preview';

describe('metricView', () => {
  it('under the goal: percent and fraction', () => {
    const v = metricView({ eaten: 1240, target: 2100 });
    expect(v).toMatchObject({ state: 'under', percent: 59, overPercent: null });
    expect(v.fraction).toBeCloseTo(0.59, 2);
  });
  it('exactly the goal is met, not over', () => {
    expect(metricView({ eaten: 2100, target: 2100 })).toMatchObject({ state: 'met', percent: 100, fraction: 1 });
  });
  it('over the goal: +12 %, a full bar', () => {
    expect(metricView({ eaten: 2350, target: 2100 })).toMatchObject({ state: 'over', percent: 112, fraction: 1, overPercent: 12, overUnderOne: false });
    expect(metricView({ eaten: 73, target: 65 })).toMatchObject({ state: 'over', overPercent: 12 });
  });
  it('over by less than 1 % is "+<1 %"', () => {
    const v = metricView({ eaten: 2101, target: 2100 });
    expect(v).toMatchObject({ state: 'over', overPercent: null, overUnderOne: true });
    expect(overText(v)).toBe('+<1\u00A0%');
  });
  it('null stays unknown, never 0', () => {
    expect(metricView({ eaten: null, target: 120 })).toEqual({ state: 'unknown', percent: null, fraction: 0, overPercent: null, overUnderOne: false });
  });
  it('a real 0 is 0 %, and no goal gives no percent', () => {
    expect(metricView({ eaten: 0, target: 2100 })).toMatchObject({ state: 'under', percent: 0, fraction: 0 });
    expect(metricView({ eaten: 500, target: null })).toMatchObject({ state: 'noGoal', percent: null });
    expect(metricView({ eaten: 500, target: 0 }).state).toBe('noGoal');
  });
});

describe('knownPercent', () => {
  it('whole percent of known entries, clamped, null without entries', () => {
    expect(knownPercent(3, 5)).toBe(60);
    expect(knownPercent(5, 5)).toBe(100);
    expect(knownPercent(0, 4)).toBe(0);
    expect(knownPercent(1, 3)).toBe(33);
    expect(knownPercent(0, 0)).toBeNull();
    expect(knownPercent(9, 5)).toBe(100);
  });
  it('only an incomplete day says it', () => {
    expect(showKnown(60)).toBe(true);
    expect(showKnown(100)).toBe(false);
    expect(showKnown(null)).toBe(false);
  });
});

describe('spoken label of a tile', () => {
  it('under, over, unknown, no goal', () => {
    const clean = (s: string) => s.replace(/[\u00A0\u202F]/g, ' ');
    expect(clean(metricLabel('kcal', { eaten: 1240, target: 2100 }))).toBe('Kalorijos 1 240 iš 2 100 kcal, 59 %');
    expect(clean(metricLabel('fat', { eaten: 73, target: 65 }))).toBe('Riebalai 73 iš 65 g, viršyta +12 %');
    expect(metricLabel('protein', { eaten: null, target: 120 })).toBe('Baltymai nežinoma');
    expect(clean(metricLabel('carbs', { eaten: 90, target: null }))).toBe('Angliavandeniai 90 g, be tikslo');
  });
});

describe('the preview examples', () => {
  it('four states: normal, near, over (kcal and fat +12 %), partly unknown (60 %)', () => {
    expect(DAY_HEADER_EXAMPLES).toHaveLength(4);
    const [normal, near, over, unknown] = DAY_HEADER_EXAMPLES;
    expect(metricView(normal.kcal).state).toBe('under');
    expect(metricView(near.kcal).percent).toBe(95);
    expect(metricView(over.kcal).overPercent).toBe(12);
    expect(metricView(over.fat).overPercent).toBe(12);
    expect(unknown.knownPercent).toBe(60);
    expect(unknown.protein.eaten).toBeNull();
  });
});

describe('dayHeaderData: the real day\'s totals and target', () => {
  const sum = (v: number | null, known: number, total: number) => ({ sum: v, known, total });
  const totalsOf = (entries: number, kcal: number | null, kcalKnown: number, protein: number | null): DayTotals => ({
    entries,
    kcal: sum(kcal, kcalKnown, entries),
    protein: sum(protein, protein === null ? 0 : kcalKnown, entries),
    fat: sum(null, 0, entries),
    carbs: sum(null, 0, entries),
    fiber: sum(null, 0, entries), sugar: sum(null, 0, entries), satFat: sum(null, 0, entries), salt: sum(null, 0, entries),
  });
  const target: Target = { id: 't', validFrom: '2026-01-01', kcal: 2100, proteinG: 120, fatG: null, carbsG: 240, waterMl: null };

  it('takes the eaten sums and the active goal as they are; no goal stays null', () => {
    const d = dayHeaderData(totalsOf(3, 1240, 3, 70), target);
    expect(d.kcal).toEqual({ eaten: 1240, target: 2100 });
    expect(d.protein).toEqual({ eaten: 70, target: 120 });
    expect(d.fat).toEqual({ eaten: null, target: null });
    expect(d.carbs).toEqual({ eaten: null, target: 240 });
    expect(d.knownPercent).toBe(100);
  });
  it('unknown stays null (never 0) and the known share is the share of entries with kcal', () => {
    const d = dayHeaderData(totalsOf(5, 980, 3, null), target);
    expect(d.protein.eaten).toBeNull();
    expect(d.knownPercent).toBe(60);
    expect(dayHeaderData(totalsOf(2, null, 0, null), target).kcal.eaten).toBeNull();
  });
  it('an empty day is a real 0, without a target everything has no goal', () => {
    const d = dayHeaderData(totalsOf(0, null, 0, null), null);
    expect(d.kcal).toEqual({ eaten: 0, target: null });
    expect(d.fat).toEqual({ eaten: 0, target: null });
    expect(d.knownPercent).toBeNull();
  });
  it('over the goal is the same +12 % as everywhere', () => {
    const v = metricView(dayHeaderData(totalsOf(4, 2350, 4, 118), target).kcal);
    expect(v).toMatchObject({ state: 'over', overPercent: 12 });
  });
});
