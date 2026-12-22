import { act, fireEvent, render, screen } from '@testing-library/react-native';

import LogScreen from '../../app/(tabs)/irasyti';
import FoodsScreen from '../../app/(tabs)/produktai';
import { DiaryError, type DiaryApi } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import type { RecipesApi } from '@/data/recipes';
import { toRecipeValues, type RecipeDetail, type RecipeValuesRow } from '@/domain/recipe-server';
import { DiaryProvider } from '@/features/diary/diary-context';
import { FoodsProvider } from '@/features/foods/foods-context';
import { RecipeScreen } from '@/features/recipes/recipe-screen';
import { RecipesProvider } from '@/features/recipes/recipes-context';
import { matchRecipes } from '@/features/recipes/use-recipe-matches';
import { lt } from '@/i18n/lt';
import { entry, fakeDiary, recentFood } from '@/test-utils/fake-diary';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';

const RID = '33333333-3333-4333-8333-333333333333';
const RID2 = '33333333-3333-4333-8333-333333333334';
const REF = '55555555-5555-4555-8555-555555555551';
const I1 = '44444444-4444-4444-8444-444444444441';

const valuesRow = (): RecipeValuesRow => ({
  recipe_id: RID, name: 'Žalia sriuba', servings: 4, final_weight_g: 800, weighed: true, items: 1, ml_items: 0, weight_g: 800, weight_is_assumed: false, portion_g: 200,
  confidence: 'verified', values_impossible: false, kcal_per100: 50, protein_g_per100: 2.5, fat_g_per100: null, carbs_g_per100: 8, fiber_g_per100: null,
  sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: 0.4,
});
const detail = (): RecipeDetail => ({
  recipe: { id: RID, name: 'Žalia sriuba', servings: 4, finalWeightG: 800, weighed: true, note: null, deleted: false },
  ingredients: [{ itemId: I1, kind: 'usda', productId: REF, name: 'Ryžiai', grams: 100 }],
  values: toRecipeValues(valuesRow()),
});
const recipesApi = (live = [{ id: RID, name: 'Žalia sriuba' }]) =>
  ({ names: jest.fn(async () => live), list: jest.fn(async () => []), get: jest.fn(async () => detail()), save: jest.fn(async () => detail()), setDeleted: jest.fn(async () => undefined) }) as unknown as jest.Mocked<RecipesApi>;
const foodsApi = (found: unknown[] = []) => ({ search: jest.fn().mockResolvedValue(found), get: jest.fn(async () => null) }) as unknown as FoodsApi;
const soup = (over = {}) => recentFood({ kind: 'recipe', productId: RID, name: 'Žalia sriuba', lastGrams: 300, lastPortionLabel: 'porcija', lastPortionCount: 1.5, ...over });

const ui = (diary: DiaryApi, recipes: RecipesApi | null, el: React.ReactElement, foods = foodsApi()) => (
  <FoodsProvider api={foods}>
    <RecipesProvider api={recipes}>
      <DiaryProvider api={diary}>
        {el}
        <Confirmation />
      </DiaryProvider>
    </RecipesProvider>
  </FoodsProvider>
);
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await settle();
};
const logged = (over = {}) => entry({ id: 'x1', name: 'Žalia sriuba', grams: 300, portionLabel: 'porcija', portionCount: 1.5, kcal: 150, ...over });

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-16T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

describe('matching recipes by name', () => {
  const all = [{ id: 'a', name: 'Žalia sriuba' }, { id: 'b', name: 'Vištienos troškinys' }];
  it('ignores case and accents, any word order', () => {
    expect(matchRecipes(all, 'zalia').map((r) => r.id)).toEqual(['a']);
    expect(matchRecipes(all, 'SRIUBA zal').map((r) => r.id)).toEqual(['a']);
    expect(matchRecipes(all, 'vistienos').map((r) => r.id)).toEqual(['b']);
  });
  it('an empty query matches nothing', () => {
    expect(matchRecipes(all, '  ')).toEqual([]);
  });
});

describe('Įrašyti: recipes in Dažni and "+"', () => {
  const open = async (d: ReturnType<typeof fakeDiary>, api: RecipesApi | null = recipesApi()) => {
    setParams({ valgis: 'pietus' });
    await render(ui(d.api, api, <LogScreen />));
    await settle();
  };

  it('lists a live recipe with its tag and the last amount', async () => {
    const d = fakeDiary([], { frequent: [soup()] });
    await open(d);
    expect(screen.getByText('Žalia sriuba')).toBeTruthy();
    expect(screen.getByText(lt.recipes.tag)).toBeTruthy();
    expect(screen.getByText('1,5 × porcija · 300 g · Pietūs · šiandien')).toBeTruthy();
  });

  it('does not list a deleted recipe (it is not among the live ones), but the other rows stay', async () => {
    const d = fakeDiary([], { frequent: [soup({ productId: RID2, name: 'Ištrinta sriuba' }), soup(), recentFood()] });
    await open(d);
    expect(screen.queryByText('Ištrinta sriuba')).toBeNull();
    expect(screen.getByText('Žalia sriuba')).toBeTruthy();
    expect(screen.getByText('Kiaušinis (visas), žalias')).toBeTruthy();
  });

  it('Neseniai too', async () => {
    const d = fakeDiary([], { recent: [soup()] });
    await open(d);
    await fireEvent.press(screen.getByRole('tab', { name: lt.live.tabsRecent }));
    await settle();
    expect(screen.getByText('Žalia sriuba')).toBeTruthy();
  });

  it('"+" logs the last SERVINGS through the recipe branch, says the amount and "Atšaukti" takes it back', async () => {
    const d = fakeDiary([], { frequent: [soup()] });
    d.api.logMeal.mockResolvedValue([logged()]);
    d.api.setDeleted.mockResolvedValue(logged());
    await open(d);
    await press(/^Įrašyti: Žalia sriuba/);
    const req = d.api.logMeal.mock.calls[0][0];
    expect(req).toMatchObject({ localDate: '2026-12-16', meal: 'pietus' });
    expect(req.items).toEqual([{ clientId: expect.any(String), recipeId: RID, portionCount: 1.5 }]);
    expect(screen.getByText('✓ Įrašyta: Žalia sriuba, 1,5 × porcija · 300 g → Pusryčiai, šiandien')).toBeTruthy();
    await press(lt.common.cancel);
    expect(d.api.setDeleted).toHaveBeenCalledWith('x1', true);
    expect(screen.getByText(`✓ ${lt.live.undone}`)).toBeTruthy();
  });

  it('"+" logs GRAMS when the last entry was in grams', async () => {
    const d = fakeDiary([], { frequent: [soup({ lastPortionLabel: null, lastPortionCount: null, lastGrams: 250 })] });
    d.api.logMeal.mockResolvedValue([logged({ grams: 250, portionLabel: null, portionCount: null })]);
    await open(d);
    await press(/^Įrašyti: Žalia sriuba/);
    expect(d.api.logMeal.mock.calls[0][0].items).toEqual([{ clientId: expect.any(String), recipeId: RID, grams: 250 }]);
  });

  it('the recipe cannot be logged now (empty / impossible / gone / amount): the recipe opens instead of an error', async () => {
    for (const reason of ['recipe_empty', 'recipe_values_impossible', 'recipe_not_found', 'amount_too_large'] as const) {
      resetTestWorld();
      const d = fakeDiary([], { frequent: [soup()] });
      d.api.logMeal.mockRejectedValue(new DiaryError('failed', null, reason));
      await open(d);
      await press(/^Įrašyti: Žalia sriuba/);
      expect(router.push).toHaveBeenCalledWith({ pathname: '/receptas', params: { id: RID, valgis: 'pietus' } });
      expect(screen.queryByText(/Niekas neįrašyta/)).toBeNull();
    }
  });

  it('a last entry without grams opens the recipe and writes nothing', async () => {
    const d = fakeDiary([], { frequent: [soup({ lastGrams: null, lastPortionLabel: null, lastPortionCount: null })] });
    await open(d);
    await press(new RegExp(`^${lt.live.rowAddOpensForm('Žalia sriuba').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    expect(d.api.logMeal).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith({ pathname: '/receptas', params: { id: RID, valgis: 'pietus' } });
  });

  it('with no recipes service (the sketch) the recipe rows are not offered', async () => {
    const d = fakeDiary([], { frequent: [soup(), recentFood()] });
    await open(d, null);
    expect(screen.queryByText('Žalia sriuba')).toBeNull();
    expect(screen.getByText('Kiaušinis (visas), žalias')).toBeTruthy();
  });
});

describe('Įrašyti and Produktai: a search finds recipes', () => {
  const typeQuery = async (text: string, label: string = lt.common.search) => {
    await fireEvent.changeText(screen.getByLabelText(label), text);
    await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  };

  it('Įrašyti: a recipe is found without accents, the row opens it, and "nothing found" is not shown', async () => {
    setParams({ valgis: 'pietus' });
    const d = fakeDiary([], {});
    await render(ui(d.api, recipesApi(), <LogScreen />));
    await settle();
    await typeQuery('zalia');
    expect(screen.getByText('Žalia sriuba')).toBeTruthy();
    expect(screen.queryByText(lt.foods.search.noneTitle)).toBeNull();
    await fireEvent.press(screen.getByRole('link', { name: `${lt.recipes.tag}: Žalia sriuba` }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/receptas', params: { id: RID, valgis: 'pietus' } });
  });

  it('Įrašyti: a deleted recipe is not found', async () => {
    const d = fakeDiary([], {});
    await render(ui(d.api, recipesApi([]), <LogScreen />));
    await settle();
    await typeQuery('zalia');
    expect(screen.queryByText('Žalia sriuba')).toBeNull();
    expect(screen.getByText(lt.foods.search.noneTitle)).toBeTruthy();
  });

  it('Produktai: a recipe is found and opens', async () => {
    const d = fakeDiary([], {});
    await render(ui(d.api, recipesApi(), <FoodsScreen />));
    await settle();
    await typeQuery('sriuba', lt.foods.search.label);
    expect(screen.getByText('Žalia sriuba')).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: `${lt.recipes.tag}: Žalia sriuba` }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/receptas', params: { id: RID } });
  });
});

describe('the recipe screen asks before leaving with unsaved changes', () => {
  const open = async () => {
    setParams({ id: RID });
    const d = fakeDiary([], {});
    await render(ui(d.api, recipesApi(), <RecipeScreen api={recipesApi()} foods={foodsApi()} diary={d.api} />));
    await settle();
  };

  it('no changes: "Atgal" leaves at once', async () => {
    await open();
    await press(lt.common.back);
    expect(screen.queryByText(lt.recipes.leaveTitle)).toBeNull();
    expect(router.back).toHaveBeenCalled();
  });

  it('with a change: asks; "Likti ir tęsti" stays and keeps the change, "Išeiti" leaves', async () => {
    await open();
    await fireEvent.changeText(screen.getByLabelText(lt.recipes.name), 'Kita sriuba');
    await press(lt.common.back);
    expect(screen.getByText(lt.recipes.leaveTitle)).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
    await press(lt.recipes.leaveStay);
    expect(screen.queryByText(lt.recipes.leaveTitle)).toBeNull();
    expect(screen.getByDisplayValue('Kita sriuba')).toBeTruthy();
    await press(lt.common.back);
    await press(lt.recipes.leaveGo);
    expect(router.back).toHaveBeenCalled();
  });
});

describe('the browser / phone back button is held back too', () => {
  const { usePreventRemove, __navigation: navigation } = jest.requireMock('expo-router') as {
    usePreventRemove: jest.Mock<void, [boolean, (e: { data: { action: Record<string, unknown> } }) => void]>;
    __navigation: { dispatch: jest.Mock };
  };
  const lastGuard = () => usePreventRemove.mock.calls[usePreventRemove.mock.calls.length - 1];

  it('guards only while there are unsaved changes, asks when it is triggered, and sends the held action on after "Išeiti"', async () => {
    usePreventRemove.mockClear();
    navigation.dispatch.mockClear();
    setParams({ id: RID });
    const d = fakeDiary([], {});
    await render(ui(d.api, recipesApi(), <RecipeScreen api={recipesApi()} foods={foodsApi()} diary={d.api} />));
    await settle();
    expect(lastGuard()[0]).toBe(false);
    await fireEvent.changeText(screen.getByLabelText(lt.recipes.name), 'Kita sriuba');
    expect(lastGuard()[0]).toBe(true);
    const action = { type: 'GO_BACK' };
    await act(async () => lastGuard()[1]({ data: { action } }));
    expect(screen.getByText(lt.recipes.leaveTitle)).toBeTruthy();
    await press(lt.recipes.leaveGo);
    expect(navigation.dispatch).toHaveBeenCalledWith(action);
  });
});
