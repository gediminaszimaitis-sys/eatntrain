import LogScreen from '../../app/(tabs)/irasyti';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { OffError, type OffApi } from '@/data/off-foods';
import type { FoodsApi } from '@/data/foods';
import type { OwnFoodsApi } from '@/data/own-foods';
import { isOldCopy, toOffFood, type LookupAnswer, type OffFood, type OffFoodRow } from '@/domain/off-food';
import { DiaryProvider } from '@/features/diary/diary-context';
import { FoodsProvider } from '@/features/foods/foods-context';
import { LiveProductScreen } from '@/features/foods/live-product-screen';
import type { Decoder } from '@/features/scan/decoder';
import { ScanScreen } from '@/features/scan/scan-screen';
import { OwnFoodScreen } from '@/features/own-foods/own-food-screen';
import { lt } from '@/i18n/lt';
import { fakeDiary, recentFood } from '@/test-utils/fake-diary';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';

const CODE = '5901234123457';
const ID = '33333333-3333-4333-8333-333333333333';
const offRow = (over: Partial<OffFoodRow> = {}): OffFoodRow => ({
  id: ID, barcode: CODE, name: 'Makaronai Barilla', brand: 'Barilla', serving_g: null, kcal_per100: 359, protein_g_per100: 13, fat_g_per100: 2, carbs_g_per100: 70,
  fiber_g_per100: 3, sugar_g_per100: 3, sat_fat_g_per100: 0.5, salt_g_per100: 0.01, value_marks: {}, license: 'ODbL 1.0', source_url: `https://world.openfoodfacts.org/product/${CODE}`,
  source_version: 'api 3.6; product 1004', imported_at: '2026-12-10T08:00:00Z', ...over,
});
const food = (over: Partial<OffFoodRow> = {}, state: { stale?: boolean; refresh?: string | null } = {}): OffFood => toOffFood(offRow(over), state);

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const button = (name: string) => screen.queryByRole('button', { name }) ?? screen.getByRole('button', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const press = async (name: string) => { await fireEvent.press(button(name)); await settle(); };

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-16T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

// ---------------------------------------------------------------------------------------------------------------------
// The scanner: own products first, then Open Food Facts

const decoder: Decoder = { ready: jest.fn(async () => undefined), decodeFrame: jest.fn(async () => []), decodeBlob: jest.fn(async () => []) };
const fakeOwn = (): OwnFoodsApi =>
  ({ list: jest.fn(async () => []), search: jest.fn(async () => []), get: jest.fn(async () => null), findByBarcode: jest.fn(async () => null), setBarcode: jest.fn(), create: jest.fn(), update: jest.fn(), setDeleted: jest.fn() }) as unknown as OwnFoodsApi;
const fakeOff = (answer: LookupAnswer | Error | (() => Promise<LookupAnswer>)): OffApi => ({
  lookup: jest.fn(async () => {
    if (answer instanceof Error) throw answer;
    return typeof answer === 'function' ? answer() : answer;
  }),
  get: jest.fn(async () => null),
});
async function scan(off: OffApi, own = fakeOwn()) {
  await render(<><ScanScreen api={own} off={off} decoder={decoder} Camera={() => null} /><Confirmation /></>);
  await settle();
  await fireEvent.changeText(screen.getByLabelText(lt.scan.manualLabel), CODE);
  await press(lt.scan.manualButton);
  await settle();
  return own;
}

describe('scanner: Open Food Facts after the own products', () => {
  it('a code that is among the own products never asks Open Food Facts (own has priority)', async () => {
    const own = fakeOwn();
    (own.findByBarcode as jest.Mock).mockResolvedValue({ id: 'x', name: 'Mano', source: 'own', per100: {}, own: {} });
    const off = fakeOff({ status: 'not_found' });
    await scan(off, own);
    expect(off.lookup).not.toHaveBeenCalled();
    expect(screen.getByText(lt.scan.foundTitle)).toBeTruthy();
  });
  it('found: goes on to the product page with day, meal and the way "kodas" (grams field is there)', async () => {
    setParams({ valgis: 'pietus', diena: '2026-12-15' });
    const off = fakeOff({ status: 'found', food: food(), from: 'off', stale: false, refresh: null });
    await scan(off);
    expect(off.lookup).toHaveBeenCalledWith(CODE);
    expect(router.replace).toHaveBeenCalledWith({ pathname: `/produktas/${ID}`, params: { valgis: 'pietus', diena: '2026-12-15', budas: 'kodas' } });
  });
  it('while asking: a loading state with its own text', async () => {
    let done!: (a: LookupAnswer) => void;
    const off = fakeOff(() => new Promise<LookupAnswer>((r) => { done = r; }));
    await scan(off);
    expect(screen.getByText(lt.scan.lookingUp)).toBeTruthy();
    await act(async () => done({ status: 'not_found' }));
    expect(screen.getByText(lt.scan.notFoundAllTitle)).toBeTruthy();
  });
  it('not found: its own text; label or hand with the same code, day and meal', async () => {
    setParams({ valgis: 'pietus' });
    await scan(fakeOff({ status: 'not_found' }));
    expect(screen.getByText(lt.scan.notFoundAllTitle)).toBeTruthy();
    expect(screen.queryByText(lt.scan.offDownTitle)).toBeNull(); // "not found" is not "Open Food Facts is down"
    await press(lt.scan.labelButton);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/mano-produktas', params: { kodas: CODE, nuo: 'etikete', valgis: 'pietus' } });
  });
  it('a drink: only the name and the maker go on, never a number, and the reason is written', async () => {
    await scan(fakeOff({ status: 'needs_label', why: 'liquid', name: 'Kola', brand: 'Coca-Cola' }));
    expect(screen.getByText(lt.scan.needsLabelTitle)).toBeTruthy();
    expect(screen.getByText(lt.scan.needsLabelLiquid)).toBeTruthy();
    expect(screen.queryByText(/kcal/)).toBeNull();
    await press(lt.scan.handButton);
    const call = (router.replace as jest.Mock).mock.calls[0][0];
    expect(call).toEqual({ pathname: '/mano-produktas', params: { kodas: CODE, nuo: 'ranka', vardas: 'Kola', gamintojas: 'Coca-Cola' } });
    expect(JSON.stringify(call)).not.toMatch(/kcal|protein|per100/i);
  });
  it.each([
    ['no_values', { status: 'no_values', name: 'Sriuba', brand: null } as LookupAnswer, lt.scan.noValuesTitle],
    ['conflict', { status: 'conflict', name: 'Sriuba', brand: null } as LookupAnswer, lt.scan.conflictTitle],
    ['bad_reply', { status: 'bad_reply' } as LookupAnswer, lt.scan.badReplyTitle],
    ['not_configured', { status: 'not_configured' } as LookupAnswer, lt.scan.notConfiguredTitle],
    ['off_unavailable', { status: 'off_unavailable', reason: 'timeout' } as LookupAnswer, lt.scan.offDownTitle],
    ['rate_limited', { status: 'rate_limited', scope: 'global', retryAfter: 12 } as LookupAnswer, lt.scan.limitTitle],
  ])('%s has its own text and the way to add by hand stays', async (_n, answer, title) => {
    await scan(fakeOff(answer));
    expect(screen.getByText(title)).toBeTruthy();
    expect(button(lt.scan.handButton)).toBeTruthy();
    expect(button(lt.scan.labelButton)).toBeTruthy();
    expect(button(lt.scan.addToExisting)).toBeTruthy();
  });
  it('the limit says how long to wait and "Bandyti dar kartą" asks again', async () => {
    const off = fakeOff({ status: 'rate_limited', scope: 'user', retryAfter: 12 });
    (off.lookup as jest.Mock).mockResolvedValueOnce({ status: 'rate_limited', scope: 'user', retryAfter: 12 }).mockResolvedValueOnce({ status: 'not_found' });
    await scan(off);
    expect(screen.getByText(lt.scan.limitHint(12))).toBeTruthy();
    await press(lt.scan.retry);
    expect(off.lookup).toHaveBeenCalledTimes(2);
    expect(screen.getByText(lt.scan.notFoundAllTitle)).toBeTruthy();
  });
  it('no connection is not "not found": retry, and adding by hand is still possible', async () => {
    const off = fakeOff(new OffError('offline'));
    await scan(off);
    expect(screen.getByText(lt.scan.offlineTitle)).toBeTruthy();
    expect(screen.queryByText(lt.scan.notFoundAllTitle)).toBeNull();
    expect(button(lt.scan.handButton)).toBeTruthy();
  });
  it('without Open Food Facts in the app the old own-products-only card is shown', async () => {
    await render(<ScanScreen api={fakeOwn()} decoder={decoder} Camera={() => null} />);
    await settle();
    await fireEvent.changeText(screen.getByLabelText(lt.scan.manualLabel), CODE);
    await press(lt.scan.manualButton);
    expect(screen.getByText(lt.scan.notFoundTitle)).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The product page of an Open Food Facts product

const foodsApi = (f: OffFood): FoodsApi => ({ search: jest.fn(async () => []), get: jest.fn(async () => f) });
async function openProduct(f: OffFood, params: Record<string, string> = {}) {
  setParams({ id: f.id, ...params });
  const diary = fakeDiary();
  await render(<><LiveProductScreen api={foodsApi(f)} diary={diary.api} /><Confirmation /></>);
  await settle();
  return diary;
}

describe('product page: Open Food Facts', () => {
  it('shows the source, the date, the licence, the link and the barcode; the status is "Įvertinta", never "Patikrinta"', async () => {
    await openProduct(food());
    expect(screen.getAllByText(lt.off.tag).length).toBeGreaterThan(0);
    expect(screen.getByText(lt.off.takenOn('2026-12-10'))).toBeTruthy();
    expect(screen.getByText(lt.off.license)).toBeTruthy();
    expect(screen.getByText(lt.off.estimated)).toBeTruthy();
    expect(screen.getByText(lt.off.barcodeLine('5 901234 123457'))).toBeTruthy();
    expect(button(lt.off.sourceLink)).toBeTruthy();
    expect(screen.getByText(lt.status.estimated)).toBeTruthy();
    expect(screen.queryByText(lt.status.verified)).toBeNull();
  });
  it('a translated name: the page title is the translation, with the mark, the original and a note in the source card; the label flow gets the shown name', async () => {
    await openProduct(food({ name: 'Whole milk 3.5% fat UHT', name_lt_auto: 'Nenugriebtas UHT pienas, 3,5 % riebumo' }), { valgis: 'pietus' });
    expect(screen.getByRole('heading', { name: 'Nenugriebtas UHT pienas, 3,5 % riebumo, išversta automatiškai, originalas Whole milk 3.5% fat UHT' })).toBeTruthy();
    expect(screen.getByText(lt.off.translatedTag)).toBeTruthy();
    expect(screen.getByText(lt.off.originalLine('Whole milk 3.5% fat UHT'))).toBeTruthy();
    expect(screen.getByTestId('off-translated-note')).toBeTruthy();
    await press(lt.off.wrongButton);
    expect((router.push as jest.Mock).mock.calls[0][0].params.vardas).toBe('Nenugriebtas UHT pienas, 3,5 % riebumo');
  });
  it.each([['equal to the name', 'makaronai barilla'], ['empty', null], ['blank', '  '], ['missing', undefined]])('name_lt_auto %s: no mark, no original, the name as it is', async (_n, v) => {
    await openProduct(food({ name_lt_auto: v as string | null }));
    expect(screen.getByRole('heading', { name: 'Makaronai Barilla' })).toBeTruthy();
    expect(screen.queryByText(lt.off.translatedTag)).toBeNull();
    expect(screen.queryByText(/Originalas/)).toBeNull();
    expect(screen.queryByTestId('off-translated-note')).toBeNull();
  });
  it('marks stay next to the numbers, and derived ones say where they come from', async () => {
    await openProduct(food({ kcal_per100: 239.8, salt_g_per100: 0.25, fat_g_per100: 0.1, value_marks: { fat: '<', kcal: 'from_kj', kcal_qualifier: '~', salt: 'from_sodium' } }));
    expect(screen.getByText('< 0,1 g')).toBeTruthy();
    expect(screen.getByText('~240 kcal')).toBeTruthy();
    expect(screen.getByText(lt.off.fromKj)).toBeTruthy();
    expect(screen.getByText(lt.off.fromSodium)).toBeTruthy();
  });
  it('an unknown value is written out, never 0', async () => {
    await openProduct(food({ fiber_g_per100: null }));
    expect(screen.getByText(lt.common.unknown)).toBeTruthy();
  });
  it('an old copy says it is old, with its date and why it was not refreshed', async () => {
    await openProduct(food({}, { stale: true, refresh: 'off_unavailable' }));
    expect(screen.getByText(lt.off.stale('2026-12-10') + ' ' + lt.off.staleReason.off_unavailable)).toBeTruthy();
  });
  it('numbers that do not fit together get the warning (kcal against macros)', async () => {
    await openProduct(food({ kcal_per100: 900 }));
    expect(screen.getByText(lt.own.warn.title)).toBeTruthy();
  });
  it('"Vertės neteisingos": only the name, the maker and the code go to the label flow, with day and meal', async () => {
    await openProduct(food(), { valgis: 'pietus', diena: '2026-12-15' });
    await press(lt.off.wrongButton);
    const call = (router.push as jest.Mock).mock.calls[0][0];
    expect(call).toEqual({ pathname: '/mano-produktas', params: { kodas: CODE, nuo: 'etikete', vardas: 'Makaronai Barilla', gamintojas: 'Barilla', valgis: 'pietus', diena: '2026-12-15' } });
    expect(JSON.stringify(call)).not.toMatch(/359|kcal/);
  });
  it('logging sends off_food_id and grams only, status "Įvertinta", method barcode, and asks no shared portions', async () => {
    const diary = await openProduct(food(), { budas: 'kodas', valgis: 'pietus' });
    await fireEvent.changeText(screen.getByLabelText(lt.live.formGramsLabel), '120');
    await press(lt.live.formSubmit);
    expect(diary.api.portions).not.toHaveBeenCalled();
    expect(diary.api.logMeal).toHaveBeenCalledTimes(1);
    const req = diary.api.logMeal.mock.calls[0][0];
    expect(req.method).toBe('barcode');
    expect(req.meal).toBe('pietus');
    expect(req.items).toEqual([{ clientId: expect.any(String), offFoodId: ID, grams: 120, confidence: 'estimated' }]);
    expect(JSON.stringify(req.items)).not.toMatch(/kcal|protein|referenceFoodId|foodId"/);
  });
  it('pressing again after a lost answer reuses the same client id (one entry)', async () => {
    const diary = await openProduct(food());
    diary.api.logMeal.mockRejectedValueOnce(new (jest.requireActual('@/data/diary').DiaryError)('offline'));
    await fireEvent.changeText(screen.getByLabelText(lt.live.formGramsLabel), '50');
    await press(lt.live.formSubmit);
    await press(lt.states.retry);
    const ids = diary.api.logMeal.mock.calls.map((c) => (c[0].items[0] as { clientId: string }).clientId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });
  it('a missing product: the usual "not found" state', async () => {
    setParams({ id: ID });
    await render(<LiveProductScreen api={{ search: jest.fn(), get: jest.fn(async () => null) }} diary={fakeDiary().api} />);
    await settle();
    expect(screen.getByText(lt.product.notFoundTitle)).toBeTruthy();
  });
});

describe('an old copy: scan -> product page', () => {
  const OLD = { imported_at: '2026-10-01T08:00:00Z' }; // more than 30 days before the (faked) 2026-12-16

  it('the whole way: the scanner finds an old copy, the page reads the product again by id and still warns, with the reason', async () => {
    setParams({ valgis: 'pietus' });
    const answer = parseLookupFor(food(OLD, { stale: true, refresh: 'off_unavailable' }), true, 'off_unavailable');
    await scan(fakeOff(answer));
    const [call] = (router.replace as jest.Mock).mock.calls.find((c) => String(c[0].pathname).startsWith('/produktas/')) as [{ pathname: string; params: Record<string, string> }];
    expect(call.params).toEqual({ valgis: 'pietus', budas: 'kodas', senas: 'off_unavailable' });
    // the product page: its own read of the stored row carries no state from the function
    jest.clearAllMocks();
    await openProduct(toOffFood(offRow(OLD)), call.params);
    expect(screen.getByText(lt.off.stale('2026-10-01') + ' ' + lt.off.staleReason.off_unavailable)).toBeTruthy();
    expect(screen.getByText(lt.off.takenOn('2026-10-01'))).toBeTruthy();
  });
  it('an old copy opened without the reason (the recent list) says it is old, and does not claim a failed refresh', async () => {
    await openProduct(toOffFood(offRow(OLD)));
    expect(screen.getByText(lt.off.oldCopy('2026-10-01'))).toBeTruthy();
    expect(screen.queryByText(new RegExp(lt.off.stale('2026-10-01').slice(0, 20)))).toBeNull();
  });
  it('a young copy shows no warning; a reason in the link of a young copy, or an unknown reason, is ignored', async () => {
    await openProduct(toOffFood(offRow()), { senas: 'off_unavailable' });
    expect(screen.queryByText(/Ši kopija|Open Food Facts dabar/)).toBeNull();
  });
  it('an unknown reason in the link is not shown as text', async () => {
    await openProduct(toOffFood(offRow(OLD)), { senas: '<b>x</b>' });
    expect(screen.queryByText(/<b>/)).toBeNull();
    expect(screen.getByText(lt.off.oldCopy('2026-10-01'))).toBeTruthy();
  });
  it('the age is counted from the date: 29 days is young, 31 days is old', () => {
    const now = Date.parse('2026-12-16T10:00:00Z');
    expect(isOldCopy('2026-11-17T10:00:01Z', now)).toBe(false);
    expect(isOldCopy('2026-11-15T10:00:00Z', now)).toBe(true);
    expect(isOldCopy('rubbish', now)).toBe(true);
  });
});

function parseLookupFor(f: OffFood, stale: boolean, refresh: string | null): LookupAnswer {
  return { status: 'found', food: f, from: 'cache', stale, refresh };
}

// ---------------------------------------------------------------------------------------------------------------------
// The own-product form: name, maker and code come in advance, numbers never

describe('own product from an Open Food Facts product', () => {
  it('name and maker are in the form; the numbers are empty; the code is saved with the product', async () => {
    setParams({ nuo: 'ranka', kodas: CODE, vardas: 'Kola', gamintojas: 'Coca-Cola' });
    const api = { list: jest.fn(async () => []), get: jest.fn(async () => null), create: jest.fn(), update: jest.fn() } as unknown as OwnFoodsApi;
    await render(<OwnFoodScreen api={api} diary={fakeDiary().api} photo={null} />);
    await settle();
    expect(screen.getByLabelText(lt.own.name).props.value).toBe('Kola');
    expect(screen.getByLabelText(lt.own.fields.kcal).props.value).toBe('');
    expect(screen.getByText(new RegExp(lt.scan.prefillHint.slice(0, 20)))).toBeTruthy();
  });
  it('a long or odd name is cut and cleaned', async () => {
    setParams({ nuo: 'ranka', kodas: CODE, vardas: 'A\u0007' + 'b'.repeat(400) });
    const api = { list: jest.fn(async () => []), get: jest.fn(async () => null), create: jest.fn(), update: jest.fn() } as unknown as OwnFoodsApi;
    await render(<OwnFoodScreen api={api} diary={fakeDiary().api} photo={null} />);
    await settle();
    const v = screen.getByLabelText(lt.own.name).props.value as string;
    expect(v.length).toBeLessThanOrEqual(200);
    expect(v).not.toContain('\u0007');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The recent / frequent list


describe('recent and frequent: Open Food Facts products', () => {
  const run = async (lastGrams: number | null = 80) => {
    const diary = fakeDiary([], { recent: [recentFood({ kind: 'off', productId: ID, name: 'Makaronai Barilla', lastGrams })], frequent: [recentFood({ kind: 'off', productId: ID, name: 'Makaronai Barilla', lastGrams })] });
    const own = fakeOwn();
    const api: FoodsApi = { search: jest.fn(async () => []), get: jest.fn(async () => null), own, off: fakeOff({ status: 'not_found' }) };
    await render(<FoodsProvider api={api}><DiaryProvider api={diary.api}><LogScreen /><Confirmation /></DiaryProvider></FoodsProvider>);
    await settle();
    return diary;
  };
  it('shows the product with the Open Food Facts tag', async () => {
    await run();
    expect(screen.getByText('Makaronai Barilla')).toBeTruthy();
    expect(screen.getByText(lt.off.tag)).toBeTruthy();
  });
  it('"+" logs the last grams as off_food_id with the status "Įvertinta", and asks no shared portions', async () => {
    setParams({ valgis: 'pietus' });
    const diary = await run();
    await fireEvent.press(screen.getByLabelText(new RegExp('^' + lt.live.rowAdd('Makaronai Barilla', '80 g', lt.meals.pietus, '').slice(0, 30))));
    await settle();
    expect(diary.api.portions).not.toHaveBeenCalled();
    const req = diary.api.logMeal.mock.calls[0][0];
    expect(req.items).toEqual([{ clientId: expect.any(String), offFoodId: ID, grams: 80, confidence: 'estimated' }]);
  });
  it('without a known amount the product page opens instead', async () => {
    await run(null);
    await fireEvent.press(screen.getByLabelText(lt.live.rowAddOpensForm('Makaronai Barilla')));
    await settle();
    expect(router.push).toHaveBeenCalledWith(expect.objectContaining({ pathname: `/produktas/${ID}` }));
  });
});
