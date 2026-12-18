import {
  defaultPortion, amountGrams, parseAmountInput, repeatAmount, toDayTotals, toDiaryEntry, unverifiedKcal, type DiaryEntryRow } from '@/domain/diary';
import { entry, EGG_PORTIONS, recentFood } from '@/test-utils/fake-diary';

const row = (over: Partial<DiaryEntryRow> = {}): DiaryEntryRow => ({
  id: 'e1', client_id: 'c1', batch_id: null, local_date: '2026-12-16', meal: 'pietus', name: 'X', reference_food_id: null, confidence: 'verified', note: null,
  grams: '100.0', portion_label: null, portion_count: null, kcal: '143.000000', protein_g: null, fat_g: '0', carbs_g: null, fiber_g: null, sugar_g: null,
  sat_fat_g: null, salt_g: null, deleted_at: null, ...over,
});

describe('entries from the database', () => {
  it('turns strings into numbers, keeps unknown as null and a real 0 as 0', () => {
    const e = toDiaryEntry(row());
    expect(e.grams).toBe(100);
    expect(e.kcal).toBe(143);
    expect(e.protein).toBeNull();
    expect(e.fat).toBe(0);
    expect(e.deleted).toBe(false);
  });
  it('treats an odd confidence as the least trusted and a deleted row as deleted', () => {
    expect(toDiaryEntry(row({ confidence: 'weird' })).confidence).toBe('unclear');
    expect(toDiaryEntry(row({ deleted_at: '2026-12-16T10:00:00Z' })).deleted).toBe(true);
  });
});

describe('day sums', () => {
  it('keeps "nothing known" as null and says how many entries knew each value', () => {
    const t = toDayTotals({
      entries: 3, kcal: '300', kcal_known: 3, protein_g: '20', protein_g_known: 2, fat_g: null, fat_g_known: 0, carbs_g: null, carbs_g_known: 0,
      fiber_g: null, fiber_g_known: 0, sugar_g: null, sugar_g_known: 0, sat_fat_g: null, sat_fat_g_known: 0, salt_g: null, salt_g_known: 0,
    });
    expect(t.kcal).toEqual({ sum: 300, known: 3, total: 3 });
    expect(t.protein).toEqual({ sum: 20, known: 2, total: 3 });
    expect(t.fat).toEqual({ sum: null, known: 0, total: 3 });
  });
  it('an empty day has no entries and no sums (null, not 0)', () => {
    const t = toDayTotals(undefined);
    expect(t.entries).toBe(0);
    expect(t.kcal.sum).toBeNull();
  });
  it('unverified kcal counts only entries that are not "Patikrinta", and counts unknown ones separately', () => {
    const list = [entry({ confidence: 'verified', kcal: 100 }), entry({ confidence: 'estimated', kcal: 50 }), entry({ confidence: 'unclear', kcal: null })];
    expect(unverifiedKcal(list)).toEqual({ kcal: 50, unknown: 1 });
  });
});

describe('the amount "+" repeats', () => {
  it('the same portion and count when the portion still weighs the same', () => {
    const a = repeatAmount(recentFood({ lastGrams: 100, lastPortionLabel: 'kiaušinis, M dydis', lastPortionCount: 2 }), EGG_PORTIONS);
    expect(a).toMatchObject({ kind: 'portion', count: 2 });
    expect(amountGrams(a!)).toBe(100);
  });
  it('the same grams when the portion is gone or weighs something else (never a quietly different amount)', () => {
    expect(repeatAmount(recentFood({ lastGrams: 100, lastPortionLabel: 'kiaušinis, M dydis', lastPortionCount: 2 }), [])).toEqual({ kind: 'grams', grams: 100 });
    expect(repeatAmount(recentFood({ lastGrams: 100, lastPortionLabel: 'kiaušinis, M dydis', lastPortionCount: 2 }), [{ id: 'x', label: 'kiaušinis, M dydis', grams: 60 }])).toEqual({ kind: 'grams', grams: 100 });
  });
  it('plain grams stay grams; no grams means no automatic amount', () => {
    expect(repeatAmount(recentFood({ lastGrams: 85.5 }), EGG_PORTIONS)).toEqual({ kind: 'grams', grams: 85.5 });
    expect(repeatAmount(recentFood({ lastGrams: null }), EGG_PORTIONS)).toBeNull();
  });
});

describe('typed amounts', () => {
  it.each([
    ['120', 120], ['120,5', 120.5], [' 7 ', 7], ['0,05', null], ['0', null], ['', null], ['abc', null], ['-5', null], ['20001', null], ['1e3', null], ['120,55', null], ['120,50', null],
  ])('%s', (text, expected) => expect(parseAmountInput(text, 20000, 1)).toBe(expected));
});

describe('defaultPortion', () => {
  const mk = (...labels: string[]) => labels.map((label, i) => ({ id: `p${i}`, label, grams: 10 + i }));
  const pick = (...labels: string[]) => defaultPortion(mk(...labels))?.label ?? null;
  it('chooses the usual portion, never just the smallest', () => {
    expect(pick('kiaušinis, S dydis', 'kiaušinis, M dydis', 'kiaušinis, L dydis', 'kiaušinis, XL dydis')).toBe('kiaušinis, M dydis');
    expect(pick('bananas, mažas (be žievės)', 'bananas, vidutinis (be žievės)', 'bananas, didelis (be žievės)')).toBe('bananas, vidutinis (be žievės)');
    expect(pick('obuolys, mažas', 'obuolys, vidutinis', 'obuolys, didelis')).toBe('obuolys, vidutinis');
    expect(pick('arbatinis šaukštelis', 'valgomasis šaukštas')).toBe('valgomasis šaukštas');
    expect(pick('duonos riekė')).toBe('duonos riekė');
  });
  it('chooses nothing for other products with several portions', () => {
    expect(pick('puodelis', 'gabalas', 'porcija')).toBeNull();
    expect(pick('mažas', 'didelis')).toBeNull();
    expect(defaultPortion([])).toBeNull();
  });
});
