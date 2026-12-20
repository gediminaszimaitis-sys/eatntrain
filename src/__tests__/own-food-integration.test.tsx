import { act, fireEvent, render, screen } from '@testing-library/react-native';

import LogScreen from '../../app/(tabs)/irasyti';
import FoodsScreen from '../../app/(tabs)/produktai';
import ProductScreen from '../../app/produktas/[id]';
import type { DiaryApi } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { OwnFoodsError, type OwnFoodsApi } from '@/data/own-foods';
import { toOwnFood, type OwnFoodRow } from '@/domain/own-food';
import { newSession, PhotoReview } from '@/features/photo/photo-review';
import { DiaryProvider } from '@/features/diary/diary-context';
import { FoodsProvider } from '@/features/foods/foods-context';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';
import { fakeDiary, recentFood } from '@/test-utils/fake-diary';

const OWN_ID = '22222222-2222-4222-8222-222222222222';
const row = (over: Partial<OwnFoodRow> = {}): OwnFoodRow => ({
  id: OWN_ID, name: 'Mano jogurtas', brand: 'Pienas', verification: 'unverified', value_origin: 'label', form: null, label_checked_at: null,
  kcal_per100: 60, protein_g_per100: 4, fat_g_per100: 3, carbs_g_per100: 5, fiber_g_per100: null, sugar_g_per100: 4, sat_fat_g_per100: 2, salt_g_per100: 0.1, extra_nutrients: {}, deleted_at: null, ...over,
});

function setup(over: Partial<OwnFoodRow> = {}) {
  const food = toOwnFood(row(over));
  const own: jest.Mocked<OwnFoodsApi> = {
    list: jest.fn(async () => [food]),
    search: jest.fn(async (_q: string) => [food]),
    get: jest.fn(async (id: string) => (id === food.id ? food : null)),
    findByBarcode: jest.fn(async (_c: string) => null),
    setBarcode: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    setDeleted: jest.fn(async (_id: string, deleted: boolean) => toOwnFood(row({ ...over, deleted_at: deleted ? '2026-12-16T10:00:00Z' : null }))),
    createWithMovedBarcode: jest.fn(),
  };
  const foods: FoodsApi = { search: jest.fn(async () => [food]), get: jest.fn(async (id: string) => (id === food.id ? food : null)), own };
  return { food, own, foods };
}
const ui = (foods: FoodsApi, diary: DiaryApi, el: React.ReactElement) => (
  <FoodsProvider api={foods}>
    <DiaryProvider api={diary}>
      {el}
      <Confirmation />
    </DiaryProvider>
  </FoodsProvider>
);
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const button = (name: string) => screen.queryByRole('button', { name }) ?? screen.getByRole('button', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const press = async (name: string) => { await fireEvent.press(button(name)); await settle(); };

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-16T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

describe('an own product on the product screen', () => {
  it('shows the "Mano" tag, where the values come from, and "not checked yet" instead of "Patikrinta"', async () => {
    const { foods } = setup();
    setParams({ id: OWN_ID });
    await render(ui(foods, fakeDiary().api, <ProductScreen />));
    await settle();
    expect(screen.getAllByText(lt.own.tag).length).toBeGreaterThan(0);
    expect(screen.getByText(lt.own.statusLabel)).toBeTruthy();
    expect(screen.getByText(lt.status.estimated)).toBeTruthy(); // the entry would be "Įvertinta"
    expect(screen.queryByText(lt.status.verified)).toBeNull();
  });

  it('after the tick it is "Patikrinta"', async () => {
    const { foods } = setup({ verification: 'verified' });
    setParams({ id: OWN_ID });
    await render(ui(foods, fakeDiary().api, <ProductScreen />));
    await settle();
    expect(screen.getByText(lt.own.statusVerified)).toBeTruthy();
    expect(screen.getAllByText(lt.status.verified).length).toBeGreaterThan(0);
  });

  it('logs by food_id with grams only (no portions), never as reference_food_id', async () => {
    const { foods } = setup();
    const d = fakeDiary();
    setParams({ id: OWN_ID, valgis: 'pusryciai' });
    await render(ui(foods, d.api, <ProductScreen />));
    await settle();
    expect(d.api.portions).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(lt.live.formGramsLabel), '150');
    await press(lt.live.formSubmit);
    const item = d.api.logMeal.mock.calls[0][0].items[0];
    expect(item).toMatchObject({ foodId: OWN_ID, grams: 150, confidence: 'estimated' });
    expect(item).not.toHaveProperty('referenceFoodId');
  });

  it('"Keisti" opens the form of this product', async () => {
    const { foods } = setup();
    setParams({ id: OWN_ID });
    await render(ui(foods, fakeDiary().api, <ProductScreen />));
    await settle();
    await press(lt.own.editButton);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/mano-produktas', params: { id: OWN_ID } });
  });

  it('delete only marks it deleted, tells the old entries stay, and "Atšaukti" brings it back', async () => {
    const { foods, own } = setup();
    setParams({ id: OWN_ID });
    await render(ui(foods, fakeDiary().api, <ProductScreen />));
    await settle();
    expect(screen.getByText(lt.own.deleteNote)).toBeTruthy();
    await press(lt.own.deleteButton);
    expect(own.setDeleted).toHaveBeenCalledWith(OWN_ID, true);
    expect(screen.getByText(new RegExp(lt.own.deleted('Mano jogurtas')))).toBeTruthy();
    await press(lt.common.cancel);
    expect(own.setDeleted).toHaveBeenLastCalledWith(OWN_ID, false);
    expect(screen.getByText(new RegExp(lt.own.restored))).toBeTruthy();
  });

  it('found by scanning (budas=kodas): the entry is logged as method "barcode"; otherwise "manual"', async () => {
    const { foods } = setup();
    const d = fakeDiary();
    setParams({ id: OWN_ID, budas: 'kodas' });
    await render(ui(foods, d.api, <ProductScreen />));
    await settle();
    await fireEvent.changeText(screen.getByLabelText(lt.live.formGramsLabel), '150');
    await press(lt.live.formSubmit);
    expect(d.api.logMeal.mock.calls[0][0].method).toBe('barcode');
    const d2 = fakeDiary();
    setParams({ id: OWN_ID });
    await render(ui(foods, d2.api, <ProductScreen />));
    await settle();
    await fireEvent.changeText(screen.getAllByLabelText(lt.live.formGramsLabel).at(-1)!, '150');
    await press(lt.live.formSubmit);
    expect(d2.api.logMeal.mock.calls[0][0].method).toBe('manual');
  });

  it('shows the code (or the way to add one), and the code can be removed', async () => {
    const none = setup();
    setParams({ id: OWN_ID });
    await render(ui(none.foods, fakeDiary().api, <ProductScreen />));
    await settle();
    expect(button(lt.own.barcodeAdd)).toBeTruthy();
    expect(screen.queryByText(lt.own.barcodeRemove)).toBeNull();
    await press(lt.own.barcodeAdd);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/skenuoti', params: { produktui: OWN_ID } });
  });
  it('with a code: shown grouped; "Pašalinti" removes only the code', async () => {
    const { foods, own } = setup({ barcode: '5901234123457' });
    own.setBarcode.mockResolvedValue(toOwnFood(row({ barcode: null })));
    setParams({ id: OWN_ID });
    await render(ui(foods, fakeDiary().api, <ProductScreen />));
    await settle();
    expect(screen.getByText(lt.own.barcodeLine('5 901234 123457'))).toBeTruthy();
    expect(button(lt.own.barcodeChange)).toBeTruthy();
    await press(lt.own.barcodeRemove);
    expect(own.setBarcode).toHaveBeenCalledWith(OWN_ID, null);
    expect(screen.getByText(new RegExp(lt.own.barcodeRemoved))).toBeTruthy();
    expect(button(lt.own.barcodeAdd)).toBeTruthy();
  });
  it('"Atšaukti" after a delete when the code now belongs to another product: a warning that says so, and "Atkurti be kodo" brings it back without the code', async () => {
    const { foods, own } = setup({ barcode: '5901234123457' });
    const holder = toOwnFood(row({ id: '33333333-3333-4333-8333-333333333333', name: 'Naujas jogurtas', barcode: '5901234123457' }));
    own.setDeleted.mockImplementation(async (_id: string, deleted: boolean, options?: { clearBarcode?: boolean }) => {
      if (!deleted && !options?.clearBarcode) throw new OwnFoodsError('barcode-taken', holder);
      return toOwnFood(row({ deleted_at: deleted ? '2026-12-16T10:00:00Z' : null, barcode: options?.clearBarcode ? null : '5901234123457' }));
    });
    setParams({ id: OWN_ID });
    await render(ui(foods, fakeDiary().api, <ProductScreen />));
    await settle();
    await press(lt.own.deleteButton);
    await press(lt.common.cancel);
    expect(screen.getByText('⚠ ' + lt.own.restoreClash('Naujas jogurtas'))).toBeTruthy();
    expect(screen.queryByText(new RegExp(lt.own.restored))).toBeNull();
    await press(lt.own.restoreWithoutCode);
    expect(own.setDeleted).toHaveBeenLastCalledWith(OWN_ID, false, { clearBarcode: true });
    expect(screen.getByText(new RegExp(lt.own.restored))).toBeTruthy();
  });

  it('an own product that was deleted shows a plain "deleted" screen', async () => {
    const { foods } = setup({ deleted_at: '2026-12-01T00:00:00Z' });
    setParams({ id: OWN_ID });
    await render(ui(foods, fakeDiary().api, <ProductScreen />));
    await settle();
    expect(screen.getByText(lt.own.deletedTitle)).toBeTruthy();
  });
});

describe('Įrašyti with own products', () => {
  it('own products among the frequent ones carry "Mano", and "+" logs them by food_id with the last grams', async () => {
    const { foods } = setup();
    const d = fakeDiary([], { frequent: [recentFood({ kind: 'own', productId: OWN_ID, name: 'Mano jogurtas', lastGrams: 150 })] });
    await render(ui(foods, d.api, <LogScreen />));
    await settle();
    expect(screen.getByText(lt.own.tag)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Įrašyti: Mano jogurtas, 150 g/ }));
    await settle();
    const item = d.api.logMeal.mock.calls[0][0].items[0];
    expect(item).toMatchObject({ foodId: OWN_ID, grams: 150 });
    expect(item).not.toHaveProperty('referenceFoodId');
  });

  it.each([['verified', 'verified'], ['unverified', 'estimated']] as const)('"+" keeps the product\'s trust: %s product -> %s entry', async (verification, expected) => {
    const { foods } = setup({ verification });
    const d = fakeDiary([], { frequent: [recentFood({ kind: 'own', productId: OWN_ID, name: 'Mano jogurtas', lastGrams: 150 })] });
    await render(ui(foods, d.api, <LogScreen />));
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: /^Įrašyti: Mano jogurtas, 150 g/ }));
    await settle();
    expect(d.api.logMeal.mock.calls[0][0].items[0]).toMatchObject({ foodId: OWN_ID, confidence: expected });
  });

  it('a deleted own product is not offered again', async () => {
    const { foods, own } = setup();
    own.list.mockResolvedValue([]); // not in the live list any more
    const d = fakeDiary([], { frequent: [recentFood({ kind: 'own', productId: OWN_ID, name: 'Mano jogurtas' })] });
    await render(ui(foods, d.api, <LogScreen />));
    await settle();
    expect(screen.queryByText('Mano jogurtas')).toBeNull();
  });

  it('search shows own products with "Mano"', async () => {
    const { foods } = setup();
    await render(ui(foods, fakeDiary().api, <LogScreen />));
    await fireEvent.changeText(screen.getByLabelText(lt.common.search), 'jogurt');
    await act(async () => { await jest.advanceTimersByTimeAsync(400); });
    expect(screen.getByText('Mano jogurtas')).toBeTruthy();
    expect(screen.getByText(lt.own.tag)).toBeTruthy();
  });
});

describe('Produktai with own products', () => {
  it('has a clear "Pridėti savo produktą" button and lists the own products', async () => {
    const { foods } = setup();
    await render(ui(foods, fakeDiary().api, <FoodsScreen />));
    await settle();
    expect(screen.getByText(lt.own.listTitle)).toBeTruthy();
    expect(screen.getByText('Mano jogurtas')).toBeTruthy();
    expect(screen.getByText(lt.own.tag)).toBeTruthy();
    await press(lt.own.add);
    expect(router.push).toHaveBeenCalledWith('/mano-produktas');
  });

  it('no own products yet: says so and shows how to add the first', async () => {
    const { foods, own } = setup();
    own.list.mockResolvedValue([]);
    await render(ui(foods, fakeDiary().api, <FoodsScreen />));
    await settle();
    expect(screen.getByText(lt.own.listEmpty)).toBeTruthy();
  });

  it('own list fails: its own error with a retry, not a blank', async () => {
    const { foods, own } = setup();
    own.list.mockRejectedValueOnce(new Error('x'));
    await render(ui(foods, fakeDiary().api, <FoodsScreen />));
    await settle();
    expect(screen.getByText(lt.own.listFailed)).toBeTruthy();
  });
});

describe('the photo review with an own product', () => {
  it('the candidate has "Mano"; the line is "Įvertinta" (not "Patikrinta") even when weighed and confirmed; it is logged by food_id', async () => {
    const { food, foods } = setup();
    const response = {
      request_id: 'req', model: 'm', dropped: 0,
      items: [{ key: 'i1', name: 'jogurtas', grams: 150, kind: 'food' as const, prepared: 'unknown' as const, include_by_default: true, suggested_food_id: null, estimate: null, warning: null, food_source: 'own' as const,
        match: 'choose' as const, food_id: null, candidates: [{ food_id: food.id, name: 'Mano jogurtas', state: '', source: 'own' as const }] }],
    };
    const d = fakeDiary();
    await render(<PhotoReview response={response} session={newSession('req', response)} onSession={jest.fn()} foods={foods} diary={d.api} day="2026-12-16" today="2026-12-16" meal="pietus" onMealChange={jest.fn()} onBack={jest.fn()} />);
    await settle();
    expect(screen.getByText(lt.own.tag)).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: /Mano jogurtas/ }));
    await settle();
    await press(lt.photo.check);
    await fireEvent.press(screen.getByRole('checkbox', { name: lt.photo.checkWeighed }));
    await fireEvent.changeText(screen.getByLabelText(`${lt.photo.checkGrams}: jogurtas`), '150');
    await settle();
    expect(screen.queryByText(lt.status.verified)).toBeNull(); // not checked against the label: never "Patikrinta"
    expect(screen.getByText(lt.status.estimated)).toBeTruthy();
    await press(lt.photo.log);
    const item = d.api.logMeal.mock.calls[0][0].items[0];
    expect(item).toMatchObject({ foodId: food.id, grams: 150 });
    expect(item).not.toHaveProperty('referenceFoodId');
  });
});

describe('"Išsaugoti kaip mano produktą" on an entry', () => {
  it('is offered for an entry with no product ("Neaišku") and opens the form for that entry; not for entries that have a product', async () => {
    const { EntryEditor } = jest.requireActual('@/features/diary/entry-editor') as typeof import('@/features/diary/entry-editor');
    const { entry } = jest.requireActual('@/test-utils/fake-diary') as typeof import('@/test-utils/fake-diary');
    const d = fakeDiary();
    const noop = jest.fn();
    await render(<EntryEditor api={d.api} entry={entry({ id: 'e5', referenceFoodId: null, foodId: null, confidence: 'unclear' })} onClose={noop} onChanged={noop} onDeleted={noop} />);
    await press(lt.own.entryFromGuess);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/mano-produktas', params: { irasas: 'e5' } });
  });
  it('is not offered when the entry already has a product', async () => {
    const { EntryEditor } = jest.requireActual('@/features/diary/entry-editor') as typeof import('@/features/diary/entry-editor');
    const { entry } = jest.requireActual('@/test-utils/fake-diary') as typeof import('@/test-utils/fake-diary');
    const noop = jest.fn();
    await render(<EntryEditor api={fakeDiary().api} entry={entry()} onClose={noop} onChanged={noop} onDeleted={noop} />);
    expect(screen.queryByText(lt.own.entryFromGuess)).toBeNull();
  });
});
