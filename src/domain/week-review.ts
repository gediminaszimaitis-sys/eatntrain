// A5 "Savaitės apžvalga": ONE trend, ONE problem, ONE action for the last full week, all from the same numbers. No AI: the problem is picked by a
// fixed priority and the action is a template with a number from a formula. Pure code (no React, no Supabase); the sentences are in src/i18n/lt.ts.
//
//   week      = the last COMPLETED week, Monday to Sunday (Europe/Vilnius); on a Monday it is the week that has just ended.
//   trend     = the change of the smoothed weight over the week, against what the goal asks (lose / gain % of body weight per week, or keep).
//   problem   = the first of: too little logged (under 5 counted days), kcal more than 10 % off the target, protein under 90 % of the target,
//               more than 20 % of the entries without kcal, water under 70 % of the target; else "no big problems".
//   target    = EVERY DAY is compared with the target that was IN FORCE THAT DAY (the newest targets row with valid_from <= the day), never with
//               today's target (owner 2026-12-28): after a confirmed A2 change in the middle of the week the earlier days must not be judged by the new
//               number. A day before the first target has no target: it is left out of the target comparison (never compared with 0 or with a later one).
//               The week's figure is the AVERAGE OF THE DAILY DEVIATIONS (day value − that day's target) over the days that have both a value and a target;
//               the share is that average deviation / the average of those days' targets. With one target all week this is the old "average / target".
//               kcal: |share| > 10 % is a problem; protein: share < −10 % (= average under 90 % of the target); water: share < −30 % (= under 70 %).
//   action    = one sentence for that problem, with the gap in numbers.
// "Counted day" is the same rule as in A2 (intake-days.ts). Unknown is never 0: a day without protein (or with an entry without it) is left
// out of the protein average, a day without water records is left out of the water average, and a check that has no data is skipped.
import { formatNumber } from '../i18n/format.ts';
import { weightFacts } from './adapt.ts';
import { addDays, weekdayIndex } from './dates.ts';
import type { Goal } from './goals.ts';
import { intakeDays, summarize, type IntakeDay, type IntakeEntry, type IntakeSummary } from './intake-days.ts';
import type { Measurement } from './measurements.ts';

/** Fewer counted days than this in the week: "too little logged". */
export const MIN_COUNTED_WEEK_DAYS = 5;
/** The average kcal may differ from the target by this share before it is a problem. */
export const KCAL_OFF_SHARE = 0.1;
export const PROTEIN_LOW_SHARE = 0.9;
export const WATER_LOW_SHARE = 0.7;
export const UNKNOWN_ENTRIES_SHARE = 0.2;
/** Protein and water averages need at least this many days with data (one day would be noise). */
export const MIN_DAYS_WITH_DATA = 3;
/** A weight change under this many kg is "flat". */
export const FLAT_KG = 0.1;
/** Keeping the weight: a change up to this many kg in a week is "on track". */
export const MAINTAIN_TOLERANCE_KG = 0.3;
/** The week's change against the asked change: this share … */
export const ON_TRACK_FROM = 0.5;
export const ON_TRACK_TO = 1.5;

export type WeekRange = { start: string; end: string };

/** The last completed Monday–Sunday week and the one before it. */
export function weekOf(today: string): { week: WeekRange; previous: WeekRange } {
  const sinceMonday = (weekdayIndex(today) + 6) % 7;
  const thisMonday = addDays(today, -sinceMonday);
  return {
    week: { start: addDays(thisMonday, -7), end: addDays(thisMonday, -1) },
    previous: { start: addDays(thisMonday, -14), end: addDays(thisMonday, -8) },
  };
}

export type WeekProfile = { goal: Goal | null; ratePct: number | null };
/** One row of the target history: in force from `validFrom` (a Vilnius date) until the next row's date. */
export type WeekTarget = { validFrom: string; kcal: number | null; proteinG: number | null; waterMl: number | null };

/** The target in force on `day`: the newest row with validFrom <= day; null before the first target. */
export function targetOn(day: string, targets: readonly WeekTarget[]): WeekTarget | null {
  let best: WeekTarget | null = null;
  for (const t of targets) if (t.validFrom <= day && (best === null || t.validFrom > best.validFrom)) best = t;
  return best;
}

/** One stretch of days of a week with the same target. */
export type TargetSegment = { from: string; to: string; kcal: number | null; proteinG: number | null; waterMl: number | null };

/** The targets in force in a week as stretches of days (days before the first target are left out). */
export function targetSegments(range: WeekRange, targets: readonly WeekTarget[]): TargetSegment[] {
  const out: TargetSegment[] = [];
  let current: WeekTarget | null = null;
  for (let d = range.start; d <= range.end; d = addDays(d, 1)) {
    const t = targetOn(d, targets);
    if (t === null) {
      current = null;
      continue;
    }
    const last = out[out.length - 1];
    if (current === t && last) last.to = d;
    else out.push({ from: d, to: d, kcal: t.kcal, proteinG: t.proteinG, waterMl: t.waterMl });
    current = t;
  }
  return out;
}

export type WeekInput = {
  today: string;
  /** The diary entries that are not deleted (at least the last two weeks). */
  entries: readonly IntakeEntry[];
  /** Weight and water records that are not deleted (weights: at least 60 days back, water: the last two weeks). */
  measurements: readonly Measurement[];
  profile: WeekProfile;
  /** The target history (any order): at least the row in force on the first day of the previous week and every row after it. */
  targets: readonly WeekTarget[];
};

export type TrendDirection = 'down' | 'flat' | 'up' | 'unknown';
export type TrendVsGoal = 'on_track' | 'faster' | 'slower' | 'opposite' | 'drifting' | 'unknown';
export type WeekTrend = {
  direction: TrendDirection;
  vsGoal: TrendVsGoal;
  /** The smoothed change over the week, kg (null: fewer than 2 weigh-in days in the week). */
  changeKg: number | null;
  /** What the goal asks for the week, kg (negative = loss); null for "unknown". */
  expectedKg: number | null;
  weighIns: number;
};

export type Problem =
  | { code: 'few_data'; countedDays: number }
  | { code: 'kcal_off'; direction: 'over' | 'under'; avgKcal: number; targetKcal: number; gapKcal: number }
  | { code: 'protein_low'; avgG: number; targetG: number; gapG: number }
  | { code: 'unknown_share'; sharePct: number; unknown: number; entries: number }
  | { code: 'water_low'; avgMl: number; targetMl: number; gapMl: number }
  | { code: 'none' };

export type Action =
  | { code: 'log_more'; days: number }
  | { code: 'toward_kcal'; direction: 'less' | 'more'; gapKcal: number }
  | { code: 'more_protein'; gapG: number }
  | { code: 'know_values' }
  | { code: 'more_water'; gapMl: number }
  | { code: 'keep_going' };

export type WeekReview = {
  week: WeekRange;
  countedDays: number;
  /** Average kcal of the counted days (whole kcal), null when no day counts. */
  avgKcal: number | null;
  trend: WeekTrend;
  problem: Problem;
  action: Action;
  /** The week before, for a comparison on the screen. */
  previous: { week: WeekRange; countedDays: number; avgKcal: number | null; changeKg: number | null };
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const rounded = (n: number): number => Math.round(n);

const dayList = (range: WeekRange): string[] => {
  const out: string[] = [];
  for (let d = range.start; d <= range.end; d = addDays(d, 1)) out.push(d);
  return out;
};

/** The value of every day that has one (protein: counted days where EVERY entry has protein; a partial sum would be too low). */
function proteinPerDay(days: readonly IntakeDay[]): { date: string; value: number }[] {
  return days.filter((d) => d.status === 'counted' && d.proteinG !== null).map((d) => ({ date: d.date, value: d.proteinG as number }));
}

/** Water per day for the days that have a water record (a day without a record is not a day of 0 ml). */
function waterPerDay(measurements: readonly Measurement[], week: WeekRange): { date: string; value: number }[] {
  const perDay = new Map<string, number>();
  for (const m of measurements) {
    if (m.kind === 'water' && m.localDate >= week.start && m.localDate <= week.end) perDay.set(m.localDate, (perDay.get(m.localDate) ?? 0) + m.amount);
  }
  return [...perDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, value]) => ({ date, value }));
}

/** A value series against the targets in force on its days. */
export type VsTargets = {
  /** Days that have a value AND a target (the days that are compared). */
  days: number;
  /** Average of the values and of the targets over those days (not rounded). */
  avg: number;
  avgTarget: number;
  /** Average of the daily deviations (value − that day's target); equals avg − avgTarget. */
  avgDeviation: number;
  /** Days that had a value but no target (left out). */
  withoutTarget: number;
};

function vsTargets(items: readonly { date: string; value: number }[], targets: readonly WeekTarget[], pick: (t: WeekTarget) => number | null): VsTargets | null {
  const pairs: { value: number; target: number }[] = [];
  let without = 0;
  for (const it of items) {
    const t = targetOn(it.date, targets);
    const v = t === null ? null : pick(t);
    if (v === null || !isNum(v) || v <= 0) without++;
    else pairs.push({ value: it.value, target: v });
  }
  if (pairs.length === 0) return null;
  const n = pairs.length;
  const avg = pairs.reduce((s, p) => s + p.value, 0) / n;
  const avgTarget = pairs.reduce((s, p) => s + p.target, 0) / n;
  const avgDeviation = pairs.reduce((s, p) => s + (p.value - p.target), 0) / n;
  return { days: n, avg, avgTarget, avgDeviation, withoutTarget: without };
}

/** The target of a week for display when nothing is compared: the average of the targets in force on the days that have one. */
function weekAverageTarget(range: WeekRange, targets: readonly WeekTarget[], pick: (t: WeekTarget) => number | null): number | null {
  const vals: number[] = [];
  for (const d of dayList(range)) {
    const t = targetOn(d, targets);
    const v = t === null ? null : pick(t);
    if (v !== null && isNum(v) && v > 0) vals.push(v);
  }
  return vals.length === 0 ? null : vals.reduce((s, v) => s + v, 0) / vals.length;
}

const pickKcal = (t: WeekTarget): number | null => t.kcal;
const pickProtein = (t: WeekTarget): number | null => t.proteinG;
const pickWater = (t: WeekTarget): number | null => t.waterMl;

/** The entries of the week and how many of them have no kcal. */
function unknownShare(entries: readonly IntakeEntry[], week: WeekRange): { unknown: number; entries: number } {
  const inWeek = entries.filter((e) => e.localDate >= week.start && e.localDate <= week.end);
  return { unknown: inWeek.filter((e) => !isNum(e.kcal)).length, entries: inWeek.length };
}

function weekTrend(range: WeekRange, measurements: readonly Measurement[], profile: WeekProfile): WeekTrend {
  const f = weightFacts(measurements, range.start, range.end);
  const base = f.startKg ?? f.firstKg;
  if (f.weighIns < 2 || base === null || f.endKg === null) return { direction: 'unknown', vsGoal: 'unknown', changeKg: null, expectedKg: null, weighIns: f.weighIns };
  const change = f.endKg - base;
  const direction: TrendDirection = Math.abs(change) < FLAT_KG ? 'flat' : change < 0 ? 'down' : 'up';
  let vsGoal: TrendVsGoal = 'unknown';
  let expected: number | null = null;
  if (profile.goal === 'maintain') {
    vsGoal = Math.abs(change) <= MAINTAIN_TOLERANCE_KG ? 'on_track' : 'drifting';
    expected = 0;
  } else if ((profile.goal === 'lose' || profile.goal === 'gain') && isNum(profile.ratePct) && profile.ratePct > 0) {
    expected = (profile.goal === 'lose' ? -1 : 1) * (profile.ratePct / 100) * f.endKg;
    if (direction !== 'flat' && change * expected < 0) vsGoal = 'opposite';
    else {
      const ratio = change / expected;
      vsGoal = ratio < ON_TRACK_FROM ? 'slower' : ratio <= ON_TRACK_TO ? 'on_track' : 'faster';
    }
  }
  return { direction, vsGoal, changeKg: Math.round(change * 100) / 100, expectedKg: expected === null ? null : Math.round(expected * 100) / 100, weighIns: f.weighIns };
}

/** The review of the last completed week. */
export function weekReview(input: WeekInput): WeekReview {
  const { week, previous } = weekOf(input.today);
  const days = intakeDays(input.entries, week.start, week.end);
  const sum = summarize(days);
  const trend = weekTrend(week, input.measurements, input.profile);

  const prevSum = summarize(intakeDays(input.entries, previous.start, previous.end));
  const prevTrend = weekTrend(previous, input.measurements, input.profile);

  let problem: Problem = { code: 'none' };
  let action: Action = { code: 'keep_going' };
  const avgExact = sum.avgKcal;

  // 1. too little logged
  if (sum.counted < MIN_COUNTED_WEEK_DAYS) {
    problem = { code: 'few_data', countedDays: sum.counted };
    action = { code: 'log_more', days: MIN_COUNTED_WEEK_DAYS };
  }

  // 2. kcal more than 10 % off the target (each counted day against the target of THAT day; average of the daily deviations)
  const kcalVs = vsTargets(days.filter((d) => d.status === 'counted').map((d) => ({ date: d.date, value: d.kcal as number })), input.targets, pickKcal);
  if (problem.code === 'none' && kcalVs !== null && Math.abs(kcalVs.avgDeviation) / kcalVs.avgTarget > KCAL_OFF_SHARE) {
    const direction = kcalVs.avgDeviation > 0 ? 'over' : 'under';
    const gap = rounded(Math.abs(kcalVs.avgDeviation));
    problem = { code: 'kcal_off', direction, avgKcal: rounded(kcalVs.avg), targetKcal: rounded(kcalVs.avgTarget), gapKcal: gap };
    action = { code: 'toward_kcal', direction: direction === 'over' ? 'less' : 'more', gapKcal: gap };
  }

  // 3. protein under 90 % of the target (only days where every entry has protein and that have a target; at least 3 such days)
  if (problem.code === 'none') {
    const protein = vsTargets(proteinPerDay(days), input.targets, pickProtein);
    if (protein !== null && protein.days >= MIN_DAYS_WITH_DATA && protein.avg < protein.avgTarget * PROTEIN_LOW_SHARE) {
      const gap = rounded(-protein.avgDeviation);
      problem = { code: 'protein_low', avgG: rounded(protein.avg), targetG: rounded(protein.avgTarget), gapG: gap };
      action = { code: 'more_protein', gapG: gap };
    }
  }

  // 4. more than 20 % of the week's entries without kcal
  if (problem.code === 'none') {
    const share = unknownShare(input.entries, week);
    if (share.entries > 0 && share.unknown * 5 > share.entries) {
      problem = { code: 'unknown_share', sharePct: rounded((share.unknown / share.entries) * 100), unknown: share.unknown, entries: share.entries };
      action = { code: 'know_values' };
    }
  }

  // 5. water under 70 % of the target (only days with a water record and a target; at least 3 such days)
  if (problem.code === 'none') {
    const water = vsTargets(waterPerDay(input.measurements, week), input.targets, pickWater);
    if (water !== null && water.days >= MIN_DAYS_WITH_DATA && water.avg < water.avgTarget * WATER_LOW_SHARE) {
      const gap = rounded(-water.avgDeviation);
      problem = { code: 'water_low', avgMl: rounded(water.avg), targetMl: rounded(water.avgTarget), gapMl: gap };
      action = { code: 'more_water', gapMl: gap };
    }
  }

  return {
    week, countedDays: sum.counted, avgKcal: avgExact === null ? null : rounded(avgExact), trend, problem, action,
    previous: { week: previous, countedDays: prevSum.counted, avgKcal: prevSum.avgKcal === null ? null : rounded(prevSum.avgKcal), changeKg: prevTrend.changeKg },
  };
}

// ---- the numbers behind the review, for "kaip skaičiuota" on the screen (the same helpers as above, so they cannot disagree with the review) ----

export type WeekNumbers = {
  week: WeekRange;
  /** Days of the week (7) and how the counting went (the same rule as A2: why a day was not counted). */
  summary: IntakeSummary;
  /** Average kcal of the counted days (whole kcal). null = unknown. */
  avgKcal: number | null;
  /**
   * The target of the kcal check: the average of the targets in force on the compared days (= the single target when only one was in force);
   * when no day is compared, the average of the week's targets; null when the week has no kcal target at all.
   */
  targetKcal: number | null;
  /** The average of the daily deviations from each day's own target (whole kcal; negative = under), and the counted days that had no target (left out). */
  avgDeviationKcal: number | null;
  countedDaysWithoutTarget: number;
  /** The protein average over the days where every entry has protein and that have a target, and how many days that is; null when fewer than 3 days. */
  protein: { avgG: number; days: number } | null;
  targetProteinG: number | null;
  /** Entries of the week and those without kcal. */
  entries: number;
  unknownEntries: number;
  /** The water average over the days that have a water record and a target, and how many days that is; null when fewer than 3 days. */
  water: { avgMl: number; days: number } | null;
  targetWaterMl: number | null;
  /** The smoothed weight change over the week (kg), what the goal asks (kg) and the weigh-in days. */
  changeKg: number | null;
  expectedKg: number | null;
  weighIns: number;
  /** The targets in force during the week, as stretches of days (days before the first target are not in it); two or more = the target changed in the week. */
  targetSegments: TargetSegment[];
  /** The same for the week before. */
  previousTargetSegments: TargetSegment[];
  /** What is missing for a full review: the target (kcal, protein and water checks are skipped) and the goal (the trend cannot be compared). */
  missing: { target: boolean; goal: boolean };
};

export function weekNumbers(input: WeekInput): WeekNumbers {
  const { week, previous } = weekOf(input.today);
  const days = intakeDays(input.entries, week.start, week.end);
  const summary = summarize(days);
  const trend = weekTrend(week, input.measurements, input.profile);
  const kcalVs = vsTargets(days.filter((d) => d.status === 'counted').map((d) => ({ date: d.date, value: d.kcal as number })), input.targets, pickKcal);
  const proteinVs = vsTargets(proteinPerDay(days), input.targets, pickProtein);
  const waterVs = vsTargets(waterPerDay(input.measurements, week), input.targets, pickWater);
  const protein = proteinVs !== null && proteinVs.days >= MIN_DAYS_WITH_DATA ? proteinVs : null;
  const water = waterVs !== null && waterVs.days >= MIN_DAYS_WITH_DATA ? waterVs : null;
  const share = unknownShare(input.entries, week);
  const segments = targetSegments(week, input.targets);
  const avg = (v: number | null): number | null => (v === null ? null : rounded(v));
  return {
    week, summary, avgKcal: summary.avgKcal === null ? null : rounded(summary.avgKcal),
    targetKcal: avg(kcalVs !== null ? kcalVs.avgTarget : weekAverageTarget(week, input.targets, pickKcal)),
    avgDeviationKcal: kcalVs === null ? null : rounded(kcalVs.avgDeviation),
    countedDaysWithoutTarget: kcalVs === null ? summary.counted : kcalVs.withoutTarget,
    protein: protein === null ? null : { avgG: rounded(protein.avg), days: protein.days },
    targetProteinG: avg(protein !== null ? protein.avgTarget : weekAverageTarget(week, input.targets, pickProtein)),
    entries: share.entries, unknownEntries: share.unknown,
    water: water === null ? null : { avgMl: rounded(water.avg), days: water.days },
    targetWaterMl: avg(water !== null ? water.avgTarget : weekAverageTarget(week, input.targets, pickWater)),
    changeKg: trend.changeKg, expectedKg: trend.expectedKg, weighIns: trend.weighIns,
    targetSegments: segments, previousTargetSegments: targetSegments(previous, input.targets),
    missing: {
      target: !segments.some((g) => (isNum(g.kcal) && g.kcal > 0) || (isNum(g.proteinG) && g.proteinG > 0) || (isNum(g.waterMl) && g.waterMl > 0)),
      goal: input.profile.goal === null,
    },
  };
}

/**
 * Whether there is anything to review at all: false when the two weeks (the last completed week and the one before it) have no diary entry,
 * no weighing and no water record. Then the first review is still to come ("after the first full week").
 */
export function hasWeekData(input: WeekInput): boolean {
  const { week, previous } = weekOf(input.today);
  return input.entries.some((e) => e.localDate >= previous.start && e.localDate <= week.end)
    || input.measurements.some((m) => m.localDate >= previous.start && m.localDate <= week.end);
}

// ---- the three sentences. The words live in src/i18n/lt.ts; this only picks and fills them. ----

export type WeekTexts = {
  trend: { unknown: string; down: (kg: string) => string; flat: string; up: (kg: string) => string };
  vsGoal: { on_track: string; faster: string; slower: string; opposite: string; drifting: string };
  problem: {
    few_data: (counted: number, needed: number) => string;
    kcal_over: (avg: string, target: string) => string;
    kcal_under: (avg: string, target: string) => string;
    protein_low: (avg: string, target: string) => string;
    unknown_share: (pct: string) => string;
    water_low: (avg: string, target: string) => string;
    none: string;
  };
  action: {
    log_more: (days: number) => string;
    kcal_less: (gap: string) => string;
    kcal_more: (gap: string) => string;
    more_protein: (gap: string) => string;
    know_values: string;
    more_water: (gap: string) => string;
    keep_going: string;
  };
};

export function renderWeekReview(r: WeekReview, t: WeekTexts): { trend: string; problem: string; action: string } {
  const n = (v: number): string => formatNumber(v);
  const tr = r.trend;
  let trend = t.trend.unknown;
  if (tr.changeKg !== null) {
    const kg = formatNumber(Math.abs(tr.changeKg), 1);
    trend = tr.direction === 'flat' ? t.trend.flat : tr.direction === 'down' ? t.trend.down(kg) : t.trend.up(kg);
    if (tr.vsGoal !== 'unknown') trend = `${trend} ${t.vsGoal[tr.vsGoal]}`;
  }
  const p = r.problem;
  const problem =
    p.code === 'few_data' ? t.problem.few_data(p.countedDays, MIN_COUNTED_WEEK_DAYS)
    : p.code === 'kcal_off' ? (p.direction === 'over' ? t.problem.kcal_over : t.problem.kcal_under)(n(p.avgKcal), n(p.targetKcal))
    : p.code === 'protein_low' ? t.problem.protein_low(n(p.avgG), n(p.targetG))
    : p.code === 'unknown_share' ? t.problem.unknown_share(n(p.sharePct))
    : p.code === 'water_low' ? t.problem.water_low(n(p.avgMl), n(p.targetMl))
    : t.problem.none;
  const a = r.action;
  const action =
    a.code === 'log_more' ? t.action.log_more(a.days)
    : a.code === 'toward_kcal' ? (a.direction === 'less' ? t.action.kcal_less : t.action.kcal_more)(n(a.gapKcal))
    : a.code === 'more_protein' ? t.action.more_protein(n(a.gapG))
    : a.code === 'more_water' ? t.action.more_water(n(a.gapMl))
    : a.code === 'know_values' ? t.action.know_values
    : t.action.keep_going;
  return { trend, problem, action };
}
