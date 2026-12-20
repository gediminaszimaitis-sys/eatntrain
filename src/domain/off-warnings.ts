// The softer checks of Open Food Facts numbers (kcal against protein, fat and carbohydrate): the person is told, the row is still kept.
// The same rule as for an own product (own-food.ts), so a label and OFF are judged alike.
import type { OffPer100 } from './off-values.ts';
import { warnings, type Warning } from './own-food.ts';

export function offWarnings(values: OffPer100): Warning[] {
  return warnings({ ...values, alcohol: null });
}
