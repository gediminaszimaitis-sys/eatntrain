import type { Request, Route } from '@playwright/test';

import { FAKE_FOODS } from './fake-foods';

/**
 * Made-up recipes behind the made-up Supabase address (R6 B2): save_recipe (whole list at once), recipe_per100 (the values are counted
 * HERE, like the server does, never by the app), the recipes / recipe_items tables, and the recipe branch of log_meal.
 * The state lives in `DiaryBehaviour.recipes`, so one object shows "what is in the database".
 */
export type FakeRecipe = { id: string; name: string; servings: number; final_weight_g: number | null; weighed: boolean; note: string | null; deleted_at: string | null };
export type FakeRecipeItem = { id: string; recipe_id: string; food_id: string | null; reference_food_id: string | null; off_food_id: string | null; grams: number; position: number; deleted_at: string | null };
export type RecipesState = {
  recipes: FakeRecipe[];
  recipeItems: FakeRecipeItem[];
  /** Every save_recipe body, for the tests. */
  saveBodies: Record<string, unknown>[];
  /** The next save_recipe is refused with this message (once). */
  refuseNextSave: string | null;
};
export const recipesState = (): RecipesState => ({ recipes: [], recipeItems: [], saveBodies: [], refuseNextSave: null });

type Json = (r: Route, s: number, b: unknown) => Promise<void>;
type Host = { rows: Record<string, unknown>[]; foods: Record<string, unknown>[]; offFoods: Record<string, unknown>[]; logBodies: Record<string, unknown>[]; logCalls: number } & RecipesState;
const NUTRIENTS = ['kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'salt_g'] as const;
const fail = (route: Route, json: Json, status: number, message: string) => json(route, status, { code: `PT${status}`, message, details: null, hint: null }).then(() => true);

function product(state: Host, it: FakeRecipeItem): Record<string, unknown> | undefined {
  if (it.reference_food_id) return FAKE_FOODS.find((f) => f.id === it.reference_food_id);
  if (it.food_id) return state.foods.find((f) => f.id === it.food_id);
  return state.offFoods.find((f) => f.id === it.off_food_id);
}

/** What recipe_per100 answers: per 100 g of the cooked dish; a value unknown in any ingredient stays unknown (null). */
function values(state: Host, r: FakeRecipe) {
  const items = state.recipeItems.filter((i) => i.recipe_id === r.id && i.deleted_at === null);
  const raw = items.reduce((s, i) => s + i.grams, 0);
  const weight = r.final_weight_g ?? raw;
  const per100: Record<string, string | null> = {};
  for (const n of NUTRIENTS) {
    const parts = items.map((i) => product(state, i)?.[`${n}_per100`]);
    per100[`${n}_per100`] = items.length === 0 || parts.some((p) => p === null || p === undefined) || weight <= 0 ? null : String(Math.round(((items.reduce((s, i, k) => s + (Number(parts[k]) * i.grams) / 100, 0) / weight) * 100) * 1000) / 1000);
  }
  return {
    recipe_id: r.id, name: r.name, servings: String(r.servings), final_weight_g: r.final_weight_g === null ? null : String(r.final_weight_g), weighed: r.weighed, items: items.length, ml_items: 0,
    weight_g: String(weight), weight_is_assumed: r.final_weight_g === null, portion_g: String(Math.round((weight / r.servings) * 10) / 10),
    confidence: r.weighed && r.final_weight_g !== null ? 'verified' : 'estimated', values_impossible: r.final_weight_g !== null && r.final_weight_g < raw * 0.05, ...per100,
  };
}

export async function handleRecipes(route: Route, req: Request, url: URL, state: Host, json: Json): Promise<boolean> {
  const path = url.pathname;
  const body = () => (req.postDataJSON() ?? {}) as Record<string, unknown>;

  if (path === '/rest/v1/rpc/save_recipe' && req.method() === 'POST') {
    const b = body() as { p_recipe_id: string; p_name: string; p_servings: number; p_final_weight_g: number | null; p_weighed: boolean; p_note: string | null; p_items: { item_id: string; food_id?: string; reference_food_id?: string; off_food_id?: string; grams: number }[] };
    state.saveBodies.push(b);
    if (state.refuseNextSave) {
      const m = state.refuseNextSave;
      state.refuseNextSave = null;
      return fail(route, json, 400, m);
    }
    if (b.p_weighed && b.p_final_weight_g === null) return fail(route, json, 400, 'weighed_needs_final_weight');
    let r = state.recipes.find((x) => x.id === b.p_recipe_id);
    if (r) Object.assign(r, { name: b.p_name, servings: b.p_servings, final_weight_g: b.p_final_weight_g, weighed: b.p_weighed, note: b.p_note });
    else {
      r = { id: b.p_recipe_id, name: b.p_name, servings: b.p_servings, final_weight_g: b.p_final_weight_g, weighed: b.p_weighed, note: b.p_note, deleted_at: null };
      state.recipes.push(r);
    }
    // the whole list at once: what is not in the list is removed (soft), what is in it is kept or added
    const keep = new Set(b.p_items.map((i) => i.item_id));
    for (const old of state.recipeItems) if (old.recipe_id === r.id && !keep.has(old.id)) old.deleted_at = new Date().toISOString();
    b.p_items.forEach((i, position) => {
      const have = state.recipeItems.find((x) => x.id === i.item_id);
      if (have) Object.assign(have, { grams: i.grams, position });
      else state.recipeItems.push({ id: i.item_id, recipe_id: r!.id, food_id: i.food_id ?? null, reference_food_id: i.reference_food_id ?? null, off_food_id: i.off_food_id ?? null, grams: i.grams, position, deleted_at: null });
    });
    await json(route, 200, { id: r.id });
    return true;
  }

  if (path === '/rest/v1/rpc/recipe_per100') {
    const r = state.recipes.find((x) => x.id === (body() as { p_recipe_id: string }).p_recipe_id && x.deleted_at === null);
    if (!r) return fail(route, json, 404, 'recipe_not_found');
    await json(route, 200, [values(state, r)]);
    return true;
  }

  if (path === '/rest/v1/recipes') {
    const id = (url.searchParams.get('id') ?? '').replace('eq.', '');
    if (req.method() === 'PATCH') {
      const r = state.recipes.find((x) => x.id === id);
      if (r) Object.assign(r, body());
      await json(route, 200, r ? [{ id }] : []);
      return true;
    }
    const live = state.recipes.filter((x) => x.deleted_at === null && (!id || x.id === id));
    await json(route, 200, id ? live : [...live].sort((a, b) => a.name.localeCompare(b.name, 'lt')));
    return true;
  }
  if (path === '/rest/v1/recipe_items') {
    const rid = (url.searchParams.get('recipe_id') ?? '').replace('eq.', '');
    await json(route, 200, state.recipeItems.filter((x) => x.recipe_id === rid && x.deleted_at === null).sort((a, b) => a.position - b.position).map((x) => ({ ...x, grams: String(x.grams) })));
    return true;
  }
  // "id=in.(a,b)": the names of the ingredients, per table
  const inList = (url.searchParams.get('id') ?? '').match(/^in\.\((.*)\)$/);
  if (inList && req.method() === 'GET' && ['/rest/v1/foods', '/rest/v1/reference_foods', '/rest/v1/off_foods'].includes(path)) {
    const ids = inList[1].split(',').map((s) => s.replace(/"/g, ''));
    const table = path === '/rest/v1/foods' ? state.foods : path === '/rest/v1/off_foods' ? state.offFoods : (FAKE_FOODS as Record<string, unknown>[]);
    await json(route, 200, table.filter((f) => ids.includes(f.id as string)).map((f) => ({ id: f.id, name: f.name })));
    return true;
  }

  // log_meal, recipe branch: servings OR grams of the recipe; the values are the server's (per 100 g of the dish)
  if (path === '/rest/v1/rpc/log_meal' && req.method() === 'POST') {
    const b = body() as { p_batch_id: string; p_local_date: string; p_meal: string; p_items: { client_id: string; recipe_id?: string; grams?: number; portion_count?: number }[] };
    const item = b.p_items[0];
    if (!item?.recipe_id) return false;
    state.logCalls += 1;
    state.logBodies.push(body());
    const r = state.recipes.find((x) => x.id === item.recipe_id && x.deleted_at === null);
    if (!r) return fail(route, json, 404, 'recipe_not_found');
    const v = values(state, r);
    const grams = item.portion_count !== undefined ? Math.round(Number(v.portion_g) * item.portion_count * 10) / 10 : (item.grams as number);
    if (grams > 20000) return fail(route, json, 400, 'amount_too_large');
    const old = state.rows.find((x) => x.client_id === item.client_id);
    if (old) {
      await json(route, 200, [old]);
      return true;
    }
    const val = (n: string) => (v[`${n}_per100` as keyof typeof v] === null ? null : String((Number(v[`${n}_per100` as keyof typeof v]) * grams) / 100));
    const row = {
      id: `bbbbbbbb-0000-4000-8000-${String(state.rows.length + 1).padStart(12, '0')}`, client_id: item.client_id, batch_id: b.p_batch_id, local_date: b.p_local_date, meal: b.p_meal,
      name: r.name, recipe_id: r.id, reference_food_id: null, food_id: null, off_food_id: null, confidence: v.confidence, method: 'manual', ai_model: null, ai_grams_estimate: null, ai_eaten_fraction: null,
      portion_label: item.portion_count !== undefined ? 'porcija' : null, portion_count: item.portion_count ?? null, grams, ml: null, basis: 'g', note: null, deleted_at: null,
      kcal: val('kcal'), protein_g: val('protein_g'), fat_g: val('fat_g'), carbs_g: val('carbs_g'), fiber_g: val('fiber_g'), sugar_g: val('sugar_g'), sat_fat_g: val('sat_fat_g'), salt_g: val('salt_g'),
    };
    state.rows.push(row);
    await json(route, 200, [row]);
    return true;
  }
  return false;
}
