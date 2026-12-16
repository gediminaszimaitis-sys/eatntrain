import { goalStatus, scalePer100g, sumKnown } from '@/domain/nutrition';

describe('goalStatus', () => {
  it('reports what is left', () => expect(goalStatus(2300, 1294)).toEqual({ status: 'left', amount: 1006 }));
  it('reports met at exactly the target', () => expect(goalStatus(100, 100)).toEqual({ status: 'met' }));
  it('reports a positive overshoot, never a negative number', () =>
    expect(goalStatus(2000, 2120)).toEqual({ status: 'over', amount: 120 }));
});

describe('scalePer100g', () => {
  it('scales by grams', () => expect(scalePer100g(155, 120)).toBeCloseTo(186));
  it('keeps unknown as null, not 0', () => expect(scalePer100g(null, 120)).toBeNull());
  it('keeps a real zero as 0', () => expect(scalePer100g(0, 120)).toBe(0));
});

describe('sumKnown', () => {
  it('sums only known values and counts coverage', () =>
    expect(sumKnown([1, null, 2])).toEqual({ sum: 3, known: 2, total: 3 }));
  it('returns null (not 0) when nothing is known', () =>
    expect(sumKnown([null, null])).toEqual({ sum: null, known: 0, total: 2 }));
  it('returns 0 known of 0 for an empty list', () => expect(sumKnown([])).toEqual({ sum: null, known: 0, total: 0 }));
});
