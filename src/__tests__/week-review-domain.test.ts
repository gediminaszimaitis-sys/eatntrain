import { addDays, weekdayIndex } from '@/domain/dates';
import type { IntakeEntry } from '@/domain/intake-days';
import type { Measurement } from '@/domain/measurements';
import { hasWeekData, renderWeekReview, targetOn, weekNumbers, weekOf, weekReview, type WeekInput, type WeekProfile, type WeekTarget } from '@/domain/week-review';
import { lt } from '@/i18n/lt';

// 2027-03-01 is a Monday: the last completed week is Monday 2027-02-22 … Sunday 2027-02-28
const TODAY = '2027-03-01';
const WEEK = Array.from({ length: 7 }, (_, i) => addDays('2027-02-22', i));
const PREVIOUS = Array.from({ length: 7 }, (_, i) => addDays('2027-02-15', i));

const target = (over: Partial<WeekTarget> = {}): WeekTarget => ({ validFrom: '2027-01-01', kcal: 2200, proteinG: 150, waterMl: 2400, ...over });
const profile = (over: Partial<WeekProfile> = {}): WeekProfile => ({ goal: 'lose', ratePct: 0.5, ...over });

/** Three entries a day: kcal in total `kcal`, protein in total `protein` (null = unknown). */
const day = (date: string, kcal: number, protein: number | null = 150): IntakeEntry[] => {
  const k = Math.round(kcal / 3);
  const p = protein === null ? null : Math.round(protein / 3);
  return [{ localDate: date, kcal: k, proteinG: p }, { localDate: date, kcal: k, proteinG: p }, { localDate: date, kcal: kcal - 2 * k, proteinG: protein === null ? null : protein - 2 * (p as number) }];
};
const week = (dates: string[], kcal: number, protein: number | null = 150): IntakeEntry[] => dates.flatMap((d) => day(d, kcal, protein));

let seq = 0;
const weighIn = (date: string, kg: number): Measurement => ({ id: `w${++seq}`, kind: 'weight', amount: kg * 1000, localDate: date, measuredAt: `${date}T07:00:00.000Z`, clientId: `c${seq}`, source: 'manual' });
const water = (date: string, ml: number): Measurement => ({ id: `m${++seq}`, kind: 'water', amount: ml, localDate: date, measuredAt: `${date}T09:00:00.000Z`, clientId: `c${seq}`, source: 'manual' });
const constantWeights = (kg: number): Measurement[] => [...Array.from({ length: 20 }, (_, i) => weighIn(addDays('2027-02-01', i), kg)), ...WEEK.map((d) => weighIn(d, kg))];

const input = (over: Partial<WeekInput> = {}): WeekInput => ({
  today: TODAY, entries: week(WEEK, 2200), measurements: constantWeights(80), profile: profile(), targets: [target()], ...over,
});

describe('the week', () => {
  it('the last COMPLETED Monday–Sunday week, from every day of the week', () => {
    expect(weekdayIndex(TODAY)).toBe(1); // Monday
    expect(weekOf('2027-03-01').week).toEqual({ start: '2027-02-22', end: '2027-02-28' }); // Monday: the week that has just ended
    expect(weekOf('2027-03-01').previous).toEqual({ start: '2027-02-15', end: '2027-02-21' });
    expect(weekOf('2027-03-02').week).toEqual({ start: '2027-02-22', end: '2027-02-28' }); // Tuesday
    expect(weekOf('2027-03-07').week).toEqual({ start: '2027-02-22', end: '2027-02-28' }); // Sunday: this week is not complete
    expect(weekOf('2027-03-08').week).toEqual({ start: '2027-03-01', end: '2027-03-07' }); // the next Monday
    expect(weekOf('2027-03-28').week.start).toBe('2027-03-15'); // across the change to summer time: only dates, no clock
  });
});

describe('the trend of the week', () => {
  // the trend of constant 80 kg is 80; then the last days are lower: the smoothed value follows slowly
  const dropping = (kgPerDay: number): Measurement[] => {
    const out = Array.from({ length: 20 }, (_, i) => weighIn(addDays('2027-02-01', i), 80));
    let kg = 80;
    for (const d of WEEK) {
      kg += kgPerDay;
      out.push(weighIn(d, kg));
    }
    return out;
  };
  it('a flat week', () => {
    const r = weekReview(input());
    expect(r.trend).toMatchObject({ direction: 'flat', changeKg: 0, weighIns: 7 });
  });
  it('down, and what the goal asked: on track, slower, faster, opposite', () => {
    // expected for 0,5 % of ~80 kg: −0,4 kg a week
    const onTrack = weekReview(input({ measurements: dropping(-0.2) })); // the smoothed value falls about 0,5 kg
    expect(onTrack.trend.direction).toBe('down');
    expect(onTrack.trend.expectedKg).toBeLessThan(-0.35);
    expect(['on_track', 'faster']).toContain(onTrack.trend.vsGoal);
    const slower = weekReview(input({ measurements: dropping(-0.04) }));
    expect(slower.trend.vsGoal === 'slower' || slower.trend.direction === 'flat').toBe(true);
    const faster = weekReview(input({ measurements: dropping(-0.6) }));
    expect(faster.trend.vsGoal).toBe('faster');
    const opposite = weekReview(input({ measurements: dropping(0.3) }));
    expect(opposite.trend.direction).toBe('up');
    expect(opposite.trend.vsGoal).toBe('opposite');
  });
  it('gain: up is on track, down is the opposite', () => {
    const gain = profile({ goal: 'gain', ratePct: 0.5 });
    expect(weekReview(input({ profile: gain, measurements: dropping(0.25) })).trend.vsGoal).not.toBe('opposite');
    expect(weekReview(input({ profile: gain, measurements: dropping(-0.25) })).trend.vsGoal).toBe('opposite');
  });
  it('maintain: a small change is on track, a bigger one is drifting', () => {
    const keep = profile({ goal: 'maintain', ratePct: null });
    expect(weekReview(input({ profile: keep })).trend.vsGoal).toBe('on_track');
    expect(weekReview(input({ profile: keep, measurements: dropping(-0.6) })).trend.vsGoal).toBe('drifting');
  });
  it('fewer than 2 weigh-in days in the week: unknown (never a made-up number)', () => {
    const one = [...Array.from({ length: 20 }, (_, i) => weighIn(addDays('2027-02-01', i), 80)), weighIn(WEEK[3], 80)];
    expect(weekReview(input({ measurements: one })).trend).toEqual({ direction: 'unknown', vsGoal: 'unknown', changeKg: null, expectedKg: null, weighIns: 1 });
    expect(weekReview(input({ measurements: [] })).trend.direction).toBe('unknown');
  });
  it('without a goal the change is shown but not compared', () => {
    const r = weekReview(input({ profile: profile({ goal: null, ratePct: null }) }));
    expect(r.trend.direction).toBe('flat');
    expect(r.trend.vsGoal).toBe('unknown');
  });
});

describe('ONE problem, by a fixed priority', () => {
  it('1. too little logged: fewer than 5 counted days (and then the action is to log)', () => {
    const r = weekReview(input({ entries: week(WEEK.slice(0, 4), 2200) }));
    expect(r.countedDays).toBe(4);
    expect(r.problem).toEqual({ code: 'few_data', countedDays: 4 });
    expect(r.action).toEqual({ code: 'log_more', days: 5 });
    expect(weekReview(input({ entries: week(WEEK.slice(0, 5), 2200) })).problem.code).not.toBe('few_data'); // 5 days is enough
  });
  it('few_data beats every other problem', () => {
    const r = weekReview(input({ entries: week(WEEK.slice(0, 3), 4000, 10) }));
    expect(r.problem.code).toBe('few_data');
  });
  it('2. kcal more than 10 % off the target: over and under, with the gap', () => {
    const over = weekReview(input({ entries: week(WEEK, 2500) })); // +300 of 2 200 = 13,6 %
    expect(over.problem).toEqual({ code: 'kcal_off', direction: 'over', avgKcal: 2500, targetKcal: 2200, gapKcal: 300 });
    expect(over.action).toEqual({ code: 'toward_kcal', direction: 'less', gapKcal: 300 });
    const under = weekReview(input({ entries: week(WEEK, 1900) }));
    expect(under.problem).toMatchObject({ code: 'kcal_off', direction: 'under', gapKcal: 300 });
    expect(under.action).toEqual({ code: 'toward_kcal', direction: 'more', gapKcal: 300 });
  });
  it('exactly 10 % off is not a problem; 10,1 % is', () => {
    expect(weekReview(input({ entries: week(WEEK, 2420) })).problem.code).not.toBe('kcal_off'); // +220 = 10 %
    expect(weekReview(input({ entries: week(WEEK, 2423) })).problem.code).toBe('kcal_off');
  });
  it('without a kcal target this check is skipped', () => {
    expect(weekReview(input({ entries: week(WEEK, 4000), targets: [target({ kcal: null })] })).problem.code).not.toBe('kcal_off');
    expect(weekReview(input({ entries: week(WEEK, 4000), targets: [] })).problem.code).toBe('none');
  });
  it('3. protein under 90 % of the target, the gap in grams', () => {
    const r = weekReview(input({ entries: week(WEEK, 2200, 120) })); // 120 of 150 = 80 %
    expect(r.problem).toEqual({ code: 'protein_low', avgG: 120, targetG: 150, gapG: 30 });
    expect(r.action).toEqual({ code: 'more_protein', gapG: 30 });
    expect(weekReview(input({ entries: week(WEEK, 2200, 135) })).problem.code).toBe('none'); // exactly 90 %
  });
  it('protein: days with an unknown protein are left out, never counted as 0; under 3 days with protein the check is skipped', () => {
    const mixed = [...week(WEEK.slice(0, 4), 2200, 150), ...week(WEEK.slice(4), 2200, null)]; // 4 days known (150), 3 days unknown
    expect(weekReview(input({ entries: mixed })).problem.code).toBe('none'); // the average of the known days is 150, not (4 · 150) / 7
    const two = [...week(WEEK.slice(0, 2), 2200, 50), ...week(WEEK.slice(2), 2200, null)];
    expect(weekReview(input({ entries: two })).problem.code).toBe('none'); // only 2 days with protein: skipped
  });
  it('4. more than 20 % of the week\'s entries without kcal', () => {
    // 5 days of 3 entries (15) + 4 entries without kcal on the other days: 4 of 19 = 21 %. Those two days are not counted.
    const entries = [...week(WEEK.slice(0, 5), 2200), { localDate: WEEK[5], kcal: null, proteinG: null }, { localDate: WEEK[5], kcal: null, proteinG: null }, { localDate: WEEK[6], kcal: null, proteinG: null }, { localDate: WEEK[6], kcal: null, proteinG: null }];
    const r = weekReview(input({ entries }));
    expect(r.countedDays).toBe(5);
    expect(r.problem).toEqual({ code: 'unknown_share', sharePct: 21, unknown: 4, entries: 19 });
    expect(r.action).toEqual({ code: 'know_values' });
  });
  it('5. water under 70 % of the target, from the days that have a water record', () => {
    const m = [...constantWeights(80), ...WEEK.slice(0, 4).map((d) => water(d, 1000))]; // 1 000 of 2 400 = 42 %
    const r = weekReview(input({ measurements: m }));
    expect(r.problem).toEqual({ code: 'water_low', avgMl: 1000, targetMl: 2400, gapMl: 1400 });
    expect(r.action).toEqual({ code: 'more_water', gapMl: 1400 });
  });
  it('water: no water records (or fewer than 3 days) is not "0 ml": the check is skipped', () => {
    expect(weekReview(input()).problem.code).toBe('none');
    const two = [...constantWeights(80), water(WEEK[0], 100), water(WEEK[1], 100)];
    expect(weekReview(input({ measurements: two })).problem.code).toBe('none');
    const enough = [...constantWeights(80), ...WEEK.slice(0, 3).map((d) => water(d, 2000))]; // 2 000 of 2 400 = 83 %
    expect(weekReview(input({ measurements: enough })).problem.code).toBe('none');
  });
  it('the order: kcal before protein before unknown before water', () => {
    const entries = week(WEEK, 2600, 60);
    const m = [...constantWeights(80), ...WEEK.map((d) => water(d, 100))];
    expect(weekReview(input({ entries, measurements: m })).problem.code).toBe('kcal_off');
    expect(weekReview(input({ entries: week(WEEK, 2200, 60), measurements: m })).problem.code).toBe('protein_low');
    expect(weekReview(input({ entries: week(WEEK, 2200, 150), measurements: m })).problem.code).toBe('water_low');
  });
  it('no big problems: keep going', () => {
    const r = weekReview(input());
    expect(r.problem).toEqual({ code: 'none' });
    expect(r.action).toEqual({ code: 'keep_going' });
    expect(r.avgKcal).toBe(2200);
  });
  it('a day with a lonely small entry or with over 10 % unknown is not counted, like in A2', () => {
    const entries = [...week(WEEK.slice(0, 4), 2200), { localDate: WEEK[4], kcal: 300 }, ...week(WEEK.slice(5), 2200)];
    expect(weekReview(input({ entries })).countedDays).toBe(6);
  });
});

describe('the week before is for comparison', () => {
  it('its counted days, average kcal and weight change', () => {
    const entries = [...week(PREVIOUS, 2000), ...week(WEEK, 2200)];
    const r = weekReview(input({ entries }));
    expect(r.previous).toMatchObject({ week: { start: '2027-02-15', end: '2027-02-21' }, countedDays: 7, avgKcal: 2000 });
    expect(weekReview(input({ entries: week(WEEK, 2200) })).previous).toMatchObject({ countedDays: 0, avgKcal: null }); // nothing logged: unknown, not 0
  });
});

describe('the sentences', () => {
  it('trend + problem + action in Lithuanian, from the same numbers', () => {
    const r = weekReview(input({ entries: week(WEEK, 2500) }));
    const t = renderWeekReview(r, lt.advisor.week);
    expect(t.trend).toBe('Svoris pagal tendenciją beveik nepasikeitė. Tai lėtesnis pokytis, nei numatyta tiksle.');
    expect(t.problem).toBe('Vidutiniškai suvalgyta 2\u00A0500 kcal per dieną, tikslas – 2\u00A0200 kcal: valgyta daugiau.');
    expect(t.action).toBe('Kitą savaitę stenkitės valgyti apie 300 kcal per dieną mažiau.');
  });
  it('every problem and action has a sentence', () => {
    const cases: [WeekInput, string][] = [
      [input({ entries: week(WEEK.slice(0, 2), 2200) }), 'Pilnų dienų per mažai: 2 iš 5 reikalingų'],
      [input({ entries: week(WEEK, 1800) }), 'valgyta mažiau.'],
      [input({ entries: week(WEEK, 2200, 90) }), 'Vidutiniškai baltymų – 90 g per dieną, tikslas – 150 g.'],
      [input({ measurements: [...constantWeights(80), ...WEEK.slice(0, 3).map((d) => water(d, 500))] }), 'išgerta 500 ml per dieną'],
      [input(), 'Didelių problemų nematyti.'],
    ];
    for (const [i, text] of cases) {
      const t = renderWeekReview(weekReview(i), lt.advisor.week);
      expect(t.problem).toContain(text);
      expect(t.action.length).toBeGreaterThan(0);
    }
  });
  it('an unknown trend says so; a trend with a goal adds how it compares', () => {
    expect(renderWeekReview(weekReview(input({ measurements: [] })), lt.advisor.week).trend).toBe('Šią savaitę per mažai svėrimų, tendencijos pasakyti negalima.');
    const down = [...Array.from({ length: 20 }, (_, i) => weighIn(addDays('2027-02-01', i), 80)), ...WEEK.map((d, i) => weighIn(d, 80 - (i + 1) * 0.3))];
    const text = renderWeekReview(weekReview(input({ measurements: down })), lt.advisor.week).trend;
    expect(text).toMatch(/^Svoris pagal tendenciją sumažėjo \d(,\d)? kg\. /);
  });
  it('is the same on every call', () => {
    expect(weekReview(input())).toEqual(weekReview(input()));
  });
});

describe('the numbers behind the review (\"kaip skaičiuota\")', () => {
  it('agree with the review: the same counted days, average and weight change', () => {
    const i = input({ entries: week(WEEK, 2000, 100), measurements: [...constantWeights(80), ...WEEK.map((d) => water(d, 1500))] });
    const r = weekReview(i);
    const n = weekNumbers(i);
    expect(n.week).toEqual(r.week);
    expect(n.summary.counted).toBe(r.countedDays);
    expect(n.avgKcal).toBe(r.avgKcal);
    expect(n.changeKg).toBe(r.trend.changeKg);
    expect(n).toMatchObject({ targetKcal: 2200, targetProteinG: 150, targetWaterMl: 2400, protein: { avgG: 100, days: 7 }, water: { avgMl: 1500, days: 7 }, entries: 21, unknownEntries: 0, weighIns: 7 });
    expect(r.problem).toMatchObject({ code: 'protein_low', avgG: 100, targetG: 150 }); // 2000 is only 9 % under 2200, so the first problem is the one these numbers show: protein
  });
  it('unknown stays unknown: no protein / water / weights is null, never 0', () => {
    const n = weekNumbers(input({ entries: week(WEEK, 2200, null), measurements: [] }));
    expect(n.protein).toBeNull();
    expect(n.water).toBeNull();
    expect(n.changeKg).toBeNull();
    expect(n.weighIns).toBe(0);
    const two = weekNumbers(input({ measurements: [water(WEEK[0], 2000), water(WEEK[1], 2000)] })); // only 2 days of water
    expect(two.water).toBeNull();
  });
  it('without any counted day there is no average', () => {
    const n = weekNumbers(input({ entries: [{ localDate: WEEK[0], kcal: 300 }] })); // one lonely small entry
    expect(n.avgKcal).toBeNull();
    expect(n.summary.excluded.notLogged).toBe(1);
  });
  it('counts the entries without kcal (the share the review warns about)', () => {
    const n = weekNumbers(input({ entries: [...week(WEEK.slice(0, 5), 2200), { localDate: WEEK[6], kcal: null }, { localDate: WEEK[6], kcal: 400 }] }));
    expect(n).toMatchObject({ entries: 17, unknownEntries: 1 });
  });
  it('says what is missing: the target and the goal', () => {
    expect(weekNumbers(input({ targets: [], profile: profile({ goal: null }) })).missing).toEqual({ target: true, goal: true });
    expect(weekNumbers(input({ targets: [target({ kcal: null, proteinG: null, waterMl: null })] })).missing).toEqual({ target: true, goal: false });
    expect(weekNumbers(input({ targets: [target({ kcal: 2200, proteinG: null, waterMl: null })] })).missing).toEqual({ target: false, goal: false });
    expect(weekNumbers(input()).missing).toEqual({ target: false, goal: false });
  });
});

describe('is there anything to review yet', () => {
  it('no entries and no records in the two weeks: not yet (the first full week has not passed)', () => {
    expect(hasWeekData(input({ entries: [], measurements: [] }))).toBe(false);
    // data of THIS week (after the last completed Sunday) or from long ago does not count
    expect(hasWeekData(input({ entries: [{ localDate: TODAY, kcal: 500 }, { localDate: '2027-02-01', kcal: 500 }], measurements: [weighIn('2027-02-01', 80), weighIn(TODAY, 80)] }))).toBe(false);
  });
  it('one entry, weighing or water record in either of the two weeks is enough (a week with too little data is a "few data" review, not an empty one)', () => {
    expect(hasWeekData(input({ entries: [{ localDate: WEEK[3], kcal: 500 }], measurements: [] }))).toBe(true);
    expect(hasWeekData(input({ entries: [], measurements: [weighIn(PREVIOUS[0], 80)] }))).toBe(true);
    expect(hasWeekData(input({ entries: [], measurements: [water(WEEK[6], 250)] }))).toBe(true);
  });
});

// ---- each day against the target IN FORCE THAT DAY (owner 2026-12-28), not today's target ----
describe('each day is judged by the target of that day', () => {
  const [MON, TUE, WED, THU, , , SUN] = WEEK;
  /** Days with their own kcal (and protein). */
  const perDay = (kcals: number[], proteins: (number | null)[] = kcals.map(() => 150)): IntakeEntry[] => WEEK.flatMap((d, i) => day(d, kcals[i], proteins[i]));
  const t = (validFrom: string, kcal: number | null, proteinG: number | null = 150, waterMl: number | null = 2400): WeekTarget => ({ validFrom, kcal, proteinG, waterMl });

  it('targetOn: the newest row with validFrom <= day; the day a target starts already uses it; before the first one there is none; any order', () => {
    const rows = [t('2027-02-24', 2135), t('2027-01-01', 2000)]; // not sorted
    expect(targetOn('2027-02-23', rows)?.kcal).toBe(2000);
    expect(targetOn('2027-02-24', rows)?.kcal).toBe(2135); // validFrom == day counts for that day
    expect(targetOn('2027-02-25', rows)?.kcal).toBe(2135);
    expect(targetOn('2026-12-31', rows)).toBeNull();
    expect(targetOn('2027-02-24', [])).toBeNull();
  });

  it('a target changed on Wednesday: 2 000 until Tuesday, 2 135 from Wednesday; eating 2 100 every day is NOT a problem, the average of the daily deviations is about +4', () => {
    const targets = [t('2027-01-01', 2000), t('2027-02-24', 2135)];
    const i = input({ entries: week(WEEK, 2100), targets });
    expect(weekReview(i).problem.code).toBe('none');
    const n = weekNumbers(i);
    expect(n.avgDeviationKcal).toBe(4); // (+100 +100 −35 ×5) / 7 = +3,57
    expect(n.targetKcal).toBe(2096); // the average of the targets of the compared days: (2 × 2 000 + 5 × 2 135) / 7
    expect(n.targetSegments).toEqual([
      { from: MON, to: TUE, kcal: 2000, proteinG: 150, waterMl: 2400 },
      { from: WED, to: SUN, kcal: 2135, proteinG: 150, waterMl: 2400 },
    ]);
    expect(n.countedDaysWithoutTarget).toBe(0);
  });

  it('a target changed on the LAST day (Sunday): eating each day exactly the target of that day is no problem; judged by the final target alone it WOULD have been a false "under 10 %" (the old behaviour)', () => {
    const targets = [t('2027-01-01', 1600), t('2027-02-28', 2200)];
    const ate = perDay([1600, 1600, 1600, 1600, 1600, 1600, 2200]);
    expect(weekReview(input({ entries: ate, targets })).problem.code).toBe('none');
    const old = weekReview(input({ entries: ate, targets: [t('2027-01-01', 2200)] })); // today's target for the whole week
    expect(old.problem).toMatchObject({ code: 'kcal_off', direction: 'under' });
  });

  it('the same for protein and water: each day against its own target (the old way would have said "low")', () => {
    const targets = [t('2027-01-01', 2200, 100, 1500), t('2027-02-28', 2200, 200, 3000)];
    const ate = perDay(WEEK.map(() => 2200), [100, 100, 100, 100, 100, 100, 200]);
    const waterAte = WEEK.map((d, i) => water(d, i === 6 ? 3000 : 1500));
    expect(weekReview(input({ entries: ate, targets, measurements: [...constantWeights(80), ...waterAte] })).problem.code).toBe('none');
    const old = weekReview(input({ entries: ate, targets: [t('2027-01-01', 2200, 200, 3000)], measurements: [...constantWeights(80), ...waterAte] }));
    expect(old.problem.code).toBe('protein_low');
    const oldWater = weekReview(input({ entries: week(WEEK, 2200, 200), targets: [t('2027-01-01', 2200, 200, 3000)], measurements: [...constantWeights(80), ...waterAte] }));
    expect(oldWater.problem.code).toBe('water_low');
  });

  it('the average of the daily deviations decides: really over the target of each day is still found, and the gap is that average', () => {
    const targets = [t('2027-01-01', 2000), t('2027-02-24', 2135)];
    const r = weekReview(input({ entries: perDay([2400, 2400, 2500, 2500, 2500, 2500, 2500]), targets }));
    // deviations: +400 +400 +365 ×5 = 2 625 / 7 = 375 ; the average target is 2 096,4 ; 375 / 2 096 = 17,9 % > 10 %
    expect(r.problem).toMatchObject({ code: 'kcal_off', direction: 'over', avgKcal: 2471, targetKcal: 2096, gapKcal: 375 });
    expect(r.action).toEqual({ code: 'toward_kcal', direction: 'less', gapKcal: 375 });
  });

  it('a change on the first day of the week: one target all week; a change that was before the previous week only: one target in both weeks', () => {
    const first = weekNumbers(input({ targets: [t('2027-01-01', 2000), t(MON, 2135)] }));
    expect(first.targetSegments).toEqual([{ from: MON, to: SUN, kcal: 2135, proteinG: 150, waterMl: 2400 }]);
    expect(first.previousTargetSegments).toEqual([{ from: PREVIOUS[0], to: PREVIOUS[6], kcal: 2000, proteinG: 150, waterMl: 2400 }]);
    const old = weekNumbers(input({ targets: [t('2027-01-01', 2000), t('2027-02-10', 2135)] }));
    expect(old.targetSegments).toHaveLength(1);
    expect(old.previousTargetSegments).toHaveLength(1);
    expect(old.targetKcal).toBe(2135);
  });

  it('days before the first target have no target: they are left out of the comparison (never compared with 0 or with the later target) and the numbers say how many', () => {
    const targets = [t(THU, 2200)];
    const ate = perDay([5000, 5000, 5000, 2200, 2200, 2200, 2200]); // the first three days are far over, but there was no target yet
    const i = input({ entries: ate, targets });
    expect(weekReview(i).problem.code).toBe('none');
    const n = weekNumbers(i);
    expect(n.countedDaysWithoutTarget).toBe(3);
    expect(n.avgDeviationKcal).toBe(0);
    expect(n.targetSegments).toEqual([{ from: THU, to: SUN, kcal: 2200, proteinG: 150, waterMl: 2400 }]);
    expect(n.missing.target).toBe(false);
    expect(weekNumbers(input({ targets: [t('2027-03-05', 2200)] })).missing.target).toBe(true); // the only target starts after the week
    expect(weekNumbers(input({ targets: [t('2027-03-05', 2200)] })).countedDaysWithoutTarget).toBe(7);
  });

  it('no deviation can be told without any target: null, never 0', () => {
    const n = weekNumbers(input({ targets: [] }));
    expect(n.avgDeviationKcal).toBeNull();
    expect(n.targetKcal).toBeNull();
    expect(n.targetSegments).toEqual([]);
  });

  it('with one target all week the new rule gives the old numbers (average / target)', () => {
    const r = weekReview(input({ entries: week(WEEK, 2500) }));
    expect(r.problem).toEqual({ code: 'kcal_off', direction: 'over', avgKcal: 2500, targetKcal: 2200, gapKcal: 300 });
  });
});
