import { act, fireEvent, render, screen } from '@testing-library/react-native';

import FoodsScreen from '../../app/(tabs)/produktai';
import ProductScreen from '../../app/produktas/[id]';
import { FoodsError, type FoodsApi } from '@/data/foods';
import { toReferenceFood, type ReferenceFood } from '@/domain/reference-food';
import { FoodsProvider } from '@/features/foods/foods-context';
import { lt } from '@/i18n/lt';

import { resetTestWorld, router, setParams } from '@/test-utils/helpers';

const food = (name: string, over: Record<string, unknown> = {}): ReferenceFood =>
  toReferenceFood({
    id: `id-${name}`, source: 'usda', name, kcal_per100: 165, protein_g_per100: '31.00', fat_g_per100: 3.6,
    carbs_g_per100: 0, fiber_g_per100: null, sugar_g_per100: 0, sat_fat_g_per100: 1, salt_g_per100: 0.185,
    note: null, doubtful: false, source_version: 'SR Legacy 2018-04', ...over,
  });

const CHICKEN = food('Vištienos krūtinėlė, kepta');
const api = (over: Partial<FoodsApi> = {}): FoodsApi => ({ search: jest.fn().mockResolvedValue([CHICKEN]), get: jest.fn().mockResolvedValue(CHICKEN), ...over });
const withApi = (a: FoodsApi, ui: React.ReactElement) => <FoodsProvider api={a}>{ui}</FoodsProvider>;

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

const type = async (text: string) => {
  await fireEvent.changeText(screen.getByLabelText(lt.foods.search.label), text);
};
const pause = () => act(async () => { await jest.advanceTimersByTimeAsync(400); });

describe('Foods screen with real data', () => {
  it('shows a starting view, no sample banner and no fake "new food" button', async () => {
    const a = api();
    await render(withApi(a, <FoodsScreen />));
    expect(screen.getByText(lt.foods.search.startTitle)).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Kiaušinis' })).toBeTruthy();
    expect(screen.queryByText(lt.env.sampleData)).toBeNull();
    expect(screen.queryByText(lt.foods.newFood)).toBeNull();
    expect(a.search).not.toHaveBeenCalled();
  });

  it('searches only after a pause and shows name, kcal and protein per 100 g', async () => {
    const a = api();
    await render(withApi(a, <FoodsScreen />));
    await type('vist');
    await type('vistiena');
    expect(a.search).not.toHaveBeenCalled();
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
    await pause();
    expect(a.search).toHaveBeenCalledTimes(1);
    expect(a.search).toHaveBeenCalledWith('vistiena');
    expect(screen.getByText(CHICKEN.name)).toBeTruthy();
    expect(screen.getByText('100 g: 165 kcal · baltymai 31 g')).toBeTruthy();
    expect(screen.getByText(lt.foods.search.resultCount(1))).toBeTruthy();
  });

  it('an example chip runs a search', async () => {
    const a = api();
    await render(withApi(a, <FoodsScreen />));
    await fireEvent.press(screen.getByRole('radio', { name: 'Duona' }));
    await pause();
    expect(a.search).toHaveBeenCalledWith('Duona');
  });

  it('an older answer never replaces a newer one', async () => {
    let first!: (f: ReferenceFood[]) => void;
    const search = jest.fn((q: string) =>
      q === 'a1' ? new Promise<ReferenceFood[]>((r) => { first = r; }) : Promise.resolve([food('Naujas rezultatas')]),
    );
    await render(withApi(api({ search }), <FoodsScreen />));
    await type('a1');
    await pause();
    await type('a12');
    await pause();
    expect(screen.getByText('Naujas rezultatas')).toBeTruthy();
    await act(async () => first([food('Senas rezultatas')]));
    expect(screen.queryByText('Senas rezultatas')).toBeNull();
    expect(screen.getByText('Naujas rezultatas')).toBeTruthy();
  });

  it('returns to the starting view when the text is cleared, and ignores a late answer', async () => {
    let late!: (f: ReferenceFood[]) => void;
    const search = jest.fn(() => new Promise<ReferenceFood[]>((r) => { late = r; }));
    await render(withApi(api({ search }), <FoodsScreen />));
    await type('abc');
    await pause();
    await fireEvent.press(screen.getByLabelText(lt.foods.search.clear));
    await act(async () => late([food('Vėlyvas')]));
    expect(screen.queryByText('Vėlyvas')).toBeNull();
    expect(screen.getByText(lt.foods.search.startTitle)).toBeTruthy();
  });

  it('shows "not found" for no results', async () => {
    await render(withApi(api({ search: jest.fn().mockResolvedValue([]) }), <FoodsScreen />));
    await type('zzz');
    await pause();
    expect(screen.getByText(lt.foods.search.noneTitle)).toBeTruthy();
  });

  it.each([
    ['offline', lt.foods.search.offlineTitle],
    ['auth', lt.foods.search.authTitle],
    ['failed', lt.foods.search.failedTitle],
  ] as const)('shows a separate state for %s and retries', async (kind, title) => {
    const search = jest.fn().mockRejectedValueOnce(new FoodsError(kind)).mockResolvedValue([CHICKEN]);
    await render(withApi(api({ search }), <FoodsScreen />));
    await type('vist');
    await pause();
    expect(screen.getByText(title)).toBeTruthy();
    if (kind === 'auth') {
      expect(screen.getByText(lt.foods.search.authAction)).toBeTruthy();
      return;
    }
    await fireEvent.press(screen.getByText(lt.states.retry));
    await pause();
    expect(screen.getByText(CHICKEN.name)).toBeTruthy();
  });

  it('opens a product', async () => {
    await render(withApi(api(), <FoodsScreen />));
    await type('vist');
    await pause();
    await fireEvent.press(screen.getByText(CHICKEN.name));
    expect(router.push).toHaveBeenCalledWith(`/produktas/${CHICKEN.id}`);
  });

  it('writes "nežinoma" in the list for an unknown value, not 0', async () => {
    const f = food('Be baltymų', { protein_g_per100: null });
    await render(withApi(api({ search: jest.fn().mockResolvedValue([f]) }), <FoodsScreen />));
    await type('be');
    await pause();
    expect(screen.getByText(`100 g: 165 kcal · baltymai ${lt.common.unknown}`)).toBeTruthy();
  });
});

describe('Product screen with real data', () => {
  const open = async (a: FoodsApi) => {
    setParams({ id: CHICKEN.id });
    await render(withApi(a, <ProductScreen />));
    await act(async () => { await jest.advanceTimersByTimeAsync(0); });
  };

  it('shows all eight values, "be skaidulų", unknown as "nežinoma", the source, and no log button', async () => {
    await open(api());
    expect(screen.getAllByText(CHICKEN.name).length).toBeGreaterThan(0);
    expect(screen.getByText('165 kcal')).toBeTruthy();
    expect(screen.getByText('31 g')).toBeTruthy(); // protein
    expect(screen.getByText('3,6 g')).toBeTruthy(); // fat
    expect(screen.getByText('1 g')).toBeTruthy(); // saturated
    expect(screen.getByText(lt.product.live.withoutFibre)).toBeTruthy();
    expect(screen.getByText(lt.product.live.fiber)).toBeTruthy();
    expect(screen.getAllByText(lt.common.unknown)).toHaveLength(1); // fibre only
    expect(screen.getByText('0,19 g')).toBeTruthy(); // salt
    expect(screen.getByText(lt.product.live.sourceValue('SR Legacy 2018-04'))).toBeTruthy();
    expect(screen.queryByText(lt.product.logToDay)).toBeNull();
    expect(screen.queryByText(lt.env.sampleData)).toBeNull();
  });

  it('shows the note and the doubt warning, but only one text when the note already says the same', async () => {
    const same = food('Sūris', { note: 'Tikslesnės vertės – etiketėje.', doubtful: true });
    await open(api({ get: jest.fn().mockResolvedValue(same) }));
    expect(screen.getByText('Tikslesnės vertės – etiketėje.')).toBeTruthy();
    expect(screen.queryByText(`⚠ ${lt.product.live.doubtful}`)).toBeNull();
  });

  it('shows the doubt warning (new wording) next to a note about something else', async () => {
    const other = food('Sūris', { note: 'JAV produktas.', doubtful: true });
    await open(api({ get: jest.fn().mockResolvedValue(other) }));
    expect(screen.getByText('JAV produktas.')).toBeTruthy();
    expect(screen.getByText('⚠ Jūsų produkto vertės gali skirtis. Tikslesnės – etiketėje.')).toBeTruthy();
  });

  it('writes saturated fat in full', async () => {
    await open(api());
    expect(screen.getByText('iš jų sočiosios riebalų rūgštys')).toBeTruthy();
    expect(screen.queryByText('iš jų sotieji')).toBeNull();
  });

  it('shows not found, loading, no internet, expired login and error separately', async () => {
    await open(api({ get: jest.fn().mockResolvedValue(null) }));
    expect(screen.getByText(lt.product.notFoundTitle)).toBeTruthy();
  });

  it.each([
    ['offline', lt.product.live.offlineTitle],
    ['auth', lt.product.live.authTitle],
    ['failed', lt.product.live.failedTitle],
  ] as const)('product %s state', async (kind, title) => {
    await open(api({ get: jest.fn().mockRejectedValue(new FoodsError(kind)) }));
    expect(screen.getByText(title)).toBeTruthy();
  });

  it('shows loading first', async () => {
    setParams({ id: CHICKEN.id });
    await render(withApi(api({ get: jest.fn(() => new Promise(() => {})) }), <ProductScreen />));
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
  });
});

describe('Product route in the live app', () => {
  it('a made-up id (from the screens that still show fictional data) opens the sketch product with its banner', async () => {
    setParams({ id: 'obuolys' });
    const a = api();
    await render(withApi(a, <ProductScreen />));
    expect(a.get).not.toHaveBeenCalled();
    expect(screen.getByText(lt.env.sampleData)).toBeTruthy();
  });
  it('a diary entry opens the sketch product too', async () => {
    setParams({ id: CHICKEN.id, irasas: 'x' });
    const a = api();
    await render(withApi(a, <ProductScreen />));
    expect(a.get).not.toHaveBeenCalled();
  });
});
