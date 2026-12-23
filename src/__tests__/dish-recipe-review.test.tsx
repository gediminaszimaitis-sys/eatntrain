import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { FoodsApi } from '@/data/foods';
import { RecipesError, type RecipesApi } from '@/data/recipes';
import type { RecipeDetail } from '@/domain/recipe-server';
import { parsePhotoResponse, type PhotoResponse } from '@/domain/photo';
import { linesFromTextResponse, parseTextResponse } from '@/domain/text-log';
import { toReferenceFood } from '@/domain/reference-food';
import { RecipesProvider } from '@/features/recipes/recipes-context';
import { newSession, PhotoReview } from '@/features/photo/photo-review';
import { newTextSession, TextReview } from '@/features/text/text-review';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld, router } from '@/test-utils/helpers';
import { fakeDiary } from '@/test-utils/fake-diary';

const TODAY = '2026-12-23';
const CHICKEN = '11111111-1111-4111-8111-111111111111';
const LETTUCE = '22222222-2222-4222-8222-222222222222';
const SAUCE = '44444444-4444-4444-8444-444444444444';
const f = (id: string, name: string) =>
  toReferenceFood({ id, source: 'usda', name, kcal_per100: 100, protein_g_per100: 10, fat_g_per100: 5, carbs_g_per100: 20, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, note: null, doubtful: false, source_version: 'x' });
const TABLE = [f(CHICKEN, 'Vištiena'), f(LETTUCE, 'Salotos'), f(SAUCE, 'Cezario padažas')];
const foodsApi = (found = [TABLE[2]]): FoodsApi => ({ search: jest.fn().mockResolvedValue(found), get: jest.fn(async (id: string) => TABLE.find((x) => x.id === id) ?? null) });
const recipesApi = () =>
  ({
    names: jest.fn(async () => []), list: jest.fn(async () => []), get: jest.fn(async () => null), setDeleted: jest.fn(async () => undefined),
    save: jest.fn(async (input) => ({ recipe: { id: input.id, name: input.name, servings: input.servings, finalWeightG: input.finalWeightG, weighed: false, note: null, deleted: false }, ingredients: input.items, values: null }) as RecipeDetail),
  }) as unknown as jest.Mocked<RecipesApi>;

const base = { prepared: 'cooked', include_by_default: true, suggested_food_id: null, estimate: null, warning: null, food_source: 'reference', kind: 'food', match: 'matched' };
const item = (key: string, name: string, id: string | null, grams: number, over: Record<string, unknown> = {}) => ({ ...base, key, name, grams, food_id: id, candidates: id ? [{ food_id: id, name, state: '', source: 'reference' }] : [], dish: 'Cezario salotos', ...over });
const NO_PRODUCT = { match: 'none', estimate: { kcal: 180, protein_g: 4, fat_g: 15, carbs_g: 3 } };
const PHOTO = (sauce = true) =>
  parsePhotoResponse({ request_id: 'req', model: 'm', dropped: 0, items: [item('i1', 'vištiena', CHICKEN, 100), item('i2', 'salotos', LETTUCE, 50), ...(sauce ? [item('i3', 'padažas', null, 30, NO_PRODUCT)] : [])] }) as PhotoResponse;

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string | RegExp) => { await fireEvent.press(screen.getByRole('button', { name })); await settle(); };

async function openPhoto(response: PhotoResponse, recipes: RecipesApi | null, foods = foodsApi()) {
  const diary = fakeDiary();
  await render(
    <RecipesProvider api={recipes}>
      <PhotoReview response={response} session={newSession('req', response)} onSession={jest.fn()} foods={foods} diary={diary.api} day={TODAY} today={TODAY} meal="pietus" onMealChange={jest.fn()} onBack={jest.fn()} />
      <Confirmation />
    </RecipesProvider>,
  );
  await settle();
  return { diary, foods };
}

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

describe('"Išsaugoti kaip receptą" on the dish card of a photo', () => {
  it('is not offered without a database', async () => {
    await openPhoto(PHOTO(false), null);
    expect(screen.queryByRole('button', { name: lt.dish.recipeButtonAria('Cezario salotos') })).toBeNull();
  });

  it('saves the parts with chosen products as a recipe (name from the card, 1 serving, weight = the dish weight); the review is not changed and nothing is logged', async () => {
    const recipes = recipesApi();
    const { diary } = await openPhoto(PHOTO(false), recipes);
    await press(lt.dish.recipeButtonAria('Cezario salotos'));
    expect(screen.getAllByDisplayValue('Cezario salotos').length).toBeGreaterThan(0);
    await press(lt.dish.recipeSave);
    expect(recipes.save).toHaveBeenCalledTimes(1);
    const input = recipes.save.mock.calls[0][0];
    expect(input).toMatchObject({ name: 'Cezario salotos', servings: 1, finalWeightG: 150, weighed: false });
    expect(input.items.map((i) => [i.kind, i.productId, i.grams])).toEqual([['usda', CHICKEN, 100], ['usda', LETTUCE, 50]]);
    expect(screen.getByText('✓ ' + lt.dish.recipeDone('Cezario salotos'))).toBeTruthy();
    await press(lt.dish.recipeOpen);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/receptas', params: { id: input.id } });
    expect(diary.api.logMeal).not.toHaveBeenCalled();
  });

  it('a part with only the AI estimate blocks the saving; "Pasirinkti produktą" gives it a product (and the review line too)', async () => {
    const recipes = recipesApi();
    const { foods } = await openPhoto(PHOTO(true), recipes);
    await press(lt.dish.recipeButtonAria('Cezario salotos'));
    expect(screen.getByText('⚠ ' + lt.dish.recipeProblem.no_product('padažas'))).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.dish.recipeSave }).props.accessibilityState.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: new RegExp(lt.text.labelButton) })).toBeNull(); // the label photo is offered in the text review only
    await press(lt.dish.recipePickProductAria('padažas'));
    await fireEvent.changeText(screen.getByLabelText(lt.photo.searchLabel), 'padažas');
    await act(async () => { await jest.advanceTimersByTimeAsync(600); });
    expect(foods.search).toHaveBeenCalled();
    await press('Cezario padažas');
    expect(screen.queryByText('⚠ ' + lt.dish.recipeProblem.no_product('padažas'))).toBeNull();
    // the chosen product has no grams yet? it keeps the 30 g of the line
    await press(lt.dish.recipeSave);
    expect(recipes.save.mock.calls[0][0].items.map((i) => i.productId)).toEqual([CHICKEN, LETTUCE, SAUCE]);
  });

  it('"Be šių eilučių" leaves the part out of the recipe only, never out of the dish', async () => {
    const recipes = recipesApi();
    const { diary } = await openPhoto(PHOTO(true), recipes);
    await press(lt.dish.recipeButtonAria('Cezario salotos'));
    await press(lt.dish.recipeLeaveOutAria('padažas'));
    expect(screen.getByText(lt.dish.recipeLeftOut)).toBeTruthy();
    await press(lt.dish.recipeSave);
    const input = recipes.save.mock.calls[0][0];
    expect(input.items.map((i) => i.productId)).toEqual([CHICKEN, LETTUCE]);
    expect(input.finalWeightG).toBe(150);
    // the dish itself still has all three parts when logged
    await press(lt.photo.log);
    expect(diary.api.logMeal.mock.calls[0][0].items).toHaveLength(3);
  });

  it('a failure keeps the form and a retry sends the same recipe id', async () => {
    const recipes = recipesApi();
    recipes.save.mockRejectedValueOnce(new RecipesError('failed'));
    await openPhoto(PHOTO(false), recipes);
    await press(lt.dish.recipeButtonAria('Cezario salotos'));
    await press(lt.dish.recipeSave);
    expect(screen.getByText(lt.dish.recipeFailed)).toBeTruthy();
    await press(lt.dish.recipeSave);
    expect(recipes.save.mock.calls[1][0].id).toBe(recipes.save.mock.calls[0][0].id);
  });
});

describe('the same in the review of a text', () => {
  const TEXT = parseTextResponse({
    request_id: 'req', model: 'claude-test', mode: 'text', today: TODAY, dropped: 0,
    items: [item('a', 'vištiena', CHICKEN, 100, { day: '2026-12-22', meal: 'pietus' }), item('b', 'padažas', null, 30, { ...NO_PRODUCT, day: '2026-12-22', meal: 'pietus' })],
  })!;
  it('a part with only the estimate offers the label photo for that very line, and "Be šių eilučių"', async () => {
    const recipes = recipesApi();
    const diary = fakeDiary();
    const onLabel = jest.fn();
    let n = 0;
    await render(
      <RecipesProvider api={recipes}>
        <TextReview response={TEXT} session={newTextSession('req', linesFromTextResponse(TEXT, () => `cid-${++n}`))} onSession={jest.fn()} foods={foodsApi()} diary={diary.api} defaults={{ day: TODAY, meal: 'vakariene' }} today={TODAY} onBack={jest.fn()} onLabel={onLabel} />
        <Confirmation />
      </RecipesProvider>,
    );
    await settle();
    await press(lt.dish.recipeButtonAria('Cezario salotos'));
    expect(screen.getByText('⚠ ' + lt.dish.recipeProblem.no_product('padažas'))).toBeTruthy();
    const labelButtons = screen.getAllByRole('button', { name: new RegExp(lt.text.labelButton) });
    await fireEvent.press(labelButtons[labelButtons.length - 1]);
    expect(onLabel).toHaveBeenCalledWith('b');
    await press(lt.dish.recipeLeaveOutAria('padažas'));
    await press(lt.dish.recipeSave);
    expect(recipes.save.mock.calls[0][0].items.map((i) => i.productId)).toEqual([CHICKEN]);
  });
});
