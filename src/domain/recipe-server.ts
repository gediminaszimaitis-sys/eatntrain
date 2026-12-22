// A recipe as the server reports it (public.recipes, public.recipe_items and the function recipe_per100).
// The values of a recipe are NEVER calculated in the app: they come from the server (recipe_per100). The only arithmetic here is
// "per serving" = per 100 g x the weight of a serving / 100, and it keeps unknown as null.
// (Plain TypeScript without enums or constructor shortcuts, so the database test can run this file as it is.)
import { scalePer100g, type NutrientKey, type NutrientValues } from './entry-totals.ts';
import type { Confidence } from './diary.ts';

type Num = number | string | null | undefined;
const num = (v: Num): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

export type RecipeRow = {
  id: string;
  name: string;
  servings: Num;
  final_weight_g: Num;
  weighed?: boolean | null;
  note?: string | null;
  deleted_at?: string | null;
};
export const RECIPE_COLUMNS = 'id,name,servings,final_weight_g,weighed,note,deleted_at';

export type Recipe = {
  id: string;
  name: string;
  servings: number;
  /** null = the final weight is not known (the server then uses the sum of the raw ingredients and says so). */
  finalWeightG: number | null;
  weighed: boolean;
  note: string | null;
  deleted: boolean;
};

export function toRecipe(row: RecipeRow): Recipe {
  return {
    id: row.id,
    name: row.name,
    servings: num(row.servings) ?? 1,
    finalWeightG: num(row.final_weight_g),
    weighed: row.weighed === true,
    note: row.note?.trim() ? row.note.trim() : null,
    deleted: row.deleted_at !== null && row.deleted_at !== undefined,
  };
}

/** One row of recipe_per100. */
export type RecipeValuesRow = {
  recipe_id: string;
  name: string;
  servings: Num;
  final_weight_g: Num;
  weighed: boolean;
  items: Num;
  ml_items: Num;
  weight_g: Num;
  weight_is_assumed: boolean;
  portion_g: Num;
  confidence: string;
  values_impossible: boolean;
  kcal_per100: Num;
  protein_g_per100: Num;
  fat_g_per100: Num;
  carbs_g_per100: Num;
  fiber_g_per100: Num;
  sugar_g_per100: Num;
  sat_fat_g_per100: Num;
  salt_g_per100: Num;
};

export type RecipeValues = {
  /** Not deleted ingredients. */
  items: number;
  /** Ingredients whose product is in ml (their values count as unknown). */
  mlItems: number;
  /** The weight the values are per (the final weight, or the sum of the raw ingredients when the final weight is unknown). */
  weightG: number | null;
  weightIsAssumed: boolean;
  /** Weight of one serving (assumed too when the weight is). */
  portionG: number | null;
  confidence: Confidence;
  valuesImpossible: boolean;
  /** Per 100 g of the finished dish. Unknown is null, never 0. */
  per100: NutrientValues;
};

const toConfidence = (v: string): Confidence => (v === 'verified' || v === 'estimated' ? v : 'unclear');

export function toRecipeValues(row: RecipeValuesRow): RecipeValues {
  return {
    items: num(row.items) ?? 0,
    mlItems: num(row.ml_items) ?? 0,
    weightG: num(row.weight_g),
    weightIsAssumed: row.weight_is_assumed === true,
    portionG: num(row.portion_g),
    confidence: toConfidence(row.confidence),
    valuesImpossible: row.values_impossible === true,
    per100: {
      kcal: num(row.kcal_per100),
      protein_g: num(row.protein_g_per100),
      fat_g: num(row.fat_g_per100),
      carbs_g: num(row.carbs_g_per100),
      fiber_g: num(row.fiber_g_per100),
      sugar_g: num(row.sugar_g_per100),
      sat_fat_g: num(row.sat_fat_g_per100),
      salt_g: num(row.salt_g_per100),
    },
  };
}

/** One serving of the dish: per 100 g x the weight of a serving. Unknown stays null. */
export function perServing(values: RecipeValues): NutrientValues {
  const out = {} as NutrientValues;
  for (const key of Object.keys(values.per100) as NutrientKey[]) out[key] = scalePer100g(values.per100[key], values.portionG);
  return out;
}

export type IngredientKind = 'usda' | 'own' | 'off';

/** The ingredient of a recipe as the screen holds it. `itemId` is made by the app (a retry never makes a second ingredient). */
export type Ingredient = {
  itemId: string;
  kind: IngredientKind;
  productId: string;
  name: string;
  grams: number;
};

export type RecipeItemRow = { id: string; food_id: string | null; reference_food_id: string | null; off_food_id: string | null; grams: Num; position?: Num };
export const RECIPE_ITEM_COLUMNS = 'id,food_id,reference_food_id,off_food_id,grams,position';

export type RecipeDetail = {
  recipe: Recipe;
  ingredients: Ingredient[];
  /** null when the server could not give values (a recipe without ingredients). */
  values: RecipeValues | null;
};

export type RecipeInput = {
  id: string;
  name: string;
  servings: number;
  finalWeightG: number | null;
  weighed: boolean;
  note?: string | null;
  items: Ingredient[];
};

/** The p_items of save_recipe: the app's ingredient ids and the product, nothing else. */
export function itemsJson(items: readonly Ingredient[]) {
  return items.map((i) => ({
    item_id: i.itemId,
    ...(i.kind === 'own' ? { food_id: i.productId } : i.kind === 'off' ? { off_food_id: i.productId } : { reference_food_id: i.productId }),
    grams: i.grams,
  }));
}

export const RECIPE_SERVINGS_MAX = 1000;
export const RECIPE_WEIGHT_MAX = 100000;
export const RECIPE_ITEMS_MAX = 60;
