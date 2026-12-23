import { partProblem, partsFromEntries, partsFromLines, planRecipe, toIngredients, type RecipePart } from '@/domain/dish-recipe';
import { linesFromResponse, parsePhotoResponse, type PhotoResponse } from '@/domain/photo';
import { entry } from '@/test-utils/fake-diary';

const P = (key: string, over: Partial<RecipePart> = {}): RecipePart => ({ key, name: key, grams: 100, unit: 'g', product: { kind: 'usda', productId: `p-${key}` }, ...over });

describe('which parts can be ingredients', () => {
  it('a part with a product and grams can', () => expect(partProblem(P('a'))).toBe('ok'));
  it('only the AI estimate (no product) cannot', () => expect(partProblem(P('a', { product: null }))).toBe('no_product'));
  it('a drink (ml) cannot: a recipe is in grams, 1 ml is not 1 g', () => expect(partProblem(P('a', { unit: 'ml', grams: null }))).toBe('drink'));
  it('no grams cannot', () => {
    expect(partProblem(P('a', { grams: null }))).toBe('no_grams');
    expect(partProblem(P('a', { grams: 0 }))).toBe('no_grams');
  });
});

describe('planRecipe', () => {
  it('all fine: every part is an ingredient and the weight is their sum', () => {
    const plan = planRecipe([P('a', { grams: 100 }), P('b', { grams: 50.5 })], new Set());
    expect(plan.canSave).toBe(true);
    expect(plan.weightG).toBe(150.5);
  });
  it('a part that cannot be an ingredient stops the saving until it is left out on purpose (never silently)', () => {
    const parts = [P('a'), P('b', { product: null }), P('c', { unit: 'ml', grams: null })];
    const stuck = planRecipe(parts, new Set());
    expect(stuck.canSave).toBe(false);
    expect(stuck.stuck.map((s) => [s.part.key, s.problem])).toEqual([['b', 'no_product'], ['c', 'drink']]);
    const half = planRecipe(parts, new Set(['b']));
    expect(half.canSave).toBe(false);
    expect(half.leftOut.map((p) => p.key)).toEqual(['b']);
    const all = planRecipe(parts, new Set(['b', 'c']));
    expect(all.canSave).toBe(true);
    expect(all.ingredients.map((p) => p.key)).toEqual(['a']);
    expect(all.weightG).toBe(100); // the weight follows the parts that are in the recipe
  });
  it('a recipe without any ingredient cannot be saved', () => {
    expect(planRecipe([P('a', { product: null })], new Set(['a'])).canSave).toBe(false);
    expect(planRecipe([], new Set()).canSave).toBe(false);
  });
  it('more than 60 ingredients cannot be saved', () => {
    const many = Array.from({ length: 61 }, (_, i) => P(`k${i}`, { grams: 1 }));
    expect(planRecipe(many, new Set()).tooMany).toBe(true);
    expect(planRecipe(many, new Set()).canSave).toBe(false);
  });
  it('the ingredients carry the product kind and one item id per part, made by the screen', () => {
    const plan = planRecipe([P('a'), P('b', { product: { kind: 'own', productId: 'f1' } }), P('c', { product: { kind: 'off', productId: 'o1' } })], new Set());
    const made: string[] = [];
    const ing = toIngredients(plan, (k) => { made.push(k); return `id-${k}`; });
    expect(ing.map((i) => [i.itemId, i.kind, i.productId, i.grams])).toEqual([['id-a', 'usda', 'p-a', 100], ['id-b', 'own', 'f1', 100], ['id-c', 'off', 'o1', 100]]);
    expect(made).toEqual(['a', 'b', 'c']);
  });
});

describe('the parts of a dish', () => {
  it('from diary entries: own, USDA, OFF products; a drink and an entry without a product are marked', () => {
    const parts = partsFromEntries([
      entry({ id: '1', referenceFoodId: 'r1', foodId: null }),
      entry({ id: '2', referenceFoodId: null, foodId: 'f2' }),
      entry({ id: '3', referenceFoodId: null, foodId: null, offFoodId: 'o3' }),
      entry({ id: '4', referenceFoodId: null, foodId: null }),
      entry({ id: '5', referenceFoodId: null, foodId: 'f5', basis: 'ml', grams: null, ml: 200 }),
    ]);
    expect(parts.map((p) => p.product)).toEqual([{ kind: 'usda', productId: 'r1' }, { kind: 'own', productId: 'f2' }, { kind: 'off', productId: 'o3' }, null, { kind: 'own', productId: 'f5' }]);
    expect(parts.map(partProblem)).toEqual(['ok', 'ok', 'ok', 'no_product', 'drink']);
  });

  it('from review lines: only a CHOSEN product counts (a suggestion is not a choice)', () => {
    const base = { prepared: 'cooked', include_by_default: true, estimate: null, warning: null, food_source: 'reference', kind: 'food' };
    const response = parsePhotoResponse({
      request_id: 'r', model: 'm', dropped: 0,
      items: [
        { ...base, key: 'i1', name: 'vištiena', grams: 100, food_id: '11111111-1111-4111-8111-111111111111', suggested_food_id: null, match: 'matched', candidates: [{ food_id: '11111111-1111-4111-8111-111111111111', name: 'Vištiena', state: '', source: 'reference' }], dish: 'Patiekalas' },
        { ...base, key: 'i2', name: 'padažas', grams: 30, food_id: null, suggested_food_id: '22222222-2222-4222-8222-222222222222', match: 'choose', candidates: [{ food_id: '22222222-2222-4222-8222-222222222222', name: 'Padažas', state: '', source: 'reference' }], dish: 'Patiekalas' },
      ],
    }) as PhotoResponse;
    let n = 0;
    const parts = partsFromLines(linesFromResponse(response, () => `id-${++n}`));
    expect(parts.map((p) => [p.name, p.grams, p.product])).toEqual([['Vištiena', 100, { kind: 'usda', productId: '11111111-1111-4111-8111-111111111111' }], ['padažas', 30, null]]);
  });
});
