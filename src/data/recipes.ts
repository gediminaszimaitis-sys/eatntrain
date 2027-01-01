// The person's recipes through Supabase with the person's own sign-in (row level security shows only their rows).
// The values of a recipe come from the database function recipe_per100, never from the app. A recipe is saved with ONE call
// (save_recipe); the app makes the recipe id and the ingredient ids, so repeating the call changes nothing more.
// Nothing is removed for good: "delete" sets deleted_at.
// (Plain TypeScript without enums or constructor shortcuts, so the database test can run this file as it is.)
import { classifyFailure } from './diary.ts';
import { displayName } from '../domain/translated-name.ts';
import {
  itemsJson,
  RECIPE_COLUMNS,
  RECIPE_ITEM_COLUMNS,
  toRecipe,
  toRecipeValues,
  type Ingredient,
  type Recipe,
  type RecipeDetail,
  type RecipeInput,
  type RecipeItemRow,
  type RecipeRow,
  type RecipeValues,
  type RecipeValuesRow,
} from '../domain/recipe-server.ts';

export type RecipesErrorKind = 'offline' | 'auth' | 'failed' | 'conflict';
/** What the database said when it refused (own words on the screen). */
export type RecipesErrorReason =
  | 'unit_mismatch'
  | 'product_not_found'
  | 'recipe_not_found'
  | 'weighed_needs_final_weight'
  | 'servings_out_of_range'
  | 'final_weight_out_of_range'
  | 'grams_out_of_range'
  | 'items_count_out_of_range'
  | 'name_required'
  | 'id_taken';

export class RecipesError extends Error {
  kind: RecipesErrorKind;
  reason: RecipesErrorReason | null;
  constructor(kind: RecipesErrorKind, reason: RecipesErrorReason | null = null) {
    super(kind);
    this.name = 'RecipesError';
    this.kind = kind;
    this.reason = reason;
  }
}

/** A recipe in the list: with the values the server gives (null when it cannot, e.g. no ingredients). */
export type RecipeListItem = { recipe: Recipe; values: RecipeValues | null };

export type RecipeName = { id: string; name: string };

export type RecipesApi = {
  /** All not deleted recipes by name, each with its values from the server. */
  list(): Promise<RecipeListItem[]>;
  /** The names (and ids) of all not deleted recipes, without the values: cheap, for search and for filtering the recent / frequent lists. */
  names(): Promise<RecipeName[]>;
  /** One recipe with its ingredients (names read from the products) and the values from the server; null when it does not exist or is deleted. */
  get(id: string): Promise<RecipeDetail | null>;
  /** Creates or changes a recipe in one call and gives it back as the server now has it. The same call again changes nothing more. */
  save(input: RecipeInput): Promise<RecipeDetail>;
  /** Deletes (true) or brings back (false). Old diary entries keep their copy of the values. */
  setDeleted(id: string, deleted: boolean): Promise<void>;
};

type Reply<T> = { data: T | null; error: { message?: string; code?: string; details?: string } | null; status?: number };
type Query = PromiseLike<Reply<unknown>> & {
  eq(column: string, value: string): Query;
  in(column: string, values: string[]): Query;
  is(column: string, value: null): Query;
  order(column: string, options?: { ascending: boolean }): Query;
  limit(count: number): Query;
  retry(enabled: boolean): Query;
  select(columns?: string): Query;
  maybeSingle(): PromiseLike<Reply<unknown>>;
};
export type RecipesClient = {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<Reply<unknown>>;
  from(table: string): {
    select(columns: string): Query;
    update(values: Record<string, unknown>): Query;
  };
};

export const RECIPES_LIMIT = 100;

const REASONS: [RegExp, RecipesErrorReason][] = [
  [/unit_mismatch/, 'unit_mismatch'],
  [/product_not_found/, 'product_not_found'],
  [/recipe_not_found/, 'recipe_not_found'],
  [/weighed_needs_final_weight/, 'weighed_needs_final_weight'],
  [/servings_out_of_range/, 'servings_out_of_range'],
  [/final_weight_out_of_range/, 'final_weight_out_of_range'],
  [/grams_out_of_range/, 'grams_out_of_range'],
  [/items_count_out_of_range/, 'items_count_out_of_range'],
  [/name_required/, 'name_required'],
  [/recipe_id_taken|item_id_taken/, 'id_taken'],
];

export function createRecipesApi(client: RecipesClient): RecipesApi {
  async function run(q: () => PromiseLike<Reply<unknown>>): Promise<Reply<unknown>> {
    try {
      return await q();
    } catch (e) {
      throw new RecipesError((typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError ? 'offline' : 'failed');
    }
  }
  const fail = (r: Reply<unknown>): never => {
    const message = r.error?.message ?? '';
    const reason = REASONS.find(([re]) => re.test(message))?.[1] ?? null;
    if (r.error?.code === 'PT409' || reason === 'id_taken') throw new RecipesError('conflict', reason);
    throw new RecipesError(classifyFailure(r.error ?? {}, r.status) === 'conflict' ? 'failed' : classifyFailure(r.error ?? {}, r.status), reason);
  };
  const rows = <T>(r: Reply<unknown>) => (Array.isArray(r.data) ? (r.data as T[]) : []);

  /** The values of one recipe; null when the server says there is no such (not deleted) recipe. */
  async function valuesOf(id: string): Promise<RecipeValues | null> {
    const r = await run(() => client.rpc('recipe_per100', { p_recipe_id: id }));
    if (r.error) {
      if (/recipe_not_found/.test(r.error.message ?? '') || r.error.code === 'PT404') return null;
      return fail(r);
    }
    const row = rows<RecipeValuesRow>(r)[0];
    return row ? toRecipeValues(row) : null;
  }

  /** Names of the products of a list of ingredient rows. A product that cannot be read keeps an empty name (the screen says so). */
  async function ingredientsOf(items: RecipeItemRow[]): Promise<Ingredient[]> {
    const ids = (pick: (i: RecipeItemRow) => string | null) => items.map(pick).filter((x): x is string => x !== null);
    // Open Food Facts products may have an automatic Lithuanian name (shown as the name; a missing column or value = the name as it is)
    const names = async (table: string, list: string[]) => {
      if (list.length === 0) return new Map<string, string>();
      const r = await run(() => client.from(table).select(table === 'off_foods' ? 'id,name,name_lt_auto' : 'id,name').in('id', list).retry(false));
      if (r.error) return fail(r);
      return new Map(rows<{ id: string; name: string; name_lt_auto?: unknown }>(r).map((p) => [p.id, table === 'off_foods' ? displayName(p.name, p.name_lt_auto).title : p.name]));
    };
    const [own, usda, off] = await Promise.all([
      names('foods', ids((i) => i.food_id)),
      names('reference_foods', ids((i) => i.reference_food_id)),
      names('off_foods', ids((i) => i.off_food_id)),
    ]);
    return items.map((i) => {
      const kind = i.food_id ? 'own' : i.off_food_id ? 'off' : 'usda';
      const productId = (i.food_id ?? i.off_food_id ?? i.reference_food_id) as string;
      const map = kind === 'own' ? own : kind === 'off' ? off : usda;
      return { itemId: i.id, kind, productId, name: map.get(productId) ?? '', grams: Number(i.grams) };
    });
  }

  async function get(id: string): Promise<RecipeDetail | null> {
    const r = await run(() => client.from('recipes').select(RECIPE_COLUMNS).eq('id', id).is('deleted_at', null).retry(false).maybeSingle());
    if (r.error) {
      if (r.error.code === '22P02') return null; // not a uuid: no such recipe
      return fail(r);
    }
    if (!r.data) return null;
    const recipe = toRecipe(r.data as RecipeRow);
    const it = await run(() => client.from('recipe_items').select(RECIPE_ITEM_COLUMNS).eq('recipe_id', id).is('deleted_at', null).order('position', { ascending: true }).retry(false));
    if (it.error) return fail(it);
    const items = rows<RecipeItemRow>(it);
    const [ingredients, values] = await Promise.all([ingredientsOf(items), items.length > 0 ? valuesOf(id) : Promise.resolve(null)]);
    return { recipe, ingredients, values };
  }

  return {
    async list() {
      const r = await run(() => client.from('recipes').select(RECIPE_COLUMNS).is('deleted_at', null).order('name', { ascending: true }).limit(RECIPES_LIMIT).retry(false));
      if (r.error) return fail(r);
      const recipes = rows<RecipeRow>(r).map(toRecipe);
      return Promise.all(recipes.map(async (recipe) => ({ recipe, values: await valuesOf(recipe.id) })));
    },
    async names() {
      const r = await run(() => client.from('recipes').select('id,name').is('deleted_at', null).order('name', { ascending: true }).limit(RECIPES_LIMIT).retry(false));
      if (r.error) return fail(r);
      return rows<{ id: string; name: string }>(r).map((x) => ({ id: x.id, name: x.name }));
    },
    get,
    async save(input) {
      const r = await run(() =>
        client.rpc('save_recipe', {
          p_recipe_id: input.id,
          p_name: input.name,
          p_servings: input.servings,
          p_final_weight_g: input.finalWeightG,
          p_weighed: input.weighed,
          p_note: input.note ?? null,
          p_items: itemsJson(input.items),
        }),
      );
      if (r.error) return fail(r);
      const saved = await get(input.id);
      if (!saved) throw new RecipesError('failed');
      return saved;
    },
    async setDeleted(id, deleted) {
      const r = await run(() => client.from('recipes').update({ deleted_at: deleted ? new Date().toISOString() : null }).eq('id', id).select('id'));
      if (r.error) return fail(r);
      if (rows(r).length === 0) throw new RecipesError('failed', 'recipe_not_found');
    },
  };
}
