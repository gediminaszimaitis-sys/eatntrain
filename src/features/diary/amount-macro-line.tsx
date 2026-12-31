import { MacroLine } from '@/components/macro-line';
import { amountGrams, type Amount } from '@/domain/diary';
import { scalePer100g } from '@/domain/entry-totals';
import { foodBasis, type ReferenceFood } from '@/domain/reference-food';
import { formatGrams } from '@/i18n/format';
import { FoodMacroLine, foodMarks } from '@/features/foods/food-macro-line';

import { formatMl1 } from './describe';

/** The amount in the product's own unit (grams for a food, ml for a drink); null when there is no valid amount yet. */
export const amountValue = (a: Amount | null): number | null => {
  if (!a) return null;
  const v = a.kind === 'ml' ? a.ml : amountGrams(a);
  return Number.isFinite(v) && v > 0 ? v : null;
};

/**
 * Under the amount field: kcal + B / R / A for the CHOSEN amount (what will be saved), by the same exact function
 * that gives the values of a diary entry (scalePer100g, mirrored by the database). Until there is a valid amount
 * the 100 g / 100 ml line of the product is shown. Unknown stays unknown ("–"), never 0.
 */
export function AmountMacroLine({ food, amount }: { food: ReferenceFood; amount: Amount | null }) {
  const value = amountValue(amount);
  if (value === null) return <FoodMacroLine food={food} testID="amount-macro-line" />;
  const v = food.per100;
  const isMl = foodBasis(food) === 'ml';
  return (
    <MacroLine
      kcal={scalePer100g(v.kcal, value)}
      protein={scalePer100g(v.protein, value)}
      fat={scalePer100g(v.fat, value)}
      carbs={scalePer100g(v.carbs, value)}
      prefix={isMl ? formatMl1(value) : formatGrams(value, 1)}
      marks={foodMarks(food)}
      testID="amount-macro-line"
    />
  );
}
