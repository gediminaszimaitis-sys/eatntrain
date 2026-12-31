import { act, fireEvent, render, screen } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import LogScreen from '../../app/(tabs)/irasyti';
import ProductScreen from '../../app/produktas/[id]';
import { DiaryError, type DiaryApi } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { toOwnFood, type OwnFoodRow } from '@/domain/own-food';
import { DiaryProvider } from '@/features/diary/diary-context';
import { FoodsProvider } from '@/features/foods/foods-context';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';
import { entry, fakeDiary, recentFood } from '@/test-utils/fake-diary';

const NOON = new Date('2026-12-16T10:00:00Z');
const COLA = '66666666-6666-4666-8666-666666666666';
const colaRow = (over: Partial<OwnFoodRow> = {}): OwnFoodRow => ({
  id: COLA, name: 'Cola', brand: null, verification: 'verified', value_origin: 'label', form: null, barcode: null, basis: 'ml', package_ml: 330, serving_ml: null,
  label_checked_at: null, kcal_per100: 42, protein_g_per100: 0, fat_g_per100: 0, carbs_g_per100: 10.6, fiber_g_per100: null, sugar_g_per100: 10.6,
  sat_fat_g_per100: null, salt_g_per100: null, extra_nutrients: {}, deleted_at: null, ...over,
});
const cola = toOwnFood(colaRow());
const foodsApi = (): FoodsApi => ({ search: jest.fn().mockResolvedValue([cola]), get: jest.fn(async (id: string) => (id === COLA ? cola : null)) });

const ui = (diary: DiaryApi, el: React.ReactElement, foods = foodsApi()) => (
  <FoodsProvider api={foods}>
    <DiaryProvider api={diary}>
      {el}
      <Confirmation />
    </DiaryProvider>
  </FoodsProvider>
);
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await settle();
};

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: NOON });
});
afterEach(() => jest.useRealTimers());

const mlEntry = (over = {}) => entry({ id: 'm1', name: 'Cola', referenceFoodId: null, foodId: COLA, basis: 'ml', grams: null, ml: 330, kcal: 138.6, ...over });

describe('product screen of a drink', () => {
  const open = async (d: ReturnType<typeof fakeDiary>) => {
    setParams({ id: COLA, valgis: 'pietus' });
    await render(ui(d.api, <ProductScreen />));
    await settle();
  };

  it('shows the values per 100 ml and asks for ml (no grams field, no portions)', async () => {
    await open(fakeDiary());
    expect(screen.getByText(lt.product.live.per100TitleMl)).toBeTruthy();
    expect(screen.getByLabelText(lt.live.formMlLabel)).toBeTruthy();
    expect(screen.queryByLabelText(lt.live.formGramsLabel)).toBeNull();
    expect(screen.queryByText(lt.live.formPortions)).toBeNull();
  });

  it('under the ml field: kcal + B / R / A for the chosen ml, with "ml" and never "g"', async () => {
    await open(fakeDiary());
    const line = () => screen.getByTestId('amount-macro-line').props.children.join('');
    expect(line()).toMatch(/^100\sml: 42\skcal · B\s0 · R\s0 · A\s10,6$/);
    await fireEvent.changeText(screen.getByLabelText(lt.live.formMlLabel), '250');
    expect(line()).toMatch(/^250\sml: 105\skcal · B\s0 · R\s0 · A\s26,5$/);
    expect(line()).not.toMatch(/\sg:/);
  });

  it('quick buttons: the whole package comes from the product, 250 and 200 are always there', async () => {
    const d = fakeDiary();
    await open(d);
    expect(screen.getByRole('radio', { name: /Visa pakuotė \(330.ml\)/ })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: /^250.ml$/ }));
    await settle();
    expect(screen.getByLabelText(lt.live.formMlLabel).props.value).toBe('250');
    expect(screen.getByText(/^Bus įrašyta: 250.ml → Pietūs, šiandien/)).toBeTruthy();
  });

  it('logs the typed ml as ml (never grams) and the notice says ml', async () => {
    const d = fakeDiary();
    await open(d);
    await fireEvent.changeText(screen.getByLabelText(lt.live.formMlLabel), '330');
    await press(lt.live.formSubmit);
    const item = d.api.logMeal.mock.calls[0][0].items[0];
    expect(item).toMatchObject({ foodId: COLA, ml: 330 });
    expect(item).not.toHaveProperty('grams');
    expect(screen.getByText(/^Įrašyta: .*, 330.ml → Pietūs/)).toBeTruthy();
    expect(router.navigate).toHaveBeenCalled();
  });

  it('asks for an amount first, and refuses a nonsense one without sending anything', async () => {
    const d = fakeDiary();
    await open(d);
    await press(lt.live.formSubmit);
    expect(screen.getByText(lt.live.formNeedAmount)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(lt.live.formMlLabel), '0');
    expect(screen.getByText(lt.live.mlInvalid)).toBeTruthy();
    expect(d.api.logMeal).not.toHaveBeenCalled();
  });

  it('a refused unit (unit_mismatch) is explained in plain words and nothing is shown as saved', async () => {
    const d = fakeDiary();
    d.api.logMeal.mockRejectedValueOnce(new DiaryError('failed', null, 'unit_mismatch'));
    await open(d);
    await fireEvent.changeText(screen.getByLabelText(lt.live.formMlLabel), '330');
    await press(lt.live.formSubmit);
    expect(screen.getByText(lt.live.unitMismatch)).toBeTruthy();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});

describe('the day and the editor', () => {
  const open = async (d: ReturnType<typeof fakeDiary>) => {
    setParams({});
    await render(ui(d.api, <DayScreen />));
    await settle();
  };

  it('writes ml for a drink and g for food', async () => {
    const d = fakeDiary([mlEntry(), entry({ id: 'f1', grams: 120 })]);
    await open(d);
    expect(screen.getByText(/330.ml · 139 kcal/)).toBeTruthy();
    expect(screen.getByText(/120.g · /)).toBeTruthy();
  });

  it('corrects a drink in ml (only ml is written), and the field says ml', async () => {
    const d = fakeDiary([mlEntry()]);
    await open(d);
    await press(new RegExp(lt.live.editEntry));
    expect(screen.queryByLabelText(lt.live.gramsLabel)).toBeNull();
    await fireEvent.changeText(screen.getByLabelText(lt.live.mlLabel), '250');
    await press(lt.live.save);
    expect(d.api.updateEntry).toHaveBeenCalledWith('m1', { amount: { kind: 'ml', ml: 250 } });
    expect(d.rows[0]).toMatchObject({ basis: 'ml', ml: 250, grams: null });
    expect(screen.getByText(/250.ml/)).toBeTruthy();
  });

  it('a refused change of unit shows its own text', async () => {
    const d = fakeDiary([mlEntry()]);
    d.api.updateEntry.mockRejectedValueOnce(new DiaryError('failed', null, 'unit_cannot_change'));
    await open(d);
    await press(new RegExp(lt.live.editEntry));
    await fireEvent.changeText(screen.getByLabelText(lt.live.mlLabel), '250');
    await press(lt.live.save);
    expect(screen.getByText(lt.live.unitCannotChange)).toBeTruthy();
  });

  it('rejects ml above the limit without sending', async () => {
    const d = fakeDiary([mlEntry()]);
    await open(d);
    await press(new RegExp(lt.live.editEntry));
    await fireEvent.changeText(screen.getByLabelText(lt.live.mlLabel), '30000');
    await press(lt.live.save);
    expect(screen.getByText(lt.live.mlInvalid)).toBeTruthy();
    expect(d.api.updateEntry).not.toHaveBeenCalled();
  });
});

describe('frequent / recent list and the quick "+"', () => {
  const open = async (d: ReturnType<typeof fakeDiary>, params: Record<string, string> = {}) => {
    setParams(params);
    await render(ui(d.api, <LogScreen />));
    await settle();
  };
  const drink = (over = {}) => recentFood({ kind: 'own', productId: COLA, name: 'Cola', lastGrams: null, lastMl: 330, lastBasis: 'ml', productBasis: 'ml', ...over });

  it('writes ml next to "+" and "+" logs exactly those ml', async () => {
    const d = fakeDiary([], { frequent: [drink()] });
    await open(d, { valgis: 'pietus' });
    expect(screen.getByText(/330.ml · Pietūs · šiandien/)).toBeTruthy();
    await press(/^Įrašyti: Cola/);
    expect(d.api.logMeal.mock.calls[0][0].items[0]).toMatchObject({ foodId: COLA, ml: 330 });
    expect(screen.getByText(/^Įrašyta: .*, 330.ml → Pietūs/)).toBeTruthy();
  });

  it('the last entry was in grams but the product is in ml now: nothing is written, the form opens', async () => {
    const d = fakeDiary([], { frequent: [drink({ lastGrams: 330, lastMl: null, lastBasis: 'g', productBasis: 'ml' })] });
    await open(d);
    expect(screen.getByText(lt.live.rowAmountUnknown, { exact: false })).toBeTruthy();
    await press(/^Pasirinkti kiekį/);
    expect(d.api.logMeal).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalled();
  });

  it('the other way round (last in ml, product in grams) also writes nothing', async () => {
    const d = fakeDiary([], { frequent: [drink({ lastGrams: null, lastMl: 330, lastBasis: 'ml', productBasis: 'g' })] });
    await open(d);
    await press(/^Pasirinkti kiekį/);
    expect(d.api.logMeal).not.toHaveBeenCalled();
  });
});
