import { render, screen } from '@testing-library/react-native';

import { ProgressRing, ringLineCandidates, ringText } from '@/components/ui/progress-ring';
import { fitFontSize, monoEm, arcDash, haloDash, HALO_PAD, ringModel, ringTextPlan, RING_LINE_MIN, RING_NUMBER_MIN, RING_SAFE_WIDTH, type RingLine } from '@/components/ui/ring-math';
import { STROKE } from '@/theme/shapes';
import { tokens } from '@/theme/tokens';
import { contrastRatio } from '@/theme/contrast';

const plain = (s: string) => s.replace(/[\u00A0\u202F]/g, ' ');

describe('ringModel: the overshoot arc', () => {
  it('under and exactly at the goal is not over', () => {
    for (const v of [0, 1450, 1999.9, 2000]) {
      const m = ringModel(v, 2000);
      expect(m.isOver).toBe(false);
      expect(m.overFraction).toBe(0);
      expect(m.overPercent).toBeNull();
    }
    expect(ringModel(2000, 2000).fraction).toBe(1);
  });
  it('percent boundaries: below 1 % is "<1 %", 1 % and up is rounded', () => {
    expect(ringModel(2001, 2000)).toMatchObject({ isOver: true, overUnderOnePercent: true, overPercent: null });
    expect(ringModel(2019, 2000)).toMatchObject({ overUnderOnePercent: true }); // 0.95 %
    expect(ringModel(2020, 2000)).toMatchObject({ overUnderOnePercent: false, overPercent: 1 });
    expect(ringModel(2135, 2000)).toMatchObject({ overPercent: 7, overAmount: 135 });
    expect(ringModel(2139, 2000).overPercent).toBe(7); // 6.95
    expect(ringModel(4500, 2000).overPercent).toBe(125);
  });
  it('arc length is the exceeded share, capped at a full second turn', () => {
    expect(ringModel(2500, 2000).overFraction).toBeCloseTo(0.25, 10);
    expect(ringModel(4000, 2000).overFraction).toBe(1);
    expect(ringModel(12345, 2000).overFraction).toBe(1);
    expect(ringModel(12345, 2000).overPercent).toBe(517);
  });
  it('no goal (null or 0) is never over and never a guess', () => {
    for (const g of [null, 0]) expect(ringModel(500, g)).toMatchObject({ hasGoal: false, fraction: 0, isOver: false, overFraction: 0 });
  });
});

describe('arcDash and haloDash', () => {
  it('arcDash draws exactly the arc (solid) and then a gap as long as the circle', () => {
    expect(arcDash(100, 500)).toEqual([100, 500]);
    expect(arcDash(0, 500)).toEqual([0, 500]);
    expect(arcDash(900, 500)).toEqual([500, 500]); // never more than a turn
  });
  it('the end gaps: one dash from 12 o clock to the arc end + pad, one pad-long dash just before 12 o clock; all of it adds up to the circle', () => {
    const c = 500;
    const h = haloDash(100, c);
    expect(h.dash).toEqual([100 + HALO_PAD, c - 100 - 2 * HALO_PAD, HALO_PAD, 0]);
    expect(h.dash.reduce((x, y) => x + y, 0)).toBe(c);
    expect(h.offset).toBe(0);
    expect(HALO_PAD).toBeGreaterThanOrEqual(2);
    expect(HALO_PAD).toBeLessThanOrEqual(3);
  });
  it('a full turn needs no ends: a solid full halo, no shift', () => {
    expect(haloDash(500, 500)).toEqual({ dash: [500, 500], offset: 0 });
    expect(haloDash(800, 500)).toEqual({ dash: [500, 500], offset: 0 });
  });
  it('an arc almost a full turn: the halo never gets longer than the circle', () => {
    const h = haloDash(496, 500);
    expect(h.dash.every((x) => x >= 0)).toBe(true);
    expect(h.dash.reduce((x, y) => x + y, 0)).toBeLessThanOrEqual(1000);
  });
});

describe('screen reader text', () => {
  it('says value, goal, amount over and percent', () => {
    expect(plain(ringText(2135, 2000, 'kcal'))).toBe('2 135 iš 2 000 kcal, viršyta 135 kcal, 7 procentai');
    expect(plain(ringText(2420, 2000, 'kcal'))).toBe('2 420 iš 2 000 kcal, viršyta 420 kcal, 21 procentas');
    expect(plain(ringText(2002, 2000, 'kcal'))).toBe('2 002 iš 2 000 kcal, viršyta 2 kcal, mažiau nei 1 procentas');
    expect(plain(ringText(2000, 2000, 'kcal'))).toBe('2 000 iš 2 000 kcal');
    expect(plain(ringText(0, 2000, 'kcal'))).toBe('0 iš 2 000 kcal');
    expect(ringText(900, null, 'kcal')).toBe('900 kcal, be tikslo');
  });
  it('the line under the number', () => {
    const texts = (v: number, g: number | null) => ringLineCandidates(v, g, 'kcal').map((l) => plain(l.text));
    expect(texts(2135, 2000)).toEqual(['+135 kcal · +7 %', '+7 %']);
    expect(texts(2001, 2000)).toEqual(['+1 kcal · +<1 %', '+<1 %']);
    expect(texts(1450, 2000)).toEqual(['iš 2 000 kcal', 'iš 2 000']);
    expect(texts(1450, null)).toEqual(['be tikslo']);
  });
  it('the ring itself carries the text as its label', async () => {
    await render(<ProgressRing value={2135} goal={2000} unit="kcal" />);
    expect(screen.getByRole('progressbar').props.accessibilityLabel).toBe(ringText(2135, 2000, 'kcal'));
  });
});

describe('fitFontSize', () => {
  it('shrinks to fit and reports when even the smallest does not', () => {
    expect(fitFontSize('12345', 100, { min: 12, max: 40, advance: 0.6 })).toEqual({ size: 33, fits: true });
    expect(fitFontSize('1', 100, { min: 12, max: 40, advance: 0.6 })).toEqual({ size: 40, fits: true });
    expect(fitFontSize('1234567890', 50, { min: 12, max: 40, advance: 0.6 }).fits).toBe(false);
  });
});

describe('ringTextPlan: everything stays in the inner circle', () => {
  const cases: [number, string, RingLine[]][] = [];
  for (const size of [176, 140]) {
    for (const [v, g] of [[0, 2000], [1450, 2000], [2000, 2000], [2135, 2000], [4500, 2000], [12345, 2000], [1450, null]] as const) {
      const lines = ringLineCandidates(v, g, 'kcal');
      cases.push([size, String(v), lines]);
    }
  }
  it.each(cases)('size %i, value %s', (size, v, lines) => {
    const numberText = plain(v).length ? new Intl.NumberFormat('lt-LT').format(Number(v)) : v;
    const plan = ringTextPlan(size, numberText, lines);
    expect(plan.fits).toBe(true);
    expect(plan.numberSize).toBeGreaterThanOrEqual(RING_NUMBER_MIN);
    expect(plan.lineSize).toBeGreaterThanOrEqual(RING_LINE_MIN);
    const inner = size - 2 * STROKE.ring;
    expect(monoEm(numberText) * plan.numberSize).toBeLessThanOrEqual(inner * RING_SAFE_WIDTH + 0.01);
  });
  it('12 345 fits at size 140 without shrinking below 24', () => {
    expect(ringTextPlan(140, '12 345', ringLineCandidates(12345, 2000, 'kcal')).numberSize).toBeGreaterThanOrEqual(24);
  });
  it('the long over line is kept at 176 (with its icon, at the smallest font if needed); at 140 it falls back to the short one', () => {
    const p176 = ringTextPlan(176, '2 135', ringLineCandidates(2135, 2000, 'kcal'));
    expect(plain(p176.lineText)).toBe('+135 kcal · +7 %');
    expect(p176.withIcon).toBe(true);
    expect(p176.lineSize).toBeGreaterThanOrEqual(RING_LINE_MIN);
    const plan = ringTextPlan(140, '12 345', ringLineCandidates(12345, 2000, 'kcal'));
    expect(plain(plan.lineText)).toBe('+517 %');
  });
});

describe('the over colour', () => {
  it.each(['light', 'dark'] as const)('%s: readable as text and as an arc on the track', (name) => {
    const c = tokens[name].color;
    expect(contrastRatio(c.over, c.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.over, c.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.over, c.line)).toBeGreaterThanOrEqual(3);
  });
});

describe('the over line NEVER goes without its icon (the owner: status is not colour only)', () => {
  const cases: [string, number, number][] = [['+<1 %', 2001, 2000], ['+7 %', 2135, 2000], ['+125 %', 4500, 2000], ['+517 %', 12345, 2000], ['+1 %', 2020, 2000]];
  it.each(cases)('%s: every candidate and the planned line have the icon at 176 and 140', (_n, value, goal) => {
    for (const l of ringLineCandidates(value, goal, 'kcal')) expect(l.icon).toBe(true);
    for (const size of [176, 140]) {
      const plan = ringTextPlan(size, String(value), ringLineCandidates(value, goal, 'kcal'));
      expect(plan.withIcon).toBe(true);
      expect(plan.iconSize).toBeGreaterThan(0);
      expect(plan.fits).toBe(true);
    }
  });
  it('a line that is not over has no icon', () => {
    for (const l of ringLineCandidates(1450, 2000, 'kcal')) expect(l.icon).toBe(false);
  });
});
