// A2 "Savaitinis tikslų perskaičiavimas": a suggested new kcal target from what the person really ate and how the weight trend moved.
// A formula, never AI (SPEC "Patarėjo skaičiavimai"). Pure code: no React, no Supabase. Nothing here saves anything: the screen shows the
// suggestion with its reason and only a confirmation writes a new `targets` row.
//
//   window      = the last 28 days ending YESTERDAY (today is not finished) when at least 20 of them count (see intake-days.ts);
//                 else the last 14 days when at least 10 of them count; else nothing is suggested.
//   weights     = at least 4 weigh-in days inside the window, at least 10 days between the first and the last of them, and a weight
//                 (a smoothed trend value) from the day BEFORE the window, so that the change covers exactly the window's days.
//   energy use  = average kcal of the counted days − (trend at the end − trend before the window, kg) × 7 700 / days in the window
//   new target  = the A1 rule with that measured energy use: use − rate % × kg × 7 700 / 7 (lose), + (gain), = use (maintain)
//                 then: the floors (1 % of body weight per week, never below the resting energy, 500…10 000 kcal), then the step limit
//                 (at most ±150 kcal from the current target); the floors win over the step limit (they are safety, the step is only speed).
//   no change   = a difference under 50 kcal is "the target fits": nothing is suggested.
//   too soon    = never within 7 days after the current target started (a change must be judged after a whole week of it).
// The weight trend lags behind real changes (it is smoothed), so the energy use is a rough estimate; the ±150 step limit protects from it.
import { formatNumber } from '../i18n/format.ts';
import { addDays, daysBetween } from './dates.ts';
import { ageFromBirthYear, bmrOf, FAT_SHARE, goalProblems, KCAL_PER_KG, macrosFor, MAX_RATE_PCT, weeklyLossPct, type Goal, type Sex } from './goals.ts';
import { intakeDays, summarize, type IntakeEntry, type IntakeSummary } from './intake-days.ts';
import { dayWeights, gramsToKg, type Measurement } from './measurements.ts';
import { KCAL_MAX, KCAL_MIN } from './targets.ts';
import { trendSeries } from './trend.ts';

export const WINDOW_LONG_DAYS = 28;
export const MIN_COUNTED_LONG = 20;
export const WINDOW_SHORT_DAYS = 14;
export const MIN_COUNTED_SHORT = 10;
export const MIN_WEIGH_IN_DAYS = 4;
export const MIN_WEIGH_SPAN_DAYS = 10;
/** The most a suggestion moves the kcal target from the current one (the SPEC says ±150 kcal). */
export const MAX_STEP_KCAL = 150;
/** A smaller difference is "the target fits". */
export const MIN_CHANGE_KCAL = 50;
/** A suggestion comes at the earliest this many days after the current target started. */
export const WAIT_DAYS = 7;
/** The measured energy use must be inside [1 × BMR, 2.5 × BMR]; outside it the data cannot be right. */
export const TDEE_MAX_FACTOR = 2.5;
/** Days before the window that smooth the trend. */
const WARMUP_DAYS = 30;

export type AdaptProfile = {
  heightCm: number | null;
  birthYear: number | null;
  sex: Sex | null;
  goal: Goal | null;
  /** % of body weight per week; null is the same as 0 for "maintain". */
  ratePct: number | null;
};

/** The target that applies now. `source` null (an old row) is treated like 'manual': the person's own numbers are not overwritten. */
export type CurrentTarget = {
  validFrom: string;
  kcal: number | null;
  proteinG: number | null;
  fatG: number | null;
  carbsG: number | null;
  waterMl: number | null;
  source: 'auto' | 'manual' | null;
};

export type AdaptInput = {
  /** Today in Europe/Vilnius (YYYY-MM-DD). */
  today: string;
  /** The diary entries that are NOT deleted (the caller reads at least the last 28 days). */
  entries: readonly IntakeEntry[];
  /** The weight records that are not deleted (the caller reads at least the last 60 days; the weights of other kinds are ignored). */
  weights: readonly Measurement[];
  profile: AdaptProfile;
  target: CurrentTarget | null;
};

export type InsufficientReason = 'few_days' | 'few_weights' | 'no_start_weight' | 'no_profile' | 'implausible';

/** The exact numbers behind "not enough data", so the screen can say what is missing. */
export type AdaptCounts = {
  /** The window the weigh-in numbers are about: 28 when it has enough counted days, else 14. */
  windowDays: number;
  /** Counted days in the last 28 and the last 14 days (needs 20 and 10). */
  counted28: number;
  counted14: number;
  /** In that window: weigh-in days and the days between the first and the last of them (needs 4 and 10). */
  weighIns: number;
  weighSpanDays: number;
  /** The measured energy use when that is what failed ('implausible'). */
  tdeeEstimate: number | null;
};

/** What the suggestion rests on. */
export type Evidence = {
  windowDays: number;
  windowStart: string;
  windowEnd: string;
  countedDays: number;
  excluded: { days: number; unknownKcal: number; notLogged: number; tinyDay: number; noEntries: number };
  /** Counted days that had some entries without kcal (their sum is a little too low). */
  someUnknownDays: number;
  avgKcal: number;
  /** The smoothed weight before the window and at its end, kg. */
  weightStartKg: number;
  weightEndKg: number;
  weightChangeKg: number;
  /** The measured energy use (whole kcal) and the resting energy at the end weight. */
  tdee: number;
  bmr: number;
};

export type AdaptClamp = 'bmr' | 'rate_cap' | 'kcal_min' | 'kcal_max';
export type MacrosClamp = 'fat_cut' | 'protein_over_kcal';

export type Suggestion = {
  status: 'suggest';
  kcal: number;
  previousKcal: number;
  /** The kcal the formula asks for before the step limit. */
  idealKcal: number;
  proteinG: number | null;
  fatG: number | null;
  carbsG: number | null;
  waterMl: number | null;
  /** The step limit made the change smaller than the formula asks. */
  stepLimited: boolean;
  /** A floor moved the kcal (resting energy, 1 % per week, 500…10 000). */
  clamp: AdaptClamp | null;
  macrosClamp: MacrosClamp | null;
  /** The weekly weight change in % of body weight that this target gives against the measured energy use (positive = loss). */
  effectiveRatePct: number;
  goal: Goal;
  ratePct: number;
  evidence: Evidence;
};

export type AdaptResult =
  | { status: 'no_target' }
  | { status: 'too_soon'; availableFrom: string }
  | { status: 'insufficient'; reasons: InsufficientReason[]; counts: AdaptCounts }
  | { status: 'ok_no_change'; kcal: number; idealKcal: number; evidence: Evidence }
  | Suggestion;

const round1 = (n: number): number => Math.round(n * 10) / 10;
const KCAL_PER_KG_PER_DAY = KCAL_PER_KG / 7;

export type WeightFacts = {
  weighIns: number;
  /** Days between the first and the last weigh-in inside the window. */
  spanDays: number;
  /** The smoothed weight on the day BEFORE the window (null: no weigh-in in the 31 days up to it). */
  startKg: number | null;
  /** The smoothed weight on the first weigh-in day inside the window. */
  firstKg: number | null;
  /** The smoothed weight at the end of the window (null: no weigh-in inside it). */
  endKg: number | null;
};

/** The weigh-ins of the window and the smoothed weight before it and at its end. */
export function weightFacts(records: readonly Measurement[], start: string, end: string): WeightFacts {
  const byDay = new Map(dayWeights(records).map((d) => [d.date, d.grams]));
  const first = addDays(start, -1 - WARMUP_DAYS);
  const total = daysBetween(first, end) + 1;
  const dates: string[] = [];
  for (let i = 0; i < total; i++) dates.push(addDays(first, i));
  const raw = dates.map((d) => (byDay.has(d) ? gramsToKg(byDay.get(d) as number) : null));
  const trend = trendSeries(raw);
  const beforeIdx = WARMUP_DAYS; // the day before the window
  const inWindow = dates.map((d, i) => ({ d, i })).filter((x) => x.d >= start && raw[x.i] !== null);
  const weighIns = inWindow.length;
  const spanDays = weighIns > 0 ? daysBetween(inWindow[0].d, inWindow[weighIns - 1].d) : 0;
  return { weighIns, spanDays, startKg: trend[beforeIdx], firstKg: weighIns > 0 ? trend[inWindow[0].i] : null, endKg: weighIns > 0 ? trend[trend.length - 1] : null };
}

type Attempt = { windowDays: number; start: string; end: string; summary: IntakeSummary; weights: WeightFacts; daysOk: boolean; weightsOk: boolean; startWeightOk: boolean };

function attempt(input: AdaptInput, windowDays: number, minCounted: number): Attempt {
  const end = addDays(input.today, -1);
  const start = addDays(end, -(windowDays - 1));
  const summary = summarize(intakeDays(input.entries, start, end));
  const weights = weightFacts(input.weights, start, end);
  return {
    windowDays, start, end, summary, weights,
    daysOk: summary.counted >= minCounted,
    weightsOk: weights.weighIns >= MIN_WEIGH_IN_DAYS && weights.spanDays >= MIN_WEIGH_SPAN_DAYS,
    startWeightOk: weights.startKg !== null,
  };
}

/** The first problem of a profile that A2 cannot work without, or null. (Activity and the weight are not needed: the weight comes from the trend.) */
function profileUsable(p: AdaptProfile, thisYear: number, weightKg: number): boolean {
  const ratePct = p.ratePct ?? (p.goal === 'maintain' ? 0 : null);
  const problems = goalProblems({ heightCm: p.heightCm, birthYear: p.birthYear, sex: p.sex, activity: 'light', weightKg, goal: p.goal, ratePct }, thisYear);
  return !(problems.height || problems.birth_year || problems.age || problems.sex || problems.goal || problems.rate);
}

/** Floors that always hold: 1 % of body weight per week, the resting energy, and the database range. */
function withFloors(kcal: number, tdee: number, weightKg: number, bmr: number): { kcal: number; clamp: AdaptClamp | null } {
  const capFloor = Math.ceil(tdee - (MAX_RATE_PCT / 100) * weightKg * KCAL_PER_KG_PER_DAY - 1e-9);
  const bmrFloor = Math.ceil(bmr);
  let v = kcal;
  let clamp: AdaptClamp | null = null;
  if (v < capFloor) {
    v = capFloor;
    clamp = 'rate_cap';
  }
  if (v < bmrFloor) {
    v = bmrFloor;
    clamp = 'bmr';
  }
  if (v < KCAL_MIN) {
    v = KCAL_MIN;
    clamp = 'kcal_min';
  } else if (v > KCAL_MAX) {
    v = KCAL_MAX;
    clamp = 'kcal_max';
  }
  return { kcal: v, clamp };
}

/** Protein, fat and carbohydrate for the new kcal. Automatic target: all by the A1 formula. Own (manual) target: protein stays, fat 25 % of kcal, carbohydrate the rest. */
function macrosForTarget(kcal: number, weightKg: number, goal: Goal, t: CurrentTarget): { proteinG: number; fatG: number; carbsG: number; macrosClamp: MacrosClamp | null } {
  if (t.source === 'auto') return { ...macrosFor(kcal, weightKg, goal), macrosClamp: null };
  const formula = macrosFor(kcal, weightKg, goal);
  const protein = t.proteinG !== null ? round1(t.proteinG) : formula.proteinG;
  if (protein * 4 > kcal) return { proteinG: protein, fatG: 0, carbsG: 0, macrosClamp: 'protein_over_kcal' };
  let fat = (kcal * FAT_SHARE) / 9;
  let macrosClamp: MacrosClamp | null = null;
  if (protein * 4 + fat * 9 > kcal) {
    fat = (kcal - protein * 4) / 9;
    macrosClamp = 'fat_cut';
  }
  const carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4);
  return { proteinG: protein, fatG: round1(Math.max(0, fat)), carbsG: round1(carbs), macrosClamp };
}

export function adaptTargets(input: AdaptInput): AdaptResult {
  const t = input.target;
  if (t === null || t.kcal === null) return { status: 'no_target' };
  const availableFrom = addDays(t.validFrom, WAIT_DAYS);
  if (input.today < availableFrom) return { status: 'too_soon', availableFrom };

  const long = attempt(input, WINDOW_LONG_DAYS, MIN_COUNTED_LONG);
  const short = attempt(input, WINDOW_SHORT_DAYS, MIN_COUNTED_SHORT);
  const chosen = [long, short].find((a) => a.daysOk && a.weightsOk && a.startWeightOk) ?? null;
  const thisYear = Number(input.today.slice(0, 4));
  // the numbers that are reported are those of the 28-day window when it has the days for it, else those of the 14-day window
  const primary = long.daysOk ? long : short;
  const counts = (tdeeEstimate: number | null): AdaptCounts => ({
    windowDays: primary.windowDays, counted28: long.summary.counted, counted14: short.summary.counted,
    weighIns: primary.weights.weighIns, weighSpanDays: primary.weights.spanDays, tdeeEstimate,
  });
  const profileOk = profileUsable(input.profile, thisYear, chosen?.weights.endKg ?? short.weights.endKg ?? 70);

  if (chosen === null) {
    const reasons: InsufficientReason[] = [];
    if (!primary.daysOk) reasons.push('few_days');
    if (!primary.weightsOk) reasons.push('few_weights');
    else if (!primary.startWeightOk) reasons.push('no_start_weight');
    if (!profileOk) reasons.push('no_profile');
    return { status: 'insufficient', reasons, counts: counts(null) };
  }
  if (!profileOk) return { status: 'insufficient', reasons: ['no_profile'], counts: counts(null) };

  const { profile } = input;
  const goal = profile.goal as Goal;
  const ratePct = profile.ratePct ?? 0;
  // the trend values to whole grams (like the records themselves): no floating point fuzz in the rounding of the kcal below
  const toGrams = (kg: number): number => Math.round(kg * 1000) / 1000;
  const weightStartKg = toGrams(chosen.weights.startKg as number);
  const weightEndKg = toGrams(chosen.weights.endKg as number);
  const weightChangeKg = weightEndKg - weightStartKg;
  const avgExact = chosen.summary.avgKcal as number;
  const tdee = Math.round(avgExact - (weightChangeKg * KCAL_PER_KG) / chosen.windowDays);
  const age = ageFromBirthYear(profile.birthYear as number, thisYear);
  const bmr = bmrOf(profile.heightCm as number, weightEndKg, age, profile.sex as Sex);
  if (tdee < bmr || tdee > bmr * TDEE_MAX_FACTOR) return { status: 'insufficient', reasons: ['implausible'], counts: counts(tdee) };

  const change = (ratePct / 100) * weightEndKg * KCAL_PER_KG_PER_DAY;
  const raw = goal === 'lose' ? tdee - change : goal === 'gain' ? tdee + change : tdee;
  // lose: rounded UP, so that rounding can never take the loss over the chosen rate (as A1 does)
  const ideal = goal === 'lose' ? Math.ceil(raw - 1e-9) : Math.round(raw);
  const idealFinal = withFloors(ideal, tdee, weightEndKg, bmr);
  const current = t.kcal;
  const stepped = Math.min(current + MAX_STEP_KCAL, Math.max(current - MAX_STEP_KCAL, idealFinal.kcal));
  const final = withFloors(stepped, tdee, weightEndKg, bmr);
  const stepLimited = final.kcal !== idealFinal.kcal;

  const evidence: Evidence = {
    windowDays: chosen.windowDays, windowStart: chosen.start, windowEnd: chosen.end,
    countedDays: chosen.summary.counted, excluded: chosen.summary.excluded, someUnknownDays: chosen.summary.someUnknown,
    avgKcal: Math.round(avgExact), weightStartKg: round1(weightStartKg), weightEndKg: round1(weightEndKg), weightChangeKg: round1(weightChangeKg),
    tdee, bmr: Math.round(bmr),
  };
  if (Math.abs(final.kcal - current) < MIN_CHANGE_KCAL) return { status: 'ok_no_change', kcal: current, idealKcal: idealFinal.kcal, evidence };

  const macros = macrosForTarget(final.kcal, weightEndKg, goal, t);
  return {
    status: 'suggest',
    kcal: final.kcal, previousKcal: current, idealKcal: idealFinal.kcal,
    proteinG: macros.proteinG, fatG: macros.fatG, carbsG: macros.carbsG, waterMl: t.waterMl,
    stepLimited, clamp: final.clamp ?? (stepLimited ? null : idealFinal.clamp), macrosClamp: macros.macrosClamp,
    effectiveRatePct: Math.round(weeklyLossPct(tdee, final.kcal, weightEndKg) * 100) / 100,
    goal, ratePct, evidence,
  };
}

// ---- what is saved with a confirmed suggestion (targets.inputs; the database allows an object of at most 2 000 characters) ----

export type WeeklyInputsJson = {
  kind: 'weekly';
  window_start: string;
  window_end: string;
  window_days: number;
  counted_days: number;
  excluded_days: number;
  excluded_unknown_kcal: number;
  excluded_not_logged: number;
  excluded_tiny_day: number;
  excluded_no_entries: number;
  some_unknown_days: number;
  avg_kcal: number;
  weight_start_g: number;
  weight_end_g: number;
  tdee: number;
  bmr: number;
  previous_kcal: number;
  ideal_kcal: number;
  goal: Goal;
  rate_pct: number;
  step_limited: boolean;
  clamp: AdaptClamp | null;
};

export function weeklyInputsJson(s: Suggestion): WeeklyInputsJson {
  const e = s.evidence;
  return {
    kind: 'weekly', window_start: e.windowStart, window_end: e.windowEnd, window_days: e.windowDays, counted_days: e.countedDays,
    excluded_days: e.excluded.days, excluded_unknown_kcal: e.excluded.unknownKcal, excluded_not_logged: e.excluded.notLogged, excluded_tiny_day: e.excluded.tinyDay, excluded_no_entries: e.excluded.noEntries,
    some_unknown_days: e.someUnknownDays, avg_kcal: e.avgKcal, weight_start_g: Math.round(e.weightStartKg * 1000), weight_end_g: Math.round(e.weightEndKg * 1000),
    tdee: e.tdee, bmr: e.bmr, previous_kcal: s.previousKcal, ideal_kcal: s.idealKcal, goal: s.goal, rate_pct: s.ratePct, step_limited: s.stepLimited, clamp: s.clamp,
  };
}

// ---- the reason in words (targets.reason). The sentences live in src/i18n/lt.ts; this only picks and fills them. ----

export type AdaptTexts = {
  windowLine: (windowDays: number, counted: number, excluded: number, detail: string) => string;
  excludedUnknown: (n: number) => string;
  excludedNotLogged: (n: number) => string;
  excludedTinyDay: (n: number) => string;
  excludedNoEntries: (n: number) => string;
  someUnknown: (n: number) => string;
  energyLine: (avgKcal: string, weight: string, tdee: string) => string;
  weightDown: (kg: string) => string;
  weightUp: (kg: string) => string;
  weightFlat: string;
  changeLine: (previous: string, next: string) => string;
  stepLimited: (maxStep: string) => string;
  clampBmr: string;
  clampRateCap: string;
};

/** "Per 28 d.: įskaičiuota dienų – 22, neįskaičiuota – 6 (…)": how many days were not counted and why. Said everywhere a result is shown. */
export function renderWindow(e: Evidence, t: AdaptTexts): string {
  const parts: string[] = [];
  if (e.excluded.unknownKcal > 0) parts.push(t.excludedUnknown(e.excluded.unknownKcal));
  if (e.excluded.notLogged > 0) parts.push(t.excludedNotLogged(e.excluded.notLogged));
  if (e.excluded.tinyDay > 0) parts.push(t.excludedTinyDay(e.excluded.tinyDay));
  if (e.excluded.noEntries > 0) parts.push(t.excludedNoEntries(e.excluded.noEntries));
  return t.windowLine(e.windowDays, e.countedDays, e.excluded.days, parts.join(', '));
}

/**
 * The reason that is saved with the target and shown before the person confirms. ALWAYS says how many days were not counted and why.
 * At most 500 characters (the database has no limit; the screen shows it whole).
 */
export function renderReason(s: Suggestion, t: AdaptTexts): string {
  const e = s.evidence;
  const lines: string[] = [renderWindow(e, t)];
  if (e.someUnknownDays > 0) lines.push(t.someUnknown(e.someUnknownDays));
  const kg = formatNumber(Math.abs(e.weightChangeKg), 1);
  const weight = kg === '0' ? t.weightFlat : e.weightChangeKg < 0 ? t.weightDown(kg) : t.weightUp(kg);
  lines.push(t.energyLine(formatNumber(e.avgKcal), weight, formatNumber(e.tdee)));
  lines.push(t.changeLine(formatNumber(s.previousKcal), formatNumber(s.kcal)));
  if (s.stepLimited) lines.push(t.stepLimited(formatNumber(MAX_STEP_KCAL)));
  if (s.clamp === 'bmr') lines.push(t.clampBmr);
  if (s.clamp === 'rate_cap') lines.push(t.clampRateCap);
  return lines.join(' ').slice(0, 500);
}
