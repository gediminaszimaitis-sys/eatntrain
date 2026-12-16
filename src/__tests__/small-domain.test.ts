import { defaultMealForHour, isMealId } from '@/domain/meals';
import { matchesQuery } from '@/domain/search';
import { smoothTrend, trendChange, trendSeries } from '@/domain/trend';

describe('meals', () => {
  it.each([[7, 'pusryciai'], [12, 'pietus'], [18, 'vakariene'], [22, 'uzkandziai'], [0, 'pusryciai']])('hour %p → %p', (h, m) =>
    expect(defaultMealForHour(h)).toBe(m));
  it('validates meal ids', () => {
    expect(isMealId('pietus')).toBe(true);
    expect(isMealId('brunch')).toBe(false);
    expect(isMealId(undefined)).toBe(false);
  });
});

describe('search', () => {
  it('finds names without Lithuanian letters', () => {
    expect(matchesQuery('Kiaušinis virtas', 'kiausinis')).toBe(true);
    expect(matchesQuery('Lašiša, kepta', 'LASISA')).toBe(true);
    expect(matchesQuery('Obuolys', 'pica')).toBe(false);
  });
  it('matches everything for an empty query', () => expect(matchesQuery('Obuolys', '  ')).toBe(true));
});

describe('trend', () => {
  it('smooths toward new values', () => {
    const t = smoothTrend([100, 90]);
    expect(t[0]).toBe(100);
    expect(t[1]).toBeCloseTo(98);
  });
  it('carries the trend over missing days', () => {
    const t = trendSeries([null, 100, null, 90]);
    expect(t[0]).toBeNull();
    expect(t[1]).toBe(100);
    expect(t[2]).toBe(100);
    expect(t[3]).toBeCloseTo(98);
  });
  it('measures change over the last days', () => {
    expect(trendChange([10, 9, 8, 7], 2)).toBe(-2);
    expect(trendChange([10], 7)).toBe(0);
  });
});
