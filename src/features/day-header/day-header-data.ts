// The real Day's numbers for the compact header: the day's totals and the day's target, as the Day already has them. No new
// calculation: eaten = the known sum (null when nothing is known, never 0), target = the active goal (null = none).
import type { DayTotals } from '@/domain/diary';
import type { Target } from '@/domain/targets';
import { knownPercent, type DayHeaderData, type MetricInput } from './day-header-math';

/** An empty day really is 0; a day with entries but none known stays unknown (null). */
const eaten = (s: DayTotals['kcal'], entries: number): number | null => (entries === 0 ? 0 : s.sum);

export function dayHeaderData(totals: DayTotals, target: Target | null): DayHeaderData {
  const n = totals.entries;
  const of = (s: DayTotals['kcal'], goal: number | null | undefined): MetricInput => ({ eaten: eaten(s, n), target: goal ?? null });
  return {
    kcal: of(totals.kcal, target?.kcal),
    protein: of(totals.protein, target?.proteinG),
    fat: of(totals.fat, target?.fatG),
    carbs: of(totals.carbs, target?.carbsG),
    knownPercent: knownPercent(totals.kcal.known, n),
  };
}
