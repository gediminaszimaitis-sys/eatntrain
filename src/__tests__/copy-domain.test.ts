import { addDays } from '@/domain/dates';
import { canCopyTogether, clampViewDay, COPY_MAX, entriesWord, isFutureDay, lastPlanDay, summarizeCopy } from '@/domain/copy';
import { entry } from '@/test-utils/fake-diary';

describe('copy summary: what the person reads before confirming', () => {
  it('sums only the known kcal and says how many knew it; unknown is never 0', () => {
    const s = summarizeCopy([entry({ id: 'a', kcal: 100 }), entry({ id: 'b', kcal: null }), entry({ id: 'c', kcal: 50.5, meal: 'pietus' })]);
    expect(s).toMatchObject({ count: 3, kcal: 150.5, known: 2 });
    expect(s.byMeal).toEqual({ pusryciai: 2, pietus: 1, vakariene: 0, uzkandziai: 0 });
  });
  it('is null (not 0) when no entry knows its kcal, and empty is count 0', () => {
    expect(summarizeCopy([entry({ kcal: null })]).kcal).toBeNull();
    expect(summarizeCopy([])).toMatchObject({ count: 0, kcal: null, known: 0 });
  });
});

describe('copy limits and days', () => {
  it('the database takes 1 to 60 entries at once', () => {
    expect(canCopyTogether(0)).toBe(false);
    expect(canCopyTogether(1)).toBe(true);
    expect(canCopyTogether(COPY_MAX)).toBe(true);
    expect(canCopyTogether(COPY_MAX + 1)).toBe(false);
  });
  it('a day up to a year ahead may be looked at (a plan), further falls back to today', () => {
    const today = '2026-12-16';
    expect(clampViewDay('2026-12-10', today)).toBe('2026-12-10');
    expect(clampViewDay('2026-12-17', today)).toBe('2026-12-17');
    expect(clampViewDay(lastPlanDay(today), today)).toBe(lastPlanDay(today));
    expect(clampViewDay(addDays(lastPlanDay(today), 1), today)).toBe(today);
    expect(isFutureDay('2026-12-17', today)).toBe(true);
    expect(isFutureDay(today, today)).toBe(false);
  });
  it('"the day before" is a calendar date, so the clock change does not move it (Europe/Vilnius, last Sundays of March and October)', () => {
    expect(addDays('2027-03-29', -1)).toBe('2027-03-28');
    expect(addDays('2027-03-28', -1)).toBe('2027-03-27');
    expect(addDays('2026-10-26', -1)).toBe('2026-10-25');
    expect(addDays('2026-10-25', -1)).toBe('2026-10-24');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });
  it('speaks Lithuanian numbers: 1 įrašas, 2–9 įrašai, 10–20 įrašų, 21 įrašas', () => {
    expect([1, 2, 5, 9, 10, 11, 12, 19, 20, 21, 22, 30, 31, 60].map(entriesWord)).toEqual([
      'įrašas', 'įrašai', 'įrašai', 'įrašai', 'įrašų', 'įrašų', 'įrašų', 'įrašų', 'įrašų', 'įrašas', 'įrašai', 'įrašų', 'įrašas', 'įrašų',
    ]);
  });
});
