// What a recipe contains. A value of the recipe is known only when EVERY ingredient knows it
// (one unknown ingredient makes the total unknown, never a smaller number that looks complete);
// `known` / `of` say how many ingredients knew it.
import { NUTRIENT_KEYS, scalePer100g, type NutrientKey, type NutrientValues } from './entry-totals.ts';

export type RecipeItem = { grams: number; per100: NutrientValues; deleted?: boolean };

export type RecipeNutrition = {
  /** Values of the whole recipe. */
  total: NutrientValues;
  /** How many ingredients know each value, out of how many there are. */
  coverage: Record<NutrientKey, { known: number; of: number }>;
  /** Per 100 g of the finished dish; null when the final weight is unknown. */
  per100: NutrientValues | null;
  /** Per serving (not rounded: round only for display). */
  perServing: NutrientValues;
};

const nulls = (): NutrientValues =>
  ({ kcal: null, protein_g: null, fat_g: null, carbs_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null });

// values per 100 g keep what the database keeps: 3 decimals, kcal 1 (these are stored as the copy in a diary entry)
const per100Decimals = (key: NutrientKey) => (key === 'kcal' ? 1 : 3);
const roundTo = (n: number, decimals: number) => Number(`${Math.round(Number(`${n}e${decimals}`))}e-${decimals}`);

export function recipeNutrition(items: readonly RecipeItem[], servings: number, finalWeightG: number | null): RecipeNutrition {
  const live = items.filter((i) => !i.deleted);
  const total = nulls();
  const coverage = {} as RecipeNutrition['coverage'];
  for (const key of NUTRIENT_KEYS) {
    let micros = 0;
    let known = 0;
    for (const item of live) {
      const v = scalePer100g(item.per100[key], item.grams);
      if (v !== null) {
        micros += Math.round(v * 1_000_000);
        known += 1;
      }
    }
    coverage[key] = { known, of: live.length };
    total[key] = live.length > 0 && known === live.length ? micros / 1_000_000 : null;
  }
  const per100 = finalWeightG === null || finalWeightG <= 0 ? null : nulls();
  const perServing = nulls();
  for (const key of NUTRIENT_KEYS) {
    const t = total[key];
    if (per100 && t !== null && finalWeightG !== null) per100[key] = roundTo((t * 100) / finalWeightG, per100Decimals(key));
    if (t !== null && servings > 0) perServing[key] = t / servings;
  }
  return { total, coverage, per100, perServing };
}
