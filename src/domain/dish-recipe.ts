// R2 2d-2: "Išsaugoti kaip receptą" from a prepared dish. A recipe is made of products that are in the database (USDA, own or Open Food
// Facts) and amounts in GRAMS; the server (save_recipe / recipe_per100) calculates every value. A part that has only the AI's
// estimate, is a drink (ml) or has no amount cannot be an ingredient: the person fixes it or leaves it out ("Be šių eilučių"), never silently.
// No React and no Supabase here.
import type { DiaryEntry } from './diary';
import { lineGrams, type Line } from './photo';
import { RECIPE_ITEMS_MAX, RECIPE_WEIGHT_MAX, type Ingredient, type IngredientKind } from './recipe-server';

export type RecipePart = {
  /** Stable key of the part (a line's key or an entry's id). */
  key: string;
  name: string;
  /** The amount in grams as it is now; null = not known. For a drink this is null. */
  grams: number | null;
  unit: 'g' | 'ml';
  /** The product of the part, or null when it only has the AI's estimate. */
  product: { kind: IngredientKind; productId: string } | null;
};

/** Why a part cannot be an ingredient yet; 'ok' = it can. */
export type PartProblem = 'ok' | 'no_product' | 'drink' | 'no_grams';
export function partProblem(p: RecipePart): PartProblem {
  if (p.unit === 'ml') return 'drink';
  if (p.product === null) return 'no_product';
  if (p.grams === null || !(p.grams > 0)) return 'no_grams';
  return 'ok';
}

/** The parts of a dish on the review screen (the lines that are logged). A product is only "chosen" when the person chose it (a suggestion is not). */
export function partsFromLines(lines: Line[]): RecipePart[] {
  return lines.map((l) => ({
    key: l.key,
    name: l.foodName ?? l.name,
    grams: lineGrams(l),
    unit: l.foodUnit === 'ml' ? 'ml' : 'g',
    product: l.foodId ? { kind: l.foodSource === 'own' ? 'own' : 'usda', productId: l.foodId } : null,
  }));
}

/** The parts of a dish in Diena (its entries). */
export function partsFromEntries(entries: DiaryEntry[]): RecipePart[] {
  return entries.map((e) => ({
    key: e.id,
    name: e.name,
    grams: e.basis === 'ml' ? null : e.grams,
    unit: e.basis === 'ml' ? 'ml' : 'g',
    product: e.foodId ? { kind: 'own', productId: e.foodId } : e.referenceFoodId ? { kind: 'usda', productId: e.referenceFoodId } : e.offFoodId ? { kind: 'off', productId: e.offFoodId } : null,
  }));
}

export type RecipePlan = {
  /** The parts that go into the recipe (all fine). */
  ingredients: RecipePart[];
  /** The parts that were left out on purpose. */
  leftOut: RecipePart[];
  /** Parts that still stop the saving: neither fixed nor left out. */
  stuck: { part: RecipePart; problem: Exclude<PartProblem, 'ok'> }[];
  /** The weight of the finished dish when nothing else is typed: the grams of the ingredients. */
  weightG: number | null;
  tooMany: boolean;
  canSave: boolean;
};

export function planRecipe(parts: RecipePart[], leftOut: ReadonlySet<string>): RecipePlan {
  const stuck: RecipePlan['stuck'] = [];
  const ingredients: RecipePart[] = [];
  const out: RecipePart[] = [];
  for (const part of parts) {
    if (leftOut.has(part.key)) {
      out.push(part);
      continue;
    }
    const problem = partProblem(part);
    if (problem === 'ok') ingredients.push(part);
    else stuck.push({ part, problem });
  }
  const total = ingredients.reduce((a, p) => a + (p.grams ?? 0), 0);
  const weightG = ingredients.length === 0 ? null : Math.round(total * 10) / 10;
  const tooMany = ingredients.length > RECIPE_ITEMS_MAX;
  return { ingredients, leftOut: out, stuck, weightG: weightG !== null && weightG <= RECIPE_WEIGHT_MAX ? weightG : null, tooMany, canSave: stuck.length === 0 && ingredients.length >= 1 && !tooMany };
}

/** The ingredients as save_recipe takes them: one item id per part, made once by the screen (a retry never makes a second ingredient). */
export function toIngredients(plan: RecipePlan, itemId: (key: string) => string): Ingredient[] {
  return plan.ingredients.map((p) => ({ itemId: itemId(p.key), kind: (p.product as NonNullable<RecipePart['product']>).kind, productId: (p.product as NonNullable<RecipePart['product']>).productId, name: p.name, grams: p.grams as number }));
}
