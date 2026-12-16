import type { GoalStatus } from '@/domain/nutrition';
import { formatGrams, formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';

/** "Liko 1 006 kcal", "Viršyta 120 kcal" (never a negative number). */
export function kcalStatement(s: GoalStatus): string {
  if (s.status === 'left') return `${lt.day.left} ${formatKcal(s.amount)}`;
  if (s.status === 'over') return `${lt.day.over} ${formatKcal(s.amount)}`;
  return `${lt.day.left} ${formatKcal(0)}`;
}

/** Protein: reaching or passing the target is good news, not a warning. */
export function proteinStatement(s: GoalStatus): string {
  return s.status === 'left' ? `${lt.day.left} ${formatGrams(s.amount)}` : lt.day.goalReached;
}
