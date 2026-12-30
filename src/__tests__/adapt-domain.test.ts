import {
  adaptTargets, MAX_STEP_KCAL, renderReason, weeklyInputsJson, type AdaptInput, type AdaptProfile, type AdaptResult, type CurrentTarget, type Suggestion,
} from '@/domain/adapt';
import { addDays } from '@/domain/dates';
import { bmrOf, macrosFor, weeklyLossPct, type Goal } from '@/domain/goals';
import type { IntakeEntry } from '@/domain/intake-days';
import type { Measurement } from '@/domain/measurements';
import { lt } from '@/i18n/lt';

// made-up person: a man, 180 cm, born 1990 (37 in 2027): the resting energy at 80 kg is 10·80 + 6.25·180 − 5·37 + 5 = 1 745 kcal
const TODAY = '2027-03-01'; // a Monday; the window ends 2027-02-28
const END = '2027-02-28';
const profile = (over: Partial<AdaptProfile> = {}): AdaptProfile => ({ heightCm: 180, birthYear: 1990, sex: 'male', goal: 'lose', ratePct: 0.5, ...over });
const target = (over: Partial<CurrentTarget> = {}): CurrentTarget => ({
  validFrom: '2027-02-01', kcal: 2000, proteinG: 160, fatG: 55.6, carbsG: 200, waterMl: 2400, source: 'auto', ...over,
});

const windowStart = (n: number): string => addDays(END, -(n - 1));
const dayList = (n: number): string[] => Array.from({ length: n }, (_, i) => addDays(windowStart(n), i));

/** Three entries a day that add up to `kcal`. */
const dayEntries = (date: string, kcal: number): IntakeEntry[] => {
  const a = Math.round(kcal / 3);
  return [{ localDate: date, kcal: a }, { localDate: date, kcal: a }, { localDate: date, kcal: kcal - 2 * a }];
};
/** `n` days up to yesterday, `logged(i)` says which are logged (i = 0 is the first day). */
const intake = (avg: number, n = 28, logged: (i: number) => boolean = () => true): IntakeEntry[] =>
  dayList(n).flatMap((d, i) => (logged(i) ? dayEntries(d, avg) : []));

let seq = 0;
const weigh = (date: string, kg: number): Measurement => ({
  id: `w${++seq}`, kind: 'weight', amount: kg * 1000, localDate: date, measuredAt: `${date}T07:00:00.000Z`, clientId: `c${seq}`, source: 'manual',
});
/**
 * Weigh-ins whose smoothed trend moves in a straight line from `startKg` (the day before the window) to `endKg` (the last day of the window):
 * every raw value is worked out backwards from the smoothing (trend = 0.2 · raw + 0.8 · previous trend), so the change is exact.
 */
const linearWeights = (startKg: number, endKg: number, n = 28): Measurement[] => {
  const out: Measurement[] = [];
  const first = addDays(windowStart(n), -31);
  for (let d = first; d < windowStart(n); d = addDays(d, 1)) out.push(weigh(d, startKg)); // history: constant, so the trend before the window is startKg
  let prev = startKg;
  dayList(n).forEach((d, i) => {
    const t = startKg + ((endKg - startKg) * (i + 1)) / n;
    out.push(weigh(d, (t - 0.8 * prev) / 0.2));
    prev = t;
  });
  return out;
};
/** Constant weight, only on the given days of the window (1 = the first day); and, if wanted, also the history before it. */
const sparseWeights = (kg: number, windowDaysIdx: number[], n = 28, history = true): Measurement[] => {
  const out: Measurement[] = [];
  if (history) for (let k = 1; k <= 31; k++) out.push(weigh(addDays(windowStart(n), -k), kg));
  for (const i of windowDaysIdx) out.push(weigh(addDays(windowStart(n), i - 1), kg));
  return out;
};

const base = (over: Partial<AdaptInput> = {}): AdaptInput => ({
  today: TODAY, entries: intake(2300), weights: linearWeights(81, 80), profile: profile(), target: target(), ...over,
});
const suggest = (r: AdaptResult): Suggestion => {
  if (r.status !== 'suggest') throw new Error(`expected a suggestion, got ${r.status}`);
  return r;
};

describe('the worked example of the owner: 2 300 kcal, trend −1,0 kg in 28 days → 2 575 → 2 135', () => {
  const r = suggest(adaptTargets(base()));
  it('measures the energy use and suggests the A1 rule with it, inside the step limit', () => {
    expect(r.evidence.avgKcal).toBe(2300);
    expect(r.evidence.weightStartKg).toBe(81);
    expect(r.evidence.weightEndKg).toBe(80);
    expect(r.evidence.weightChangeKg).toBe(-1);
    expect(r.evidence.tdee).toBe(2575); // 2 300 + 1,0 · 7 700 / 28 = 2 300 + 275
    expect(r.idealKcal).toBe(2135); // 2 575 − 0,5 % · 80 kg · 7 700 / 7 = 2 575 − 440
    expect(r.kcal).toBe(2135);
    expect(r.previousKcal).toBe(2000);
    expect(r.stepLimited).toBe(false); // +135 is inside ±150
    expect(r.clamp).toBeNull();
    expect(r.evidence.bmr).toBe(1745);
    expect(r.evidence.windowDays).toBe(28);
    expect(r.evidence.windowStart).toBe('2027-02-01');
    expect(r.evidence.windowEnd).toBe(END);
    expect(r.evidence.countedDays).toBe(28);
    expect(r.evidence.excluded).toEqual({ days: 0, unknownKcal: 0, notLogged: 0, tinyDay: 0, noEntries: 0 });
  });
  it('an automatic target gets all macros from the A1 formula; water stays', () => {
    const m = macrosFor(2135, 80, 'lose');
    expect([r.proteinG, r.fatG, r.carbsG]).toEqual([m.proteinG, m.fatG, m.carbsG]);
    expect(r.waterMl).toBe(2400);
    expect(r.macrosClamp).toBeNull();
  });
  it('the reason says how many days were counted and not counted, the numbers and the change', () => {
    const text = renderReason(r, lt.advisor.adapt);
    expect(text).toBe(
      'Per 28 d.: įskaičiuota dienų – 28, neįskaičiuota – 0. Vidutiniškai suvalgyta 2\u202F300 kcal per dieną, svoris sumažėjo 1 kg, tad sąnaudos ≈ 2\u202F575 kcal per dieną. '
        + 'Kalorijų tikslas keičiamas 2\u202F000 → 2\u202F135 kcal.',
    );
    expect(text.length).toBeLessThanOrEqual(500);
  });
  it('saves the numbers it rests on (small, kind "weekly")', () => {
    const j = weeklyInputsJson(r);
    expect(j).toMatchObject({ kind: 'weekly', window_days: 28, counted_days: 28, excluded_days: 0, avg_kcal: 2300, weight_start_g: 81000, weight_end_g: 80000, tdee: 2575, previous_kcal: 2000, ideal_kcal: 2135, goal: 'lose', rate_pct: 0.5, step_limited: false, clamp: null });
    expect(JSON.stringify(j).length).toBeLessThan(2000);
  });
  it('is the same on every call (no hidden state)', () => {
    expect(adaptTargets(base())).toEqual(adaptTargets(base()));
  });
});

describe('the step limit (±150 kcal)', () => {
  it('current 1 800: the formula asks 2 135, the suggestion is 1 950 and says it was limited', () => {
    const r = suggest(adaptTargets(base({ target: target({ kcal: 1800 }) })));
    expect(r.idealKcal).toBe(2135);
    expect(r.kcal).toBe(1950);
    expect(r.stepLimited).toBe(true);
    expect(renderReason(r, lt.advisor.adapt)).toContain('Vienu žingsniu keičiama ne daugiau kaip 150 kcal.');
  });
  it('works downwards too: current 2 400 → 2 250', () => {
    const r = suggest(adaptTargets(base({ target: target({ kcal: 2400 }) })));
    expect(r.kcal).toBe(2250);
    expect(r.stepLimited).toBe(true);
  });
  it('exactly 150 away is not "limited"', () => {
    const r = suggest(adaptTargets(base({ target: target({ kcal: 1985 }) })));
    expect(r.kcal).toBe(2135);
    expect(r.stepLimited).toBe(false);
    expect(MAX_STEP_KCAL).toBe(150);
  });
});

describe('the floors win over the step limit (they are safety)', () => {
  it('1 % of body weight per week: use 3 000, current 1 700 would step to 1 850 (a loss of 1,4 %), so it goes to 2 120', () => {
    const r = suggest(adaptTargets(base({ entries: intake(3000), weights: sparseWeights(80, [1, 8, 15, 22, 28]), target: target({ kcal: 1700 }) })));
    expect(r.evidence.tdee).toBe(3000);
    expect(r.idealKcal).toBe(2560); // 3 000 − 440
    expect(r.kcal).toBe(2120); // 3 000 − 1 % · 80 · 1 100: more than the +150 step, because the loss limit is safety
    expect(r.clamp).toBe('rate_cap');
    expect(r.stepLimited).toBe(true);
    expect(weeklyLossPct(3000, r.kcal, 80)).toBeLessThanOrEqual(1);
    expect(r.effectiveRatePct).toBeLessThanOrEqual(1);
    expect(renderReason(r, lt.advisor.adapt)).toContain('sparčiau nei 1 % per savaitę');
  });
  it('the resting energy also wins over the step: current 1 500 → 1 745, not 1 650', () => {
    const r = suggest(adaptTargets(base({ target: target({ kcal: 1500 }) })));
    expect(r.kcal).toBe(1745);
    expect(r.clamp).toBe('bmr');
    expect(r.stepLimited).toBe(true);
  });
  it('never below the resting energy: use 1 800, loses 0,5 % → the formula asks 1 360, the target is 1 745', () => {
    const r = suggest(adaptTargets(base({ entries: intake(1800), weights: sparseWeights(80, [1, 8, 15, 22, 28]), target: target({ kcal: 1800 }) })));
    expect(r.evidence.tdee).toBe(1800);
    expect(r.kcal).toBe(1745);
    expect(r.clamp).toBe('bmr');
    expect(r.stepLimited).toBe(false);
    expect(renderReason(r, lt.advisor.adapt)).toContain('ramybės energijos');
  });
});

describe('"the target fits": under 50 kcal is no change', () => {
  it.each([[2100], [2086], [2184]])('current %i: no suggestion', (kcal) => {
    const r = adaptTargets(base({ target: target({ kcal }) }));
    expect(r.status).toBe('ok_no_change');
    if (r.status === 'ok_no_change') {
      expect(r.kcal).toBe(kcal);
      expect(r.idealKcal).toBe(2135);
      expect(r.evidence.tdee).toBe(2575);
    }
  });
  it('50 kcal away is a suggestion', () => {
    expect(adaptTargets(base({ target: target({ kcal: 2085 }) })).status).toBe('suggest');
    expect(adaptTargets(base({ target: target({ kcal: 2185 }) })).status).toBe('suggest');
  });
});

describe('too soon, and no target', () => {
  it('not within 7 days after the current target started', () => {
    expect(adaptTargets(base({ target: target({ validFrom: '2027-02-23' }) }))).toEqual({ status: 'too_soon', availableFrom: '2027-03-02' });
    expect(adaptTargets(base({ target: target({ validFrom: '2027-03-01' }) }))).toEqual({ status: 'too_soon', availableFrom: '2027-03-08' });
    expect(adaptTargets(base({ target: target({ validFrom: '2027-02-22' }) })).status).toBe('suggest'); // exactly 7 days
  });
  it('without a kcal target there is nothing to adjust', () => {
    expect(adaptTargets(base({ target: null }))).toEqual({ status: 'no_target' });
    expect(adaptTargets(base({ target: target({ kcal: null }) }))).toEqual({ status: 'no_target' });
  });
});

describe('macros of an own (manual) target', () => {
  it('protein stays, fat is 25 % of the new kcal, carbohydrate the rest; water stays', () => {
    const r = suggest(adaptTargets(base({ target: target({ source: 'manual', proteinG: 170, waterMl: 3000 }) })));
    expect(r.kcal).toBe(2135);
    expect(r.proteinG).toBe(170);
    expect(r.fatG).toBe(59.3); // 2 135 · 0,25 / 9
    expect(r.carbsG).toBe(Math.round(((2135 - 170 * 4 - (2135 * 0.25)) / 4) * 10) / 10);
    expect(r.waterMl).toBe(3000);
    expect(r.macrosClamp).toBeNull();
  });
  it('an old target without a source is treated as the person\'s own', () => {
    const r = suggest(adaptTargets(base({ target: target({ source: null, proteinG: 150 }) })));
    expect(r.proteinG).toBe(150);
  });
  it('protein and fat that do not fit the kcal: fat is cut (reported); protein over the kcal: reported', () => {
    const cut = suggest(adaptTargets(base({ target: target({ source: 'manual', proteinG: 450 }) })));
    expect(cut.macrosClamp).toBe('fat_cut');
    expect(cut.carbsG).toBe(0);
    expect((cut.proteinG as number) * 4 + (cut.fatG as number) * 9).toBeLessThanOrEqual(cut.kcal + 1);
    const over = suggest(adaptTargets(base({ target: target({ source: 'manual', proteinG: 600 }) })));
    expect(over.macrosClamp).toBe('protein_over_kcal');
    expect([over.fatG, over.carbsG]).toEqual([0, 0]);
  });
  it('a manual target without protein gets the formula protein', () => {
    const r = suggest(adaptTargets(base({ target: target({ source: 'manual', proteinG: null }) })));
    expect(r.proteinG).toBe(macrosFor(2135, 80, 'lose').proteinG);
  });
});

describe('maintain and gain', () => {
  it('maintain: the target is the measured energy use', () => {
    const r = suggest(adaptTargets(base({ profile: profile({ goal: 'maintain', ratePct: null }), target: target({ kcal: 2500 }) })));
    expect(r.idealKcal).toBe(2575);
    expect(r.kcal).toBe(2575);
    expect(r.ratePct).toBe(0);
  });
  it('gain 0,25 %: the use plus 220 kcal (0,25 % · 80 · 1 100)', () => {
    const r = suggest(adaptTargets(base({ profile: profile({ goal: 'gain', ratePct: 0.25 }), target: target({ kcal: 2700 }) })));
    expect(r.idealKcal).toBe(2795);
    expect(r.kcal).toBe(2795);
    const m = macrosFor(2795, 80, 'gain');
    expect(r.proteinG).toBe(m.proteinG);
  });
});

describe('which window: 28 days from 20 counted days, else 14 days from 10', () => {
  const pattern = (counted: number) => (i: number) => i >= 28 - counted; // the LAST `counted` days are logged
  const wide = (avg: number, counted: number) => base({ entries: intake(avg, 28, pattern(counted)), weights: linearWeights(81, 80) });
  it('exactly 20 counted days in 28: the 28-day window', () => {
    const r = suggest(adaptTargets(wide(2300, 20)));
    expect(r.evidence.windowDays).toBe(28);
    expect(r.evidence.countedDays).toBe(20);
    expect(r.evidence.excluded).toEqual({ days: 8, unknownKcal: 0, notLogged: 0, tinyDay: 0, noEntries: 8 });
    expect(renderReason(r, lt.advisor.adapt)).toContain('Per 28 d.: įskaičiuota dienų – 20, neįskaičiuota – 8 (8 – be įrašų).');
  });
  it('19 counted days in 28 but 14 in the last 14: the 14-day window', () => {
    const r = suggest(adaptTargets(wide(2300, 19)));
    expect(r.evidence.windowDays).toBe(14);
    expect(r.evidence.countedDays).toBe(14);
    expect(r.evidence.windowStart).toBe('2027-02-15');
    // the change is measured from the day before THIS window, so the trend moved less: the energy use is worked out over 14 days
    const trendAtStart = r.evidence.weightStartKg;
    expect(trendAtStart).toBeGreaterThan(80);
    expect(trendAtStart).toBeLessThan(81);
  });
  it('exactly 10 counted days in the last 14 (and fewer than 20 in 28): the 14-day window; 9: nothing', () => {
    expect(suggest(adaptTargets(wide(2300, 10))).evidence.windowDays).toBe(14);
    const r = adaptTargets(wide(2300, 9));
    expect(r.status).toBe('insufficient');
    if (r.status === 'insufficient') {
      expect(r.reasons).toContain('few_days');
      expect(r.counts).toMatchObject({ counted28: 9, counted14: 9 });
    }
  });
  it('today and the future never count; the window ends yesterday', () => {
    const noisy = [...intake(2300), { localDate: TODAY, kcal: 9000 }, { localDate: addDays(TODAY, 1), kcal: 9000 }, { localDate: addDays(TODAY, 5), kcal: 9000 }];
    const r = suggest(adaptTargets(base({ entries: noisy })));
    expect(r.evidence.avgKcal).toBe(2300);
    expect(r.evidence.windowEnd).toBe(END);
    expect(r.evidence.tdee).toBe(2575);
  });
});

describe('days that are not counted are named in the reason', () => {
  it('days under 200 kcal (coffee and tea) are a reason of their own, with their number', () => {
    const entries: IntakeEntry[] = [];
    dayList(28).forEach((d, i) => {
      if (i < 3) entries.push({ localDate: d, kcal: 0 }, { localDate: d, kcal: 0 }); // three coffee-and-tea days
      else entries.push(...dayEntries(d, 2300));
    });
    const r = suggest(adaptTargets(base({ entries })));
    expect(r.evidence.excluded).toEqual({ days: 3, unknownKcal: 0, notLogged: 0, tinyDay: 3, noEntries: 0 });
    expect(r.evidence.avgKcal).toBe(2300); // the zero days did not pull the average down
    expect(renderReason(r, lt.advisor.adapt)).toContain('neįskaičiuota – 3 (3 – per mažai kcal visai dienai (mažiau nei 200), tikriausiai neįrašytos).');
    expect(weeklyInputsJson(r).excluded_tiny_day).toBe(3);
  });
  it('unknown kcal (over 10 %), one small entry and no entries, each with its number', () => {
    const entries: IntakeEntry[] = [];
    dayList(28).forEach((d, i) => {
      if (i < 2) return; // two days without entries
      if (i < 6) for (let k = 0; k < 10; k++) entries.push({ localDate: d, kcal: k < 3 ? null : 200 }); // four days with 30 % unknown
      else if (i < 8) entries.push({ localDate: d, kcal: 300 }); // two days with one small entry
      else entries.push(...dayEntries(d, 2300));
    });
    const r = suggest(adaptTargets(base({ entries })));
    expect(r.evidence.excluded).toEqual({ days: 8, unknownKcal: 4, notLogged: 2, tinyDay: 0, noEntries: 2 });
    expect(r.evidence.countedDays).toBe(20);
    expect(renderReason(r, lt.advisor.adapt)).toContain('neįskaičiuota – 8 (4 – daugiau nei 10 % įrašų be kcal, 2 – neįrašytos (tik vienas mažas įrašas), 2 – be įrašų).');
  });
  it('a real low-intake complete day is counted and lowers the average (it must)', () => {
    const entries = intake(2300, 28, (i) => i !== 27);
    entries.push({ localDate: END, kcal: 300 }, { localDate: END, kcal: 400 }); // 700 kcal in 2 entries
    const r = suggest(adaptTargets(base({ entries })));
    expect(r.evidence.countedDays).toBe(28);
    expect(r.evidence.avgKcal).toBe(Math.round((27 * 2300 + 700) / 28));
  });
  it('a counted day with some unknown entries uses the known sum and is reported', () => {
    const entries = intake(2300, 28, (i) => i !== 27);
    for (let k = 0; k < 10; k++) entries.push({ localDate: END, kcal: k === 0 ? null : 255 }); // 1 of 10 unknown: counted, known sum 2 295
    const r = suggest(adaptTargets(base({ entries })));
    expect(r.evidence.countedDays).toBe(28);
    expect(r.evidence.someUnknownDays).toBe(1);
    expect(r.evidence.avgKcal).toBe(Math.round((27 * 2300 + 2295) / 28));
    expect(renderReason(r, lt.advisor.adapt)).toContain('Įskaičiuotų dienų, kuriose buvo įrašų be kcal (jų kcal nesumuotos): 1.');
  });
});

describe('not enough data: nothing is suggested and the numbers say what is missing', () => {
  it('too few weigh-ins: 3 days', () => {
    const r = adaptTargets(base({ weights: sparseWeights(80, [1, 14, 28]) }));
    expect(r).toMatchObject({ status: 'insufficient', reasons: ['few_weights'] });
    if (r.status === 'insufficient') expect(r.counts).toMatchObject({ weighIns: 3 });
  });
  it('4 weigh-ins but only 9 days between the first and the last: not enough; 10: enough', () => {
    const tight = adaptTargets(base({ weights: sparseWeights(80, [1, 3, 6, 10]) }));
    expect(tight).toMatchObject({ status: 'insufficient', reasons: ['few_weights'] });
    if (tight.status === 'insufficient') expect(tight.counts).toMatchObject({ weighIns: 4, weighSpanDays: 9 });
    expect(adaptTargets(base({ weights: sparseWeights(80, [1, 3, 6, 11]) })).status).not.toBe('insufficient'); // 10 days: ok
  });
  it('weights only inside the window and none before it: no starting weight', () => {
    const r = adaptTargets(base({ weights: sparseWeights(80, [1, 8, 15, 22, 28], 28, false) }));
    expect(r).toMatchObject({ status: 'insufficient', reasons: ['no_start_weight'] });
  });
  it('no weights at all: few weigh-ins', () => {
    const r = adaptTargets(base({ weights: [] }));
    expect(r).toMatchObject({ status: 'insufficient', reasons: ['few_weights'] });
  });
  it('weights of the 28-day window may fail while the last 14 days are fine: then the 14-day window is used', () => {
    // no weighing before the 28-day window, but regular weighing from day 15 on, with a weighing in the 14 days before the short window
    const weights = [...sparseWeights(80, [], 28, false), weigh(addDays(windowStart(28), 13), 80), weigh(addDays(windowStart(28), 16), 80), weigh(addDays(windowStart(28), 20), 80), weigh(addDays(windowStart(28), 24), 80), weigh(addDays(windowStart(28), 27), 80)];
    const r = suggest(adaptTargets(base({ weights })));
    expect(r.evidence.windowDays).toBe(14);
    expect(r.evidence.weightChangeKg).toBe(0);
    expect(r.evidence.tdee).toBe(2300);
  });
  it('a profile without height (or goal, sex, year of birth) cannot be used', () => {
    for (const bad of [{ heightCm: null }, { birthYear: null }, { sex: null }, { goal: null }] as Partial<AdaptProfile>[]) {
      expect(adaptTargets(base({ profile: profile(bad) }))).toMatchObject({ status: 'insufficient', reasons: ['no_profile'] });
    }
    expect(adaptTargets(base({ profile: profile({ goal: 'lose', ratePct: null }) }))).toMatchObject({ status: 'insufficient', reasons: ['no_profile'] }); // a loss needs a rate
  });
  it('an energy use under the resting energy or over 2,5 × it cannot be right', () => {
    const low = adaptTargets(base({ entries: intake(800), weights: sparseWeights(80, [1, 8, 15, 22, 28]) }));
    expect(low).toMatchObject({ status: 'insufficient', reasons: ['implausible'] });
    if (low.status === 'insufficient') expect(low.counts.tdeeEstimate).toBe(800);
    const high = adaptTargets(base({ entries: intake(6000), weights: sparseWeights(80, [1, 8, 15, 22, 28]) }));
    expect(high).toMatchObject({ status: 'insufficient', reasons: ['implausible'] });
  });
  it('both problems at once are both reported, with the counts', () => {
    const r = adaptTargets(base({ entries: intake(2300, 28, (i) => i >= 20), weights: sparseWeights(80, [28]) }));
    expect(r).toMatchObject({ status: 'insufficient', reasons: ['few_days', 'few_weights'] });
    if (r.status === 'insufficient') expect(r.counts).toEqual({ windowDays: 14, counted28: 8, counted14: 8, weighIns: 1, weighSpanDays: 0, tdeeEstimate: null });
  });
});

describe('the weight trend lags: a deleted or missing weigh-in never becomes 0', () => {
  it('other kinds of records are ignored', () => {
    const water: Measurement = { id: 'x', kind: 'water', amount: 250, localDate: END, measuredAt: `${END}T10:00:00.000Z`, clientId: 'x', source: 'manual' };
    const r = suggest(adaptTargets(base({ weights: [...linearWeights(81, 80), water] })));
    expect(r.evidence.weightEndKg).toBe(80);
  });
});

// ---- properties over many made-up situations ----
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('properties (500 random situations)', () => {
  it('every suggestion is safe: never under the resting energy, never over 1 %/week, inside the database range, step ≤ 150 unless a floor moved it, no NaN, no negatives', () => {
    const rand = rng(20270101);
    let suggestions = 0;
    let steps = 0;
    for (let n = 0; n < 500; n++) {
      const avg = 1200 + Math.floor(rand() * 2800);
      const startKg = 50 + rand() * 70;
      const endKg = Math.max(40, startKg + (rand() - 0.7) * 4);
      const goals: Goal[] = ['lose', 'maintain', 'gain'];
      const goal = goals[Math.floor(rand() * 3)];
      const ratePct = goal === 'maintain' ? 0 : [0.25, 0.5, 0.75, 1][Math.floor(rand() * 4)];
      const current = 1000 + Math.floor(rand() * 3500);
      const sex = rand() < 0.5 ? 'male' : 'female';
      const height = 150 + Math.floor(rand() * 45);
      const source = (['auto', 'manual', null] as const)[Math.floor(rand() * 3)];
      const r = adaptTargets(base({
        entries: intake(avg), weights: linearWeights(startKg, endKg),
        profile: { heightCm: height, birthYear: 1980 + Math.floor(rand() * 20), sex, goal, ratePct },
        target: target({ kcal: current, source, proteinG: 80 + Math.floor(rand() * 120) }),
      }));
      if (r.status !== 'suggest') continue;
      suggestions++;
      const w = Math.round(endKg * 1000) / 1000;
      expect(Number.isFinite(r.kcal)).toBe(true);
      expect(r.kcal).toBeGreaterThanOrEqual(500);
      expect(r.kcal).toBeLessThanOrEqual(10000);
      expect(r.kcal).toBeGreaterThanOrEqual(r.evidence.bmr); // kcal is at least the CEILING of the exact resting energy, evidence.bmr is it rounded
      expect(weeklyLossPct(r.evidence.tdee, r.kcal, w)).toBeLessThanOrEqual(1 + 1e-9);
      expect(r.effectiveRatePct).toBeLessThanOrEqual(1);
      if (r.clamp === null) {
        expect(Math.abs(r.kcal - r.previousKcal)).toBeLessThanOrEqual(MAX_STEP_KCAL);
        steps++;
      }
      expect(Math.abs(r.kcal - r.previousKcal)).toBeGreaterThanOrEqual(50);
      for (const v of [r.proteinG, r.fatG, r.carbsG]) {
        expect(Number.isFinite(v as number)).toBe(true);
        expect(v as number).toBeGreaterThanOrEqual(0);
      }
      expect(JSON.stringify(weeklyInputsJson(r)).length).toBeLessThan(2000);
      expect(renderReason(r, lt.advisor.adapt).length).toBeLessThanOrEqual(500);
    }
    expect(suggestions).toBeGreaterThan(50);
    expect(steps).toBeGreaterThan(20);
  });

  it('the kcal is never below the resting energy of the end weight (checked with the exact age)', () => {
    const rand = rng(7);
    for (let n = 0; n < 200; n++) {
      const avg = 1500 + Math.floor(rand() * 1500);
      const endKg = 55 + rand() * 50;
      const r = adaptTargets(base({
        entries: intake(avg), weights: linearWeights(endKg + rand() * 2, endKg),
        profile: profile({ goal: 'lose', ratePct: 1 }), target: target({ kcal: 1000 + Math.floor(rand() * 3000) }),
      }));
      if (r.status !== 'suggest') continue;
      const exactBmr = bmrOf(180, Math.round(endKg * 1000) / 1000, 37, 'male');
      expect(r.kcal).toBeGreaterThanOrEqual(Math.ceil(exactBmr));
    }
  });
});
