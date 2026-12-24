import {
  ACTIVITY_FACTOR, ageFromBirthYear, bmrOf, calculateTargets, DEFAULT_RATE_PCT, editTextsOf, goalProblems, inputsJson, macrosFor, MAX_RATE_PCT, parseEdits, parseWeightKg,
  RATE_STEPS, sameValues, shouldRecordWeight, valuesOf, warningsFor, waterFor, weeklyLossPct, type Activity, type GoalInputs,
} from '@/domain/goals';

const YEAR = 2026;
// made-up people
const man = (over: Partial<GoalInputs> = {}): GoalInputs => ({ heightCm: 180, birthYear: 1990, sex: 'male', activity: 'moderate', weightKg: 80, goal: 'maintain', ratePct: 0, ...over });
const woman = (over: Partial<GoalInputs> = {}): GoalInputs => ({ heightCm: 165, birthYear: 1985, sex: 'female', activity: 'light', weightKg: 62, goal: 'maintain', ratePct: 0, ...over });

describe('Mifflin–St Jeor', () => {
  it('man: 10 kg + 6.25 cm − 5 age + 5; woman: … − 161', () => {
    expect(bmrOf(180, 80, 36, 'male')).toBe(10 * 80 + 6.25 * 180 - 5 * 36 + 5); // 1750
    expect(bmrOf(165, 62, 41, 'female')).toBe(10 * 62 + 6.25 * 165 - 5 * 41 - 161); // 1285.25
    expect(bmrOf(180, 80, 36, 'male') - bmrOf(180, 80, 36, 'female')).toBe(166); // the only difference is +5 against −161
  });
  it('age comes from the year of birth only', () => {
    expect(ageFromBirthYear(1990, 2026)).toBe(36);
    expect(calculateTargets(man(), 2026).age).toBe(36);
    expect(calculateTargets(man(), 2027).age).toBe(37); // a year later: older, lower BMR
    expect(calculateTargets(man(), 2027).bmr).toBe(calculateTargets(man(), 2026).bmr - 5);
  });
});

describe('maintain: the energy use', () => {
  it.each(Object.entries(ACTIVITY_FACTOR) as [Activity, number][])('activity %s multiplies the BMR by %s', (activity, factor) => {
    const c = calculateTargets(man({ activity }), YEAR);
    expect(c.factor).toBe(factor);
    expect(c.tdee).toBeCloseTo(1750 * factor, 6);
    expect(c.kcal).toBe(Math.round(1750 * factor));
    expect(c.changeKcal).toBe(0);
    expect(c.clamp).toBeNull();
    expect(c.effectiveRatePct).toBe(0);
  });
  it('the factors are the standard ones', () => {
    expect(ACTIVITY_FACTOR).toEqual({ sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9 });
  });
  it('woman, light activity', () => {
    const c = calculateTargets(woman(), YEAR);
    expect(c.bmr).toBeCloseTo(1285.25, 6);
    expect(c.kcal).toBe(Math.round(1285.25 * 1.375)); // 1767
  });
});

describe('lose and gain: 7 700 kcal per kg, per week', () => {
  it('lose 0.5 % of 80 kg a week = 0.4 kg = 440 kcal a day', () => {
    const c = calculateTargets(man({ goal: 'lose', ratePct: 0.5 }), YEAR);
    expect(c.changeKcal).toBeCloseTo(440, 6);
    expect(c.tdee).toBeCloseTo(2712.5, 6);
    expect(c.kcal).toBe(2273); // 2712.5 − 440 = 2272.5, rounded up so the loss is never faster than asked
    expect(c.clamp).toBeNull();
    expect(c.effectiveRatePct).toBeCloseTo(0.5, 2);
  });
  it('every step of the rate gives its deficit', () => {
    for (const rate of RATE_STEPS) {
      const c = calculateTargets(man({ weightKg: 100, activity: 'active', goal: 'lose', ratePct: rate }), YEAR);
      expect(c.changeKcal).toBeCloseTo((rate / 100) * 100 * 1100, 6);
      expect(c.effectiveRatePct).toBeCloseTo(rate, 1);
    }
  });
  it('gain adds the same amount', () => {
    const c = calculateTargets(man({ goal: 'gain', ratePct: 0.25 }), YEAR);
    expect(c.kcal).toBe(Math.round(2712.5 + 220));
    expect(c.effectiveRatePct).toBeCloseTo(0.25, 2);
  });
  it('the defaults: lose 0.5, gain 0.25, maintain none', () => {
    expect(DEFAULT_RATE_PCT).toEqual({ maintain: 0, lose: 0.5, gain: 0.25 });
    expect(RATE_STEPS).toEqual([0.25, 0.5, 0.75, 1]);
  });
});

describe('the 1 % a week limit cannot be passed', () => {
  it('a rate above 1 is refused, and so is 0 or a negative one for lose/gain, and a rate for maintain', () => {
    expect(MAX_RATE_PCT).toBe(1);
    expect(goalProblems(man({ goal: 'lose', ratePct: 1.01 }), YEAR).rate).toBe(true);
    expect(goalProblems(man({ goal: 'lose', ratePct: 2 }), YEAR).rate).toBe(true);
    expect(goalProblems(man({ goal: 'gain', ratePct: 1.5 }), YEAR).rate).toBe(true);
    expect(goalProblems(man({ goal: 'lose', ratePct: 0 }), YEAR).rate).toBe(true);
    expect(goalProblems(man({ goal: 'lose', ratePct: -0.5 }), YEAR).rate).toBe(true);
    expect(goalProblems(man({ goal: 'maintain', ratePct: 0.5 }), YEAR).rate).toBe(true);
    expect(goalProblems(man({ goal: 'lose', ratePct: 1 }), YEAR).rate).toBeUndefined();
    expect(() => calculateTargets(man({ goal: 'lose', ratePct: 1.2 }), YEAR)).toThrow();
  });
  it('a calculated target never loses more than 1 % a week, for any person and any step', () => {
    for (const sex of ['male', 'female'] as const)
      for (const weightKg of [20, 45, 70, 110, 250, 400])
        for (const activity of Object.keys(ACTIVITY_FACTOR) as Activity[])
          for (const rate of RATE_STEPS) {
            const c = calculateTargets({ heightCm: 170, birthYear: 1990, sex, activity, weightKg, goal: 'lose', ratePct: rate }, YEAR);
            expect(c.effectiveRatePct).toBeLessThanOrEqual(1);
            expect(weeklyLossPct(c.tdee, c.kcal, weightKg)).toBeLessThanOrEqual(1 + 1e-9);
          }
  });
});

describe('never below the resting energy', () => {
  it('a deficit that would go under the BMR is raised to the BMR, and the real rate is smaller', () => {
    // sedentary, 1 % of 100 kg = 1100 kcal a day: tdee 1.2 × BMR is under BMR + 1100
    const p = man({ weightKg: 100, activity: 'sedentary', goal: 'lose', ratePct: 1, heightCm: 170, birthYear: 1976 });
    const c = calculateTargets(p, YEAR);
    expect(c.tdee - c.changeKcal).toBeLessThan(c.bmr); // the raw target would be below
    expect(c.clamp).toBe('bmr');
    expect(c.kcal).toBe(Math.ceil(c.bmr));
    expect(c.kcal).toBeGreaterThanOrEqual(c.bmr);
    expect(c.effectiveRatePct).toBeLessThan(1);
    expect(c.effectiveRatePct).toBeGreaterThan(0);
  });
  it('a target above the BMR is not clamped, and rounding never takes it under', () => {
    const c = calculateTargets(man({ goal: 'lose', ratePct: 0.25 }), YEAR);
    expect(c.clamp).toBeNull();
    expect(c.kcal).toBeGreaterThanOrEqual(c.bmr);
  });
  it('maintain and gain are never clamped to the BMR', () => {
    expect(calculateTargets(man({ activity: 'sedentary' }), YEAR).clamp).toBeNull();
    expect(calculateTargets(man({ goal: 'gain', ratePct: 1 }), YEAR).clamp).toBeNull();
  });
  it('stays inside what the database accepts (500…10 000 kcal)', () => {
    const small = calculateTargets({ heightCm: 100, birthYear: 2012, sex: 'female', activity: 'sedentary', weightKg: 20, goal: 'maintain', ratePct: 0 }, YEAR);
    expect(small.kcal).toBeGreaterThanOrEqual(500);
    const huge = calculateTargets({ heightCm: 250, birthYear: 1990, sex: 'male', activity: 'very_active', weightKg: 400, goal: 'gain', ratePct: 1 }, YEAR);
    expect(huge.kcal).toBeLessThanOrEqual(10000);
  });
});

describe('macros', () => {
  it('protein 1.6 g/kg, fat 25 % of kcal, carbohydrate the rest (lose: protein 2.0 g/kg)', () => {
    const keep = calculateTargets(man(), YEAR);
    expect(keep.proteinG).toBe(128);
    expect(keep.fatG).toBe(Math.round(((keep.kcal * 0.25) / 9) * 10) / 10);
    expect(keep.carbsG).toBeCloseTo((keep.kcal - 4 * 128 - 9 * keep.fatG) / 4, 0);
    const lose = calculateTargets(man({ goal: 'lose', ratePct: 0.5 }), YEAR);
    expect(lose.proteinG).toBe(160);
  });
  it('the grams add up to the kcal (within rounding)', () => {
    for (const goal of ['maintain', 'lose', 'gain'] as const) {
      const c = calculateTargets(man({ goal, ratePct: goal === 'maintain' ? 0 : 0.5 }), YEAR);
      expect(Math.abs(c.proteinG * 4 + c.fatG * 9 + c.carbsG * 4 - c.kcal)).toBeLessThan(2);
    }
  });
  it('carbohydrate is never negative: when protein and fat leave no room, protein stays and fat is cut', () => {
    const m = macrosFor(1000, 100, 'lose'); // protein 200 g = 800 kcal; a quarter fat (28 g) would not fit
    expect(m.proteinG).toBe(200);
    expect(m.carbsG).toBe(0);
    expect(m.fatG).toBeCloseTo(200 / 9, 1); // (1000 − 800) / 9
    expect(m.proteinG * 4 + m.fatG * 9).toBeLessThanOrEqual(1000.5);
  });
  it('if even protein alone exceeds the kcal, protein is cut to fit and nothing is negative', () => {
    const m = macrosFor(500, 100, 'lose');
    expect(m).toEqual({ proteinG: 125, fatG: 0, carbsG: 0 });
  });
  it('grams are rounded to 0.1, kcal to whole numbers', () => {
    const c = calculateTargets(woman({ weightKg: 63.3, goal: 'lose', ratePct: 0.5 }), YEAR);
    expect(Number.isInteger(c.kcal)).toBe(true);
    for (const g of [c.proteinG, c.fatG, c.carbsG]) expect(Math.round(g * 10)).toBeCloseTo(g * 10, 6);
  });
});

describe('water', () => {
  it('30 ml per kg, to 50 ml', () => {
    expect(waterFor(80)).toBe(2400);
    expect(waterFor(62)).toBe(1850); // 1860 → 1850
    expect(waterFor(63.3)).toBe(1900); // 1899 → 1900
    expect(waterFor(400)).toBe(12000);
    expect(calculateTargets(man(), YEAR).waterMl).toBe(2400);
  });
});

describe('inputs that cannot be used are refused, never guessed', () => {
  const ok = man();
  it('accepts a normal person', () => expect(goalProblems(ok, YEAR)).toEqual({}));
  it.each([
    ['height', { heightCm: 99 }], ['height', { heightCm: 251 }], ['height', { heightCm: NaN }], ['height', { heightCm: undefined }],
    ['weight', { weightKg: 19.9 }], ['weight', { weightKg: 400.1 }], ['weight', { weightKg: NaN }], ['weight', { weightKg: Infinity }],
    ['birth_year', { birthYear: 1899 }], ['birth_year', { birthYear: 2027 }], ['birth_year', { birthYear: 1990.5 }], ['birth_year', { birthYear: NaN }],
    ['age', { birthYear: 2020 }], ['age', { birthYear: 1900 }],
    ['sex', { sex: 'x' }], ['activity', { activity: 'extreme' }], ['goal', { goal: 'bulk' }],
  ] as [string, Partial<Record<keyof GoalInputs, unknown>>][])('%s: %j', (problem, over) => {
    const found = goalProblems({ ...ok, ...over }, YEAR) as Record<string, true>;
    expect(found[problem]).toBe(true);
  });
  it('the ends of the ranges are allowed', () => {
    expect(goalProblems(man({ heightCm: 100, weightKg: 20 }), YEAR)).toEqual({});
    expect(goalProblems(man({ heightCm: 250, weightKg: 400 }), YEAR)).toEqual({});
    expect(goalProblems(man({ birthYear: 2012 }), YEAR)).toEqual({}); // 14
    expect(goalProblems(man({ birthYear: 1916 }), YEAR)).toEqual({}); // 110
  });
  it('is deterministic: the same person gives the same numbers every time', () => {
    const p = man({ goal: 'lose', ratePct: 0.75 });
    expect(calculateTargets(p, YEAR)).toEqual(calculateTargets({ ...p }, YEAR));
  });
});

describe('numbers typed in the result', () => {
  const c = calculateTargets(man({ goal: 'lose', ratePct: 0.5 }), YEAR);
  it('text of the calculated values parses back to the same values', () => {
    const parsed = parseEdits(editTextsOf(valuesOf(c)));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(sameValues(parsed.values, valuesOf(c))).toBe(true);
  });
  it('comma and point are both fine; grams get one decimal', () => {
    const parsed = parseEdits({ kcal: '2100', protein: '150,26', fat: '60.04', carbs: '230', water: '2500' });
    expect(parsed).toEqual({ ok: true, values: { kcal: 2100, proteinG: 150.3, fatG: 60, carbsG: 230, waterMl: 2500 } });
  });
  it('refuses empty, out of range and fractional kcal', () => {
    for (const bad of [{ kcal: '' }, { kcal: '499' }, { kcal: '10001' }, { kcal: '2100,5' }, { kcal: 'abc' }]) {
      const r = parseEdits({ ...editTextsOf(valuesOf(c)), ...bad });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.problems.kcal).toBe(true);
    }
    expect(parseEdits({ ...editTextsOf(valuesOf(c)), protein: '1000' }).ok).toBe(false);
    expect(parseEdits({ ...editTextsOf(valuesOf(c)), fat: '' }).ok).toBe(false);
    expect(parseEdits({ ...editTextsOf(valuesOf(c)), carbs: '-1' }).ok).toBe(false);
    expect(parseEdits({ ...editTextsOf(valuesOf(c)), water: '20001' }).ok).toBe(false);
    expect(parseEdits({ ...editTextsOf(valuesOf(c)), water: '1500,5' }).ok).toBe(false);
  });
  it('zero grams or zero water are allowed (a person may want no target for one)', () => {
    expect(parseEdits({ kcal: '2000', protein: '0', fat: '0', carbs: '0', water: '0' }).ok).toBe(true);
  });
  it('warns, never blocks: under the BMR, faster than 1 % a week, macros that do not fit', () => {
    const base = warningsFor(c, valuesOf(c));
    expect(base).toEqual({ belowBmr: false, fasterThanLimit: false, macrosDiffer: false });
    const low = warningsFor(c, { ...valuesOf(c), kcal: 1500 });
    expect(low.belowBmr).toBe(true);
    expect(low.fasterThanLimit).toBe(true); // 2712 − 1500 = 1212 kcal a day = 1.1 % of 80 kg a week
    expect(warningsFor(c, { ...valuesOf(c), kcal: 2000 }).fasterThanLimit).toBe(false); // 712 a day = 0.65 %
    expect(warningsFor(c, { ...valuesOf(c), carbsG: 20 }).macrosDiffer).toBe(true);
  });
});

describe('what is saved about the calculation', () => {
  it('is small and holds the numbers it was made from', () => {
    const c = calculateTargets(man({ goal: 'lose', ratePct: 0.5, weightKg: 82.4 }), YEAR);
    const json = inputsJson(c);
    expect(json).toEqual({ weight_g: 82400, height_cm: 180, age: 36, sex: 'male', activity: 'moderate', goal: 'lose', rate_pct: 0.5, bmr: Math.round(c.bmr), tdee: Math.round(c.tdee) });
    expect(JSON.stringify(json).length).toBeLessThan(300);
  });
});

describe('the weight typed in the form', () => {
  it('is recorded unless the latest record is from today and the same', () => {
    expect(shouldRecordWeight(null, 82400, '2026-12-24')).toBe(true);
    expect(shouldRecordWeight({ grams: 82400, localDate: '2026-12-24' }, 82400, '2026-12-24')).toBe(false);
    expect(shouldRecordWeight({ grams: 82400, localDate: '2026-12-24' }, 82500, '2026-12-24')).toBe(true);
    expect(shouldRecordWeight({ grams: 82400, localDate: '2026-12-23' }, 82400, '2026-12-24')).toBe(true);
  });
  it('is read as kg with one decimal', () => {
    expect(parseWeightKg('82,4')).toBe(82.4);
    expect(parseWeightKg('82.44')).toBe(82.4);
    expect(parseWeightKg('abc')).toBeNull();
    expect(parseWeightKg('')).toBeNull();
    expect(parseWeightKg('-5')).toBeNull();
  });
});
