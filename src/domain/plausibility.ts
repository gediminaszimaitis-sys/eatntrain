// One check of "can these numbers be true?" for a product from ANY source (USDA, the person's own, Open Food Facts).
// It only informs: nothing here changes a value or blocks logging. Unknown (null) never warns and never counts as 0.
// Rules are the ones of a label check (label-check.ts): the same slack for rounding, so a label and a shared product are judged alike.
//   kcal-mismatch      kcal against protein, fat, carbohydrate (4 / 9 / 4, fibre 2), same rule as an own product (own-food.ts)
//   sugar-over-carbs   sugars more than carbohydrate (0,5 g slack: USDA carbohydrate is worked out by difference and fibre is taken off,
//                      so a few real rows have sugars 0,4 g above it; a label check keeps 0,1 g)
//   sat-over-fat       saturates more than fat (0,1 g slack)
//   macros-over-100    protein + fat + carbohydrate (+ fibre when known) more than 100 g (0,5 g slack) or 100 ml (5 % slack)
import { checkNumbers } from './label-check.ts';
import { warnings, type Warning } from './own-food.ts';
import type { OffPer100 } from './off-values.ts';

/** Sugars above carbohydrate by no more than this are rounding of the source, not a mistake. */
export const SUGAR_SLACK_G = 0.5;

export type PlausibilityWarning = Warning | { kind: 'macros-over-100'; sum: number; unit: 'g' | 'ml' };

/** `alcoholG` = grams of alcohol per 100 ml of a drink (7 kcal per g count toward the expected kcal). */
export function plausibilityWarnings(values: OffPer100, opts: { basis?: 'g' | 'ml'; alcoholG?: number | null } = {}): PlausibilityWarning[] {
  const unit = opts.basis === 'ml' ? 'ml' : 'g';
  const alcohol = opts.alcoholG ?? null;
  const out: PlausibilityWarning[] = [];
  const kcal = warnings({ ...values, alcohol }).find((w) => w.kind === 'kcal-mismatch');
  if (kcal) out.push(kcal);
  const issues = checkNumbers({ ...values, alcohol }, { amount: 100, unit });
  if (values.sugar !== null && values.carbs !== null && values.sugar > values.carbs + SUGAR_SLACK_G) out.push({ kind: 'sugar-over-carbs' });
  if (issues.some((i) => i.kind === 'sat-over-fat')) out.push({ kind: 'sat-over-fat' });
  const macros = issues.find((i) => i.kind === 'macros-over-limit');
  if (macros && macros.sum !== undefined) out.push({ kind: 'macros-over-100', sum: macros.sum, unit });
  return out;
}
