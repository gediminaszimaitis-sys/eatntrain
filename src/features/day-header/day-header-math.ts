// The numbers behind the compact Day header (UI.2): how far each of kcal / B / R / A is, over or under the goal, and how much of the day is known.
// Pure code (no React), unit-tested. It reuses ringModel (the same over / "+12 %" rules as the big ring); it invents no new calculation.
import { ringModel } from '@/components/ui/ring-math';

export type MetricKey = 'kcal' | 'protein' | 'fat' | 'carbs';
/** The shown order: kcal, then B (Baltymai), R (Riebalai), A (Angliavandeniai), as the current Day writes them. */
export const METRIC_ORDER: readonly MetricKey[] = ['kcal', 'protein', 'fat', 'carbs'];

/** `eaten` null = unknown (never 0); `target` null = no goal set. */
export type MetricInput = { eaten: number | null; target: number | null };

export type DayHeaderData = {
  kcal: MetricInput;
  protein: MetricInput;
  fat: MetricInput;
  carbs: MetricInput;
  /** Share (0-100) of the day's entries whose values are known; null or 100 = nothing to say. */
  knownPercent: number | null;
};

export type MetricState = 'unknown' | 'noGoal' | 'under' | 'met' | 'over';

export type MetricView = {
  state: MetricState;
  /** eaten / target in whole percent (can be above 100); null when unknown or no goal. */
  percent: number | null;
  /** 0..1, the filled share of a bar or ring (more than the goal fills it). */
  fraction: number;
  /** The exceeded share in whole percent (state "over" only); null when under 1 % (then `overUnderOne` is true). */
  overPercent: number | null;
  overUnderOne: boolean;
};

export function metricView({ eaten, target }: MetricInput): MetricView {
  if (eaten === null) return { state: 'unknown', percent: null, fraction: 0, overPercent: null, overUnderOne: false };
  const m = ringModel(eaten, target);
  if (!m.hasGoal) return { state: 'noGoal', percent: null, fraction: 0, overPercent: null, overUnderOne: false };
  const percent = Math.round((eaten * 100) / (target as number));
  if (m.isOver) return { state: 'over', percent, fraction: 1, overPercent: m.overPercent, overUnderOne: m.overUnderOnePercent };
  return { state: eaten === target ? 'met' : 'under', percent, fraction: m.fraction, overPercent: null, overUnderOne: false };
}

/** "Žinoma N %": the share of entries with known values as a whole percent; null when there are no entries. */
export function knownPercent(known: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((known * 100) / total)));
}

/** Only an incomplete day says "žinoma N %" (a complete one has nothing to confess). */
export const showKnown = (p: number | null): p is number => p !== null && p < 100;
