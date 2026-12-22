import { createDiaryApi, DiaryError, type DiaryClient } from '@/data/diary';
import { createRecipesApi, RecipesError, type RecipesClient } from '@/data/recipes';
import { itemsJson, perServing, toRecipe, toRecipeValues, type RecipeValuesRow } from '@/domain/recipe-server';

const RID = '33333333-3333-4333-8333-333333333333';
const I1 = '44444444-4444-4444-8444-444444444441';
const I2 = '44444444-4444-4444-8444-444444444442';
const REF = '55555555-5555-4555-8555-555555555551';
const OWN = '66666666-6666-4666-8666-666666666661';

const valuesRow = (over: Partial<RecipeValuesRow> = {}): RecipeValuesRow => ({
  recipe_id: RID, name: 'Sriuba', servings: '4.00', final_weight_g: '800.0', weighed: true, items: 2, ml_items: 0, weight_g: '800', weight_is_assumed: false, portion_g: '200',
  confidence: 'verified', values_impossible: false, kcal_per100: '50', protein_g_per100: '2.5', fat_g_per100: null, carbs_g_per100: '8', fiber_g_per100: null,
  sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: '0.4', ...over,
});

type Reply = { data?: unknown; error?: { message?: string; code?: string } | null; status?: number } | Error;
type Call = { op: string; args: unknown[] };
/** A fake client: every call (table, rpc) takes the next reply registered for its name. */
function fake(replies: Record<string, Reply[]>) {
  const calls: Call[] = [];
  const next = (key: string) => {
    const r = (replies[key] ?? []).shift() ?? { data: [] };
    return r instanceof Error ? Promise.reject(r) : Promise.resolve({ data: (r as { data?: unknown }).data ?? null, error: (r as { error?: unknown }).error ?? null, status: (r as { status?: number }).status });
  };
  const chain = (key: string, op: string, first: unknown[]): Record<string, unknown> => {
    calls.push({ op: `${key}.${op}`, args: first });
    const c: Record<string, unknown> = {};
    for (const m of ['eq', 'in', 'is', 'order', 'limit', 'retry', 'select', 'maybeSingle']) c[m] = (...args: unknown[]) => (calls.push({ op: `${key}.${m}`, args }), c);
    c.then = (a: never, b: never) => next(key).then(a, b);
    return c;
  };
  const client = {
    rpc: (name: string, args: unknown) => chain(`rpc:${name}`, 'rpc', [args]),
    from: (table: string) => ({
      select: (...a: unknown[]) => chain(table, 'select', a),
      update: (...a: unknown[]) => chain(table, 'update', a),
    }),
  } as unknown as RecipesClient;
  return { client, calls };
}

describe('recipes: reading', () => {
  it('turns rows into a recipe and the values of the server, unknown stays null', () => {
    expect(toRecipe({ id: RID, name: 'Sriuba', servings: '4.00', final_weight_g: null, weighed: null, deleted_at: null })).toMatchObject({ servings: 4, finalWeightG: null, weighed: false, deleted: false });
    const v = toRecipeValues(valuesRow());
    expect(v.per100.kcal).toBe(50);
    expect(v.per100.fat_g).toBeNull();
    expect(v.confidence).toBe('verified');
    expect(v.portionG).toBe(200);
  });
  it('per serving is per 100 g times the weight of a serving, and keeps unknown as null (never 0)', () => {
    const s = perServing(toRecipeValues(valuesRow()));
    expect(s.kcal).toBe(100);
    expect(s.protein_g).toBe(5);
    expect(s.fat_g).toBeNull();
    expect(perServing(toRecipeValues(valuesRow({ portion_g: null }))).kcal).toBeNull();
  });
  it('an unknown confidence is "Neaišku", never a claim', () => {
    expect(toRecipeValues(valuesRow({ confidence: 'whatever' })).confidence).toBe('unclear');
  });
  it('lists the recipes that are not deleted, each with the values of the server', async () => {
    const { client, calls } = fake({
      recipes: [{ data: [{ id: RID, name: 'Sriuba', servings: 4, final_weight_g: 800, weighed: true, deleted_at: null }] }],
      'rpc:recipe_per100': [{ data: [valuesRow()] }],
    });
    const list = await createRecipesApi(client).list();
    expect(list).toHaveLength(1);
    expect(list[0].values?.per100.kcal).toBe(50);
    expect(calls.some((c) => c.op === 'recipes.is' && c.args[0] === 'deleted_at' && c.args[1] === null)).toBe(true);
    expect(calls.find((c) => c.op === 'rpc:recipe_per100.rpc')?.args[0]).toEqual({ p_recipe_id: RID });
  });
  it('a recipe the server has no values for is listed with null values', async () => {
    const { client } = fake({
      recipes: [{ data: [{ id: RID, name: 'Tuščias', servings: 1, final_weight_g: null, weighed: false, deleted_at: null }] }],
      'rpc:recipe_per100': [{ error: { message: 'recipe_not_found', code: 'PT404' } }],
    });
    expect((await createRecipesApi(client).list())[0].values).toBeNull();
  });
  it('gets a recipe with the names of its ingredients (USDA, own) in the order the server keeps', async () => {
    const { client } = fake({
      recipes: [{ data: { id: RID, name: 'Sriuba', servings: 4, final_weight_g: null, weighed: false, deleted_at: null } }],
      recipe_items: [{ data: [{ id: I1, food_id: null, reference_food_id: REF, off_food_id: null, grams: '100.0', position: 0 }, { id: I2, food_id: OWN, reference_food_id: null, off_food_id: null, grams: '50.5', position: 1 }] }],
      foods: [{ data: [{ id: OWN, name: 'Mano padažas' }] }],
      reference_foods: [{ data: [{ id: REF, name: 'Ryžiai' }] }],
      'rpc:recipe_per100': [{ data: [valuesRow()] }],
    });
    const d = await createRecipesApi(client).get(RID);
    expect(d?.ingredients).toEqual([
      { itemId: I1, kind: 'usda', productId: REF, name: 'Ryžiai', grams: 100 },
      { itemId: I2, kind: 'own', productId: OWN, name: 'Mano padažas', grams: 50.5 },
    ]);
    expect(d?.values?.confidence).toBe('verified');
  });
  it('no recipe, a deleted one and a malformed id are all "not found" (null)', async () => {
    expect(await createRecipesApi(fake({ recipes: [{ data: null }] }).client).get(RID)).toBeNull();
    expect(await createRecipesApi(fake({ recipes: [{ error: { code: '22P02' } }] }).client).get('x')).toBeNull();
  });
  it('explains offline and sign-in failures', async () => {
    await expect(createRecipesApi(fake({ recipes: [new TypeError('Failed to fetch')] }).client).list()).rejects.toMatchObject({ kind: 'offline' });
    await expect(createRecipesApi(fake({ recipes: [{ error: { message: 'JWT expired' }, status: 401 }] }).client).list()).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('recipes: saving', () => {
  const input = {
    id: RID, name: 'Sriuba', servings: 4, finalWeightG: 800 as number | null, weighed: true,
    items: [
      { itemId: I1, kind: 'usda' as const, productId: REF, name: 'Ryžiai', grams: 100 },
      { itemId: I2, kind: 'own' as const, productId: OWN, name: 'Mano padažas', grams: 50 },
    ],
  };
  const after = {
    recipes: [{ data: { id: RID, name: 'Sriuba', servings: 4, final_weight_g: 800, weighed: true, deleted_at: null } }],
    recipe_items: [{ data: [] }],
    'rpc:recipe_per100': [{ data: [valuesRow()] }],
  };

  it('sends the whole recipe in ONE save_recipe call with the ids the app made, and nothing about values', async () => {
    const { client, calls } = fake({ 'rpc:save_recipe': [{ data: { id: RID } }], ...after });
    await createRecipesApi(client).save(input);
    const sent = calls.find((c) => c.op === 'rpc:save_recipe.rpc')?.args[0] as Record<string, unknown>;
    expect(sent).toEqual({
      p_recipe_id: RID, p_name: 'Sriuba', p_servings: 4, p_final_weight_g: 800, p_weighed: true, p_note: null,
      p_items: [{ item_id: I1, reference_food_id: REF, grams: 100 }, { item_id: I2, food_id: OWN, grams: 50 }],
    });
    expect(JSON.stringify(sent)).not.toMatch(/kcal|protein/);
  });
  it('an Open Food Facts ingredient goes as off_food_id', () => {
    expect(itemsJson([{ itemId: I1, kind: 'off', productId: REF, name: 'x', grams: 5 }])).toEqual([{ item_id: I1, off_food_id: REF, grams: 5 }]);
  });
  it('the same call again sends the same ids (a retry makes no second recipe or ingredient)', async () => {
    const a = fake({ 'rpc:save_recipe': [{ data: { id: RID } }], ...after });
    const b = fake({ 'rpc:save_recipe': [{ data: { id: RID } }], recipes: [{ data: { id: RID, name: 'Sriuba', servings: 4, final_weight_g: 800, weighed: true, deleted_at: null } }], recipe_items: [{ data: [] }], 'rpc:recipe_per100': [{ data: [valuesRow()] }] });
    await createRecipesApi(a.client).save(input);
    await createRecipesApi(b.client).save(input);
    expect(a.calls.find((c) => c.op === 'rpc:save_recipe.rpc')?.args).toEqual(b.calls.find((c) => c.op === 'rpc:save_recipe.rpc')?.args);
  });
  it('says why the database refused: a drink as an ingredient, a conflict of ids, and the rest as failed', async () => {
    await expect(createRecipesApi(fake({ 'rpc:save_recipe': [{ error: { message: 'unit_mismatch', code: 'PT400' } }] }).client).save(input)).rejects.toMatchObject({ kind: 'failed', reason: 'unit_mismatch' });
    await expect(createRecipesApi(fake({ 'rpc:save_recipe': [{ error: { message: 'recipe_id_taken', code: 'PT409' } }] }).client).save(input)).rejects.toMatchObject({ kind: 'conflict', reason: 'id_taken' });
    await expect(createRecipesApi(fake({ 'rpc:save_recipe': [{ error: { message: 'boom' } }] }).client).save(input)).rejects.toBeInstanceOf(RecipesError);
    await expect(createRecipesApi(fake({ 'rpc:save_recipe': [new TypeError('Failed to fetch')] }).client).save(input)).rejects.toMatchObject({ kind: 'offline' });
  });
  it('delete and bring back only set deleted_at', async () => {
    const del = fake({ recipes: [{ data: [{ id: RID }] }] });
    await createRecipesApi(del.client).setDeleted(RID, true);
    const patch = del.calls.find((c) => c.op === 'recipes.update')?.args[0] as { deleted_at: string };
    expect(typeof patch.deleted_at).toBe('string');
    const back = fake({ recipes: [{ data: [{ id: RID }] }] });
    await createRecipesApi(back.client).setDeleted(RID, false);
    expect(back.calls.find((c) => c.op === 'recipes.update')?.args[0]).toEqual({ deleted_at: null });
    await expect(createRecipesApi(fake({ recipes: [{ data: [] }] }).client).setDeleted(RID, true)).rejects.toBeInstanceOf(RecipesError);
  });
});

describe('logging a recipe through log_meal', () => {
  const client = (reply: Reply) => {
    const sent: Record<string, unknown>[] = [];
    const c = { rpc: (name: string, args: Record<string, unknown>) => (sent.push({ name, ...args }), Promise.resolve({ data: (reply as { data?: unknown }).data ?? null, error: (reply as { error?: unknown }).error ?? null, status: undefined })), from: () => ({}) } as unknown as DiaryClient;
    return { c, sent };
  };
  it('sends recipe_id with servings OR grams, never both and never values', async () => {
    const a = client({ data: [] });
    await createDiaryApi(a.c).logMeal({ batchId: 'b', localDate: '2026-12-16', meal: 'pietus', items: [{ clientId: 'c1', recipeId: RID, portionCount: 1.5 }] });
    expect((a.sent[0].p_items as unknown[])[0]).toEqual({ client_id: 'c1', recipe_id: RID, portion_count: 1.5 });
    const b = client({ data: [] });
    await createDiaryApi(b.c).logMeal({ batchId: 'b', localDate: '2026-12-16', meal: 'pietus', items: [{ clientId: 'c2', recipeId: RID, grams: 150 }] });
    expect((b.sent[0].p_items as unknown[])[0]).toEqual({ client_id: 'c2', recipe_id: RID, grams: 150 });
  });
  it.each(['portion_count_out_of_range', 'grams_out_of_range', 'amount_too_large', 'recipe_empty', 'recipe_values_impossible', 'recipe_not_found'])('the database words %s become a reason', async (message) => {
    const a = client({ error: { message, code: 'PT400' } });
    await expect(createDiaryApi(a.c).logMeal({ batchId: 'b', localDate: '2026-12-16', meal: 'pietus', items: [{ clientId: 'c1', recipeId: RID, grams: 5 }] })).rejects.toMatchObject({ kind: 'failed', reason: message });
    await expect(createDiaryApi(a.c).logMeal({ batchId: 'b', localDate: '2026-12-16', meal: 'pietus', items: [{ clientId: 'c1', recipeId: RID, grams: 5 }] })).rejects.toBeInstanceOf(DiaryError);
  });
});
