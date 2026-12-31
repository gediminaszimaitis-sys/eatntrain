import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { DiaryError, type DiaryApi } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { RecipesError, type RecipesApi } from '@/data/recipes';
import type { ReferenceFood } from '@/domain/reference-food';
import { toRecipeValues, type RecipeDetail, type RecipeValuesRow } from '@/domain/recipe-server';
import { RecipeListScreen } from '@/features/recipes/recipe-list-screen';
import { RecipeScreen } from '@/features/recipes/recipe-screen';
import { lt } from '@/i18n/lt';
import { entry } from '@/test-utils/fake-diary';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';

const RID = '33333333-3333-4333-8333-333333333333';
const I1 = '44444444-4444-4444-8444-444444444441';
const REF = '55555555-5555-4555-8555-555555555551';
const r = lt.recipes;

const valuesRow = (over: Partial<RecipeValuesRow> = {}): RecipeValuesRow => ({
  recipe_id: RID, name: 'Sriuba', servings: 4, final_weight_g: 800, weighed: true, items: 1, ml_items: 0, weight_g: 800, weight_is_assumed: false, portion_g: 200,
  confidence: 'verified', values_impossible: false, kcal_per100: 50, protein_g_per100: 2.5, fat_g_per100: null, carbs_g_per100: 8, fiber_g_per100: null,
  sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: 0.4, ...over,
});
const detail = (over: Partial<RecipeDetail> = {}): RecipeDetail => ({
  recipe: { id: RID, name: 'Sriuba', servings: 4, finalWeightG: 800, weighed: true, note: null, deleted: false },
  ingredients: [{ itemId: I1, kind: 'usda', productId: REF, name: 'Ryžiai', grams: 100 }],
  values: toRecipeValues(valuesRow()),
  ...over,
});
const food = (over: Partial<ReferenceFood> = {}): ReferenceFood => ({
  id: REF, name: 'Ryžiai', source: 'usda', sourceVersion: 'v', note: null, doubtful: false,
  per100: { kcal: 130, protein: 2.7, fat: 0.3, carbs: 28, fiber: 0.4, sugar: 0, satFat: 0.1, salt: 0 }, ...over,
});

const recipesApi = (over: Partial<RecipesApi> = {}): jest.Mocked<RecipesApi> => ({
  list: jest.fn(async () => [{ recipe: detail().recipe, values: detail().values }]),
  names: jest.fn(async () => [{ id: RID, name: 'Sriuba' }]),
  get: jest.fn(async () => detail()),
  save: jest.fn(async () => detail()),
  setDeleted: jest.fn(async () => undefined),
  ...over,
}) as jest.Mocked<RecipesApi>;
const foodsApi = (found: ReferenceFood[] = [food()]): FoodsApi => ({ search: jest.fn().mockResolvedValue(found), get: jest.fn(async () => null) }) as unknown as FoodsApi;
const diaryApi = (over: Partial<DiaryApi> = {}) =>
  ({ logMeal: jest.fn(async () => [entry({ id: 'x1', name: 'Sriuba', grams: 300, portionLabel: 'porcija', portionCount: 1.5, kcal: 150 })]), setDeleted: jest.fn(async () => entry()), ...over }) as unknown as jest.Mocked<DiaryApi>;

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const typeInto = (label: string, text: string) => fireEvent.changeText(screen.getByLabelText(label), text);
const button = (name: string) => screen.queryByRole('button', { name }) ?? screen.getByRole('button', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const press = async (name: string) => { await fireEvent.press(button(name)); await settle(); };

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-16T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

describe('Receptai (the list)', () => {
  it('shows the recipes with the server values per serving, and unknown as a plain sentence (not 0)', async () => {
    const api = recipesApi({ list: jest.fn(async () => [
      { recipe: detail().recipe, values: detail().values },
      { recipe: { ...detail().recipe, id: 'r2', name: 'Be vertės' }, values: null },
    ]) });
    await render(<RecipeListScreen api={api} />);
    await settle();
    expect(screen.getByText('Sriuba')).toBeTruthy();
    expect(screen.getByText(r.rowPerServing('100 kcal'))).toBeTruthy(); // 50 kcal per 100 g x a 200 g serving
    expect(screen.getByText(r.rowNoValues)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(`${r.rowOpen}: Sriuba`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/receptas', params: { id: RID } });
  });
  it('has a loading, an empty and an error state', async () => {
    let resolve: (v: never[]) => void = () => undefined;
    const slow = recipesApi({ list: jest.fn(() => new Promise<never[]>((res) => { resolve = res; })) });
    await render(<RecipeListScreen api={slow} />);
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
    await act(async () => resolve([]));
    expect(screen.getByText(r.emptyTitle)).toBeTruthy();
    // exactly one "Naujas receptas" in the empty state (not a second identical button above it)
    expect(screen.getAllByRole('button', { name: r.add })).toHaveLength(1);
  });
  it('a list keeps its one "Naujas receptas" at the top', async () => {
    await render(<RecipeListScreen api={recipesApi()} />);
    await settle();
    expect(screen.queryByText(r.emptyTitle)).toBeNull();
    expect(screen.getAllByRole('button', { name: r.add })).toHaveLength(1);
  });
  it('an error says so and retries', async () => {
    const api = recipesApi({ list: jest.fn().mockRejectedValueOnce(new RecipesError('offline')).mockResolvedValue([]) });
    await render(<RecipeListScreen api={api} />);
    await settle();
    expect(screen.getByText(lt.foods.search.offlineTitle)).toBeTruthy();
    await press(lt.states.retry);
    expect(screen.getByText(r.emptyTitle)).toBeTruthy();
  });
  it('"Naujas receptas" opens the empty form', async () => {
    await render(<RecipeListScreen api={recipesApi()} />);
    await settle();
    await press(r.add);
    expect(router.push).toHaveBeenCalledWith('/receptas');
  });
});

describe('Receptas (one recipe)', () => {
  it('shows the values the server gave: per 100 g and per serving, the claim, unknown as "—"', async () => {
    setParams({ id: RID });
    await render(<RecipeScreen api={recipesApi()} foods={foodsApi()} diary={diaryApi()} />);
    await settle();
    expect(screen.getByDisplayValue('Sriuba')).toBeTruthy();
    expect(screen.getByText(lt.status.verified)).toBeTruthy();
    expect(within(screen.getByTestId('recipe-value-fat_g')).getAllByText(r.valuesUnknown)).toHaveLength(2);
    const kcal = within(screen.getByTestId('recipe-value-kcal'));
    expect(kcal.getByText('50\u00A0kcal')).toBeTruthy();
    expect(kcal.getByText('100\u00A0kcal')).toBeTruthy();
  });
  it('says when the weight is only an assumption and when the values are impossible', async () => {
    setParams({ id: RID });
    const api = recipesApi({ get: jest.fn(async () => detail({ values: toRecipeValues(valuesRow({ weight_is_assumed: true, weight_g: 100, values_impossible: true, confidence: 'estimated' })) })) });
    await render(<RecipeScreen api={api} foods={foodsApi()} diary={diaryApi()} />);
    await settle();
    expect(screen.getByText(r.valuesAssumed('100\u00A0g'))).toBeTruthy();
    expect(screen.getByText(r.valuesImpossible)).toBeTruthy();
    expect(screen.getByText(lt.status.estimated)).toBeTruthy();
  });
  it('a recipe that is not there says so', async () => {
    setParams({ id: RID });
    await render(<RecipeScreen api={recipesApi({ get: jest.fn(async () => null) })} foods={foodsApi()} diary={diaryApi()} />);
    await settle();
    expect(screen.getByText(r.notFoundTitle)).toBeTruthy();
  });
  it('a new recipe: needs a name, servings and an ingredient; shows no values and no logging yet', async () => {
    const api = recipesApi();
    await render(<RecipeScreen api={api} foods={foodsApi()} diary={diaryApi()} />);
    await settle();
    expect(screen.getByText(r.valuesNone)).toBeTruthy();
    expect(screen.queryByText(r.logTitle)).toBeNull();
    await press(r.save);
    expect(screen.getByText(r.nameNeeded)).toBeTruthy();
    expect(screen.getByText(r.ingredientsNeeded)).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });
  it('adds an ingredient from the search, sends ids the app made and moves to the saved recipe', async () => {
    const api = recipesApi();
    await render(<><RecipeScreen api={api} foods={foodsApi()} diary={diaryApi()} /><Confirmation /></>);
    await settle();
    await typeInto(r.name, 'Sriuba');
    await typeInto(r.servings, '4');
    await press(r.addIngredient);
    await typeInto(lt.photo.searchLabel, 'ryz');
    await act(async () => { await jest.advanceTimersByTimeAsync(400); });
    await fireEvent.press(screen.getByLabelText('Ryžiai'));
    await typeInto(r.ingredientGrams('Ryžiai'), '100');
    await typeInto(r.finalWeight, '800');
    await fireEvent.press(screen.getByRole('checkbox', { name: r.weighed }));
    await press(r.save);
    expect(api.save).toHaveBeenCalledTimes(1);
    const sent = api.save.mock.calls[0][0];
    expect(sent).toMatchObject({ name: 'Sriuba', servings: 4, finalWeightG: 800, weighed: true });
    expect(sent.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent.items).toEqual([expect.objectContaining({ kind: 'usda', productId: REF, grams: 100, itemId: expect.stringMatching(/^[0-9a-f-]{36}$/) })]);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/receptas', params: { id: RID } });
  });
  it('pressing "Išsaugoti" again after a failure sends the SAME recipe id and ingredient ids', async () => {
    const api = recipesApi({ save: jest.fn().mockRejectedValueOnce(new RecipesError('offline')).mockResolvedValue(detail()) });
    await render(<RecipeScreen api={api} foods={foodsApi()} diary={diaryApi()} />);
    await settle();
    await typeInto(r.name, 'Sriuba');
    await press(r.addIngredient);
    await typeInto(lt.photo.searchLabel, 'ryz');
    await act(async () => { await jest.advanceTimersByTimeAsync(400); });
    await fireEvent.press(screen.getByLabelText('Ryžiai'));
    await typeInto(r.ingredientGrams('Ryžiai'), '100');
    await press(r.save);
    expect(screen.getByText(lt.foods.search.offlineTitle)).toBeTruthy();
    await press(r.save);
    expect(api.save).toHaveBeenCalledTimes(2);
    const [a, b] = api.save.mock.calls.map((c) => c[0]);
    expect(b.id).toBe(a.id);
    expect(b.items.map((i) => i.itemId)).toEqual(a.items.map((i) => i.itemId));
  });
  it('a drink (ml) cannot be an ingredient: plain words, nothing added', async () => {
    await render(<RecipeScreen api={recipesApi()} foods={foodsApi([food({ id: 'ml1', name: 'Pienas', basis: 'ml' })])} diary={diaryApi()} />);
    await settle();
    await press(r.addIngredient);
    await typeInto(lt.photo.searchLabel, 'pien');
    await act(async () => { await jest.advanceTimersByTimeAsync(400); });
    await fireEvent.press(screen.getByLabelText('Pienas'));
    expect(screen.getByText(r.mlNotAllowed('Pienas'))).toBeTruthy();
    expect(screen.queryAllByTestId('recipe-ingredient')).toHaveLength(0);
  });
  it('"Pasvėriau" can only be ticked with a final weight', async () => {
    setParams({ id: RID });
    await render(<RecipeScreen api={recipesApi({ get: jest.fn(async () => detail({ recipe: { ...detail().recipe, finalWeightG: null, weighed: false } })) })} foods={foodsApi()} diary={diaryApi()} />);
    await settle();
    expect(screen.getByRole('checkbox', { name: r.weighed }).props.accessibilityState.disabled).toBe(true);
    await typeInto(r.finalWeight, '500');
    expect(screen.getByRole('checkbox', { name: r.weighed }).props.accessibilityState.disabled).toBe(false);
  });
  it('the database refusing a save is told in its own words, and nothing is claimed saved', async () => {
    setParams({ id: RID });
    const api = recipesApi({ save: jest.fn().mockRejectedValue(new RecipesError('failed', 'unit_mismatch')) });
    await render(<RecipeScreen api={api} foods={foodsApi()} diary={diaryApi()} />);
    await settle();
    await typeInto(r.name, 'Kita sriuba');
    await press(r.save);
    expect(screen.getByText(r.saveRefused.unit_mismatch)).toBeTruthy();
  });
  it('deleting says so, can be undone, and old diary entries are not touched', async () => {
    setParams({ id: RID });
    const api = recipesApi();
    await render(<><RecipeScreen api={api} foods={foodsApi()} diary={diaryApi()} /><Confirmation /></>);
    await settle();
    await press(r.delete);
    expect(api.setDeleted).toHaveBeenCalledWith(RID, true);
    expect(screen.getByText(r.deleted('Sriuba'))).toBeTruthy();
    await press(lt.common.cancel);
    expect(api.setDeleted).toHaveBeenLastCalledWith(RID, false);
  });
});

describe('Receptas: Įrašyti į dieną', () => {
  const open = async (diary: jest.Mocked<DiaryApi>, api = recipesApi()) => {
    setParams({ id: RID });
    await render(<><RecipeScreen api={api} foods={foodsApi()} diary={diary} /><Confirmation /></>);
    await settle();
  };
  it('logs servings through log_meal with recipe_id and portion_count, nothing else', async () => {
    const diary = diaryApi();
    await open(diary);
    await typeInto(r.logServings, '1,5');
    expect(screen.getByText(r.logSummary(`1,5 × ${r.servingWord}`, lt.meals.pietus, lt.live.todayWord))).toBeTruthy();
    await press(r.logSubmit);
    expect(diary.logMeal).toHaveBeenCalledTimes(1);
    const req = diary.logMeal.mock.calls[0][0];
    expect(req.localDate).toBe('2026-12-16');
    expect(req.items).toEqual([{ clientId: expect.any(String), recipeId: RID, portionCount: 1.5 }]);
    expect(router.navigate).toHaveBeenCalledWith({ pathname: '/', params: {} });
    expect(screen.getByText(new RegExp(r.logFindIt))).toBeTruthy();
  });
  it('logs grams instead (not both)', async () => {
    const diary = diaryApi();
    await open(diary);
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(r.logByGrams) }));
    await typeInto(r.logGrams, '250');
    await press(r.logSubmit);
    expect(diary.logMeal.mock.calls[0][0].items).toEqual([{ clientId: expect.any(String), recipeId: RID, grams: 250 }]);
  });
  it('a retry after a lost answer sends the same ids (one entry)', async () => {
    const diary = diaryApi({ logMeal: jest.fn().mockRejectedValueOnce(new DiaryError('offline')).mockResolvedValue([entry({ name: 'Sriuba' })]) } as Partial<DiaryApi>);
    await open(diary);
    await press(r.logSubmit);
    expect(screen.getByText(lt.foods.search.offlineTitle)).toBeTruthy();
    await press(lt.states.retry);
    const [a, b] = diary.logMeal.mock.calls.map((c) => c[0]);
    expect(b.batchId).toBe(a.batchId);
    expect(b.items).toEqual(a.items);
  });
  it('the database refusing the amount is shown in plain words and says nothing was logged', async () => {
    const diary = diaryApi({ logMeal: jest.fn().mockRejectedValue(new DiaryError('failed', null, 'amount_too_large')) } as Partial<DiaryApi>);
    await open(diary);
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(r.logByGrams) }));
    await typeInto(r.logGrams, '20000');
    await press(r.logSubmit);
    expect(screen.getByText(r.logRefused.amount_too_large)).toBeTruthy();
    expect(router.navigate).not.toHaveBeenCalled();
  });
  it('asks for an amount and refuses nonsense before sending', async () => {
    const diary = diaryApi();
    await open(diary);
    await typeInto(r.logServings, '0');
    expect(screen.getByText(r.logServingsInvalid)).toBeTruthy();
    await press(r.logSubmit);
    expect(diary.logMeal).not.toHaveBeenCalled();
  });
  it('unsaved changes block logging (what is logged is the saved recipe)', async () => {
    const diary = diaryApi();
    await open(diary);
    await typeInto(r.name, 'Pakeista');
    expect(screen.getByText(r.logNeedSave)).toBeTruthy();
    await press(r.logSubmit);
    expect(diary.logMeal).not.toHaveBeenCalled();
  });
  it('a day from the link is where the entry goes', async () => {
    const diary = diaryApi();
    setParams({ id: RID, diena: '2026-12-14', valgis: 'vakariene' });
    await render(<RecipeScreen api={recipesApi()} foods={foodsApi()} diary={diary} />);
    await settle();
    await press(r.logSubmit);
    expect(diary.logMeal.mock.calls[0][0]).toMatchObject({ localDate: '2026-12-14', meal: 'vakariene' });
  });
});
