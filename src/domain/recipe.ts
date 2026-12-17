// What a recipe contains. A value of the recipe is known only when EVERY ingredient knows it
// (one unknown ingredient makes the total unknown, never a smaller number that looks complete);
// `known` / `of` say how many ingredients knew it.
import { NUTRIENT_KEYS, scalePer100g, type NutrientKey, type NutrientValues } from './entry-totals';

export type RecipeItem = { grams: number; per100: NutrientValues; deleted?: boolean };

export type RecipeNutrition = {
  /** Values of the whole recipe. */
  total: NutrientValues;
  /** How many ingredients know each value, out of how many there are. */
  coverage: Record<NutrientKey, { known: number; of: number }>;
  /** Per 100 g of the finished dish; null when the final weight is unknown. */
  per100: NutrientValues | null;
  /** Per serving. */
  perServing: NutrientValues;
};

const nulls = (): NutrientValues =>
  ({ kcal: null, protein_g: null, fat_g: null, carbs_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null });

const round1 = (n: number) => Math.round(n * 10) / 10; // values per 100 g have one decimal, like in the database
const round2 = (n: number) => Math.round(n * 100) / 100;

export function recipeNutrition(items: readonly RecipeItem[], servings: number, finalWeightG: number | null): RecipeNutrition {
  const live = items.filter((i) => !i.deleted);
  const total = nulls();
  const coverage = {} as RecipeNutrition['coverage'];
  for (const key of NUTRIENT_KEYS) {
    let hundredths = 0;
    let known = 0;
    for (const item of live) {
      const v = scalePer100g(item.per100[key], item.grams);
      if (v !== null) {
        hundredths += Math.round(v * 100);
        known += 1;
      }
    }
    coverage[key] = { known, of: live.length };
    total[key] = live.length > 0 && known === live.length ? hundredths / 100 : null;
  }
  const per100 = finalWeightG === null || finalWeightG <= 0 ? null : nulls();
  const perServing = nulls();
  for (const key of NUTRIENT_KEYS) {
    const t = total[key];
    if (per100 && t !== null && finalWeightG !== null) per100[key] = round1((t * 100) / finalWeightG);
    if (t !== null && servings > 0) perServing[key] = round2(t / servings);
  }
  return { total, coverage, per100, perServing };
}
