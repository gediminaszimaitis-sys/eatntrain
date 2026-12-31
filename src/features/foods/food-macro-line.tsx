import { MacroLine, type MacroLineMarks } from '@/components/macro-line';
import { markOf } from '@/domain/off-food';
import { foodBasis, type ReferenceFood } from '@/domain/reference-food';
import { lt } from '@/i18n/lt';

/** Open Food Facts marks ("<", "~") of a product, the same ones the table shows; none for other products. */
export function foodMarks(food: ReferenceFood): MacroLineMarks {
  if (!food.off) return {};
  const m = (f: 'kcal' | 'protein' | 'fat' | 'carbs') => markOf(food.off!, f).prefix;
  return { kcal: m('kcal'), protein: m('protein'), fat: m('fat'), carbs: m('carbs') };
}

/** The line under a product name: kcal + B / R / A per 100 g (per 100 ml for a drink). Unknown is "–", never 0. */
export function FoodMacroLine({ food, testID }: { food: ReferenceFood; testID?: string }) {
  const v = food.per100;
  return <MacroLine kcal={v.kcal} protein={v.protein} fat={v.fat} carbs={v.carbs} prefix={foodBasis(food) === 'ml' ? lt.macroLine.per100ml : lt.macroLine.per100g} marks={foodMarks(food)} testID={testID} />;
}
