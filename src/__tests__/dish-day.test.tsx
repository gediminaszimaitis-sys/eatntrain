import { act, fireEvent, render, screen } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import { DiaryError, type DiaryApi } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { RecipesError, type RecipesApi } from '@/data/recipes';
import type { RecipeDetail } from '@/domain/recipe-server';
import { DiaryProvider } from '@/features/diary/diary-context';
import { FoodsProvider } from '@/features/foods/foods-context';
import { RecipesProvider } from '@/features/recipes/recipes-context';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';
import { entry, fakeDiary } from '@/test-utils/fake-diary';

const NOON = new Date('2026-12-16T10:00:00Z');
const NAME = 'Cezario salotos';
const foodsApi = (): FoodsApi => ({ search: jest.fn().mockResolvedValue([]), get: jest.fn().mockResolvedValue(null) });
const recipesApi = () => {
  const api = {
    names: jest.fn(async () => []), list: jest.fn(async () => []), get: jest.fn(async () => null), setDeleted: jest.fn(async () => undefined),
    save: jest.fn(async (input) => ({ recipe: { id: input.id, name: input.name, servings: input.servings, finalWeightG: input.finalWeightG, weighed: false, note: null, deleted: false }, ingredients: input.items, values: null }) as RecipeDetail),
  } as unknown as jest.Mocked<RecipesApi>;
  return api;
};
const ui = (diary: DiaryApi, recipes: RecipesApi | null) => (
  <FoodsProvider api={foodsApi()}>
    <RecipesProvider api={recipes}>
      <DiaryProvider api={diary}>
        <DayScreen />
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
const has = (t: string) => screen.getByText(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
const part = (id: string, over = {}) => entry({ id, clientId: `c-${id}`, name: `dalis ${id}`, dishId: 'D1', dishName: NAME, localDate: '2026-12-16', meal: 'pietus', ...over });
// a new set for every test: the fake diary changes the objects it is given
const dish = () => [
  part('a', { name: 'Vištiena', referenceFoodId: 'r-a', grams: 100, kcal: 200, protein: 25, fat: 5, carbs: 0, confidence: 'verified' }),
  part('b', { name: 'Salotos', referenceFoodId: 'r-b', grams: 50, kcal: null, protein: 1, fat: null, carbs: 2, confidence: 'estimated' }),
  entry({ id: 'x', name: 'Duona', meal: 'pietus', localDate: '2026-12-16', grams: 40, kcal: 100 }),
];
const open = async (rows = dish(), recipes: RecipesApi | null = null) => {
  const d = fakeDiary(rows);
  setParams({});
  await render(ui(d.api, recipes));
  await settle();
  return d;
};

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: NOON });
});
afterEach(() => jest.useRealTimers());

describe('Diena: a prepared dish is ONE expandable row', () => {
  it('shows the name, the summed weight / kcal / B R A (unknown stays unknown), how many parts know it and the weakest tag in words', async () => {
    await open();
    expect(screen.getByLabelText(lt.dish.dayRowAria(NAME))).toBeTruthy();
    expect(screen.getByText(new RegExp(`${lt.dish.kind} · ${lt.dish.dayParts(2)}`))).toBeTruthy();
    expect(screen.getByText(/Svoris: 150\s*g/)).toBeTruthy();
    expect(screen.getByText(lt.dish.dayKnown(1, 2))).toBeTruthy(); // the salad has no kcal: not counted as 0
    expect(screen.getByText(lt.dish.dayMacros(`26 g`, `5 g (${lt.dish.dayKnownShort(1, 2)})`, `2 g`))).toBeTruthy(); // fat: only one part knows it, and it is said
    expect(screen.getByText(lt.dish.dayWorst)).toBeTruthy();
    expect(screen.getAllByText(lt.status.estimated).length).toBeGreaterThan(0); // the weakest tag as a word, not only colour
  });

  it('the parts are hidden until "Rodyti sudėtį"; a part opens the normal entry editor; a plain entry stays a plain row', async () => {
    await open();
    expect(screen.queryByRole('button', { name: `${lt.live.editEntry}: Vištiena` })).toBeNull();
    expect(screen.getByRole('button', { name: `${lt.live.editEntry}: Duona` })).toBeTruthy();
    await press(lt.dish.showPartsAria(NAME));
    await press(`${lt.live.editEntry}: Vištiena`);
    expect(screen.getByLabelText(lt.live.gramsLabel ?? /gram/i)).toBeTruthy();
    await press(lt.dish.hidePartsAria(NAME));
    expect(screen.queryByRole('button', { name: `${lt.live.editEntry}: Salotos` })).toBeNull();
  });

  it('day totals are not touched: the entries still add up once (no double counting)', async () => {
    const d = await open();
    expect((await d.api.day('2026-12-16')).totals.kcal.sum).toBe(300);
  });

  it('a dish left with one part is shown as a plain entry', async () => {
    await open([part('a', { name: 'Vištiena' }), part('b', { name: 'Salotos', meal: 'vakariene' })]);
    expect(screen.queryByLabelText(lt.dish.dayRowAria(NAME))).toBeNull();
    expect(screen.getByRole('button', { name: `${lt.live.editEntry}: Vištiena` })).toBeTruthy();
  });
});

describe('delete and "Atšaukti" take the whole dish', () => {
  it('deletes all parts with ONE call, keeps the plain entry, and one "Atšaukti" brings back exactly those parts', async () => {
    const d = await open();
    await press(lt.dish.dayDeleteAria(NAME));
    expect(d.api.deleteDish).toHaveBeenCalledTimes(1);
    expect(d.api.setDeleted).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(lt.dish.dayRowAria(NAME))).toBeNull();
    expect(screen.getByRole('button', { name: `${lt.live.editEntry}: Duona` })).toBeTruthy();
    expect(has(lt.dish.dayRemoved(NAME, 2))).toBeTruthy();
    await press(lt.common.cancel);
    expect(d.api.restoreDish).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(lt.dish.dayRowAria(NAME))).toBeTruthy();
    expect(has(lt.dish.dayRestored(NAME))).toBeTruthy();
  });

  it('a part deleted earlier by itself is not brought back by "Atšaukti" of the dish', async () => {
    const d = await open([part('a', { name: 'Vištiena' }), part('b', { name: 'Salotos' }), part('c', { name: 'Padažas' })]);
    await press(lt.dish.showPartsAria(NAME));
    await press(`${lt.live.editEntry}: Padažas`);
    await press(new RegExp(`^(?!.*patiekal).*${lt.live.remove}`)); // the editor's button, not the dish's
    await press(lt.dish.dayDeleteAria(NAME));
    expect(d.api.deleteDish).toHaveBeenCalledTimes(1);
    await press(lt.common.cancel);
    expect(screen.getByLabelText(lt.dish.dayRowAria(NAME))).toBeTruthy();
    expect(screen.getByText(new RegExp(lt.dish.dayParts(2)))).toBeTruthy(); // the two parts of the dish; the third stays deleted
  });

  it('a failed delete says so and leaves the dish where it was', async () => {
    const d = await open();
    d.api.deleteDish.mockRejectedValueOnce(new DiaryError('failed'));
    await press(lt.dish.dayDeleteAria(NAME));
    expect(has(lt.dish.dayDeleteFailed)).toBeTruthy();
    expect(screen.getByLabelText(lt.dish.dayRowAria(NAME))).toBeTruthy();
    d.api.deleteDish.mockRejectedValueOnce(new DiaryError('offline'));
    await press(lt.dish.dayDeleteAria(NAME));
    expect(has(lt.dish.dayDeleteOffline)).toBeTruthy();
  });

  it('a second tap while the first is on its way sends nothing more', async () => {
    const d = await open();
    let release: () => void = () => undefined;
    d.api.deleteDish.mockImplementationOnce(() => new Promise((r) => { release = () => r({ count: 2, deletedAt: 'x' }); }));
    const button = screen.getByRole('button', { name: lt.dish.dayDeleteAria(NAME) });
    await fireEvent.press(button);
    await fireEvent.press(button);
    await act(async () => { release(); await jest.advanceTimersByTimeAsync(0); });
    expect(d.api.deleteDish).toHaveBeenCalledTimes(1);
  });

  it('a failed undo says so', async () => {
    const d = await open();
    await press(lt.dish.dayDeleteAria(NAME));
    d.api.restoreDish.mockRejectedValueOnce(new DiaryError('failed'));
    await press(lt.common.cancel);
    expect(has(lt.live.undoFailed)).toBeTruthy();
  });
});

describe('"Išsaugoti kaip receptą" in Diena', () => {
  const full = () => [
    part('a', { name: 'Vištiena', referenceFoodId: 'r-a', grams: 100 }),
    part('b', { name: 'Salotos', referenceFoodId: null, foodId: 'f-b', grams: 50 }),
  ];
  const fill = async (label: string, text: string) => { await fireEvent.changeText(screen.getByLabelText(label), text); await settle(); };

  it('is not offered without a database', async () => {
    await open(full(), null);
    expect(screen.queryByRole('button', { name: lt.dish.recipeButtonAria(NAME) })).toBeNull();
  });

  it('saves the parts as ingredients with ONE recipe id, the dish name, 1 serving and the dish weight; the diary is not changed', async () => {
    const recipes = recipesApi();
    const d = await open(full(), recipes);
    await press(lt.dish.recipeButtonAria(NAME));
    expect(screen.getByDisplayValue(NAME)).toBeTruthy();
    expect(screen.getByDisplayValue('150')).toBeTruthy(); // the final weight = the dish weight
    await press(lt.dish.recipeSave);
    expect(recipes.save).toHaveBeenCalledTimes(1);
    const input = recipes.save.mock.calls[0][0];
    expect(input).toMatchObject({ name: NAME, servings: 1, finalWeightG: 150, weighed: false });
    expect(input.items.map((i) => [i.kind, i.productId, i.grams])).toEqual([['usda', 'r-a', 100], ['own', 'f-b', 50]]);
    expect(screen.getByText('✓ ' + lt.dish.recipeDone(NAME))).toBeTruthy();
    await press(lt.dish.recipeOpen);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/receptas', params: { id: input.id } });
    expect(d.api.setDeleted).not.toHaveBeenCalled();
    expect(d.api.logMeal).not.toHaveBeenCalled();
  });

  it('a retry after a failure sends the SAME recipe id and ingredient ids (never a second recipe)', async () => {
    const recipes = recipesApi();
    recipes.save.mockRejectedValueOnce(new RecipesError('offline'));
    await open(full(), recipes);
    await press(lt.dish.recipeButtonAria(NAME));
    await press(lt.dish.recipeSave);
    expect(screen.getByText(lt.foods.search.offlineTitle)).toBeTruthy();
    await press(lt.dish.recipeSave);
    const [first, second] = recipes.save.mock.calls.map((c) => c[0]);
    expect(second.id).toBe(first.id);
    expect(second.items.map((i) => i.itemId)).toEqual(first.items.map((i) => i.itemId));
  });

  it('the database\'s own refusal is shown in words', async () => {
    const recipes = recipesApi();
    recipes.save.mockRejectedValueOnce(new RecipesError('failed', 'unit_mismatch'));
    await open(full(), recipes);
    await press(lt.dish.recipeButtonAria(NAME));
    await press(lt.dish.recipeSave);
    expect(screen.getByText('⚠ ' + lt.recipes.saveRefused.unit_mismatch)).toBeTruthy();
  });

  it('a part with only the AI estimate blocks the saving, is named, offers "Išsaugoti kaip savą produktą", and is left out only by "Be šių eilučių"', async () => {
    const recipes = recipesApi();
    await open([part('a', { name: 'Vištiena', referenceFoodId: 'r-a', grams: 100 }), part('b', { name: 'Padažas', referenceFoodId: null, foodId: null, grams: 30, confidence: 'unclear' })], recipes);
    await press(lt.dish.recipeButtonAria(NAME));
    expect(screen.getByText('⚠ ' + lt.dish.recipeProblem.no_product('Padažas'))).toBeTruthy();
    expect(screen.getByText(lt.dish.recipeNoProductDay)).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.dish.recipeSave }).props.accessibilityState.disabled).toBe(true);
    await press(lt.dish.recipeOwnProductAria('Padažas'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/mano-produktas', params: { irasas: 'b' } });
    await press(lt.dish.recipeLeaveOutAria('Padažas'));
    expect(screen.getByText(lt.dish.recipeLeftOut)).toBeTruthy();
    expect(screen.getByDisplayValue('100')).toBeTruthy(); // the weight follows the parts that are in
    await press(lt.dish.recipeSave);
    expect(recipes.save.mock.calls[0][0].items.map((i) => i.productId)).toEqual(['r-a']);
  });

  it('a drink cannot be an ingredient (a recipe is in grams): it is named and left out on purpose; it can be brought back', async () => {
    const recipes = recipesApi();
    await open([part('a', { name: 'Vištiena', referenceFoodId: 'r-a', grams: 100 }), part('b', { name: 'Sultys', referenceFoodId: null, foodId: 'f-b', basis: 'ml', grams: null, ml: 200 })], recipes);
    await press(lt.dish.recipeButtonAria(NAME));
    expect(screen.getByText('⚠ ' + lt.dish.recipeProblem.drink('Sultys'))).toBeTruthy();
    await press(lt.dish.recipeLeaveOutAria('Sultys'));
    expect(screen.getByRole('button', { name: lt.dish.recipeSave }).props.accessibilityState.disabled).toBe(false);
    await press(lt.dish.recipeBringBackAria('Sultys'));
    expect(screen.getByRole('button', { name: lt.dish.recipeSave }).props.accessibilityState.disabled).toBe(true);
  });

  it('an empty name, bad servings or a bad weight keep the saving off; with every part left out there is nothing to save', async () => {
    const recipes = recipesApi();
    await open(full(), recipes);
    await press(lt.dish.recipeButtonAria(NAME));
    await fill(lt.dish.recipeServings, '0');
    expect(screen.getByText('⚠ ' + lt.dish.recipeServingsError)).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.dish.recipeSave }).props.accessibilityState.disabled).toBe(true);
    await fill(lt.dish.recipeServings, '2');
    await fill(lt.dish.recipeFinal, 'abc');
    expect(screen.getByText('⚠ ' + lt.dish.recipeFinalError)).toBeTruthy();
    await fill(lt.dish.recipeFinal, '');
    await fill(lt.dish.recipeName, ' ');
    expect(screen.getByRole('button', { name: lt.dish.recipeSave }).props.accessibilityState.disabled).toBe(true);
    await fill(lt.dish.recipeName, 'Mano salotos');
    await press(lt.dish.recipeSave);
    expect(recipes.save.mock.calls[0][0]).toMatchObject({ name: 'Mano salotos', servings: 2, finalWeightG: null });
  });
});
