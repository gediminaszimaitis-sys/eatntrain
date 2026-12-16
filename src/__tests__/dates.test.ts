import { addDays, dayOfMonth, localDate, localHour, monthIndex, weekdayIndex } from '@/domain/dates';

describe('dates (Europe/Vilnius)', () => {
  it('uses the local day, not the UTC day', () => {
    // 22:30 UTC on 16 Dec is already 00:30 on 17 Dec in Vilnius (UTC+2).
    expect(localDate(new Date('2026-12-16T22:30:00Z'))).toBe('2026-12-17');
    expect(localDate(new Date('2026-12-16T21:59:00Z'))).toBe('2026-12-16');
  });
  it('handles summer time (UTC+3)', () => {
    expect(localDate(new Date('2026-07-01T21:30:00Z'))).toBe('2026-07-02');
    expect(localHour(new Date('2026-07-01T09:00:00Z'))).toBe(12);
  });
  it('returns the local hour in 0–23', () => expect(localHour(new Date('2026-12-16T22:30:00Z'))).toBe(0));
  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('gives weekday, month and day', () => {
    expect(weekdayIndex('2026-12-16')).toBe(3); // Wednesday
    expect(monthIndex('2026-12-16')).toBe(11);
    expect(dayOfMonth('2026-12-16')).toBe(16);
  });
});
