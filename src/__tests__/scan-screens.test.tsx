import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { OwnFoodsError, type OwnFoodsApi } from '@/data/own-foods';
import { toOwnFood, type OwnFood, type OwnFoodRow } from '@/domain/own-food';
import type { CameraProps, CameraStatus } from '@/features/scan/camera-view';
import type { Decoder } from '@/features/scan/decoder';
import { ScanPanel, type GoodCode } from '@/features/scan/scan-panel';
import { ScanScreen } from '@/features/scan/scan-screen';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';

const CODE = '5901234123457';
const INTERNAL = '2112345678900';
const row = (over: Partial<OwnFoodRow> = {}): OwnFoodRow => ({
  id: '22222222-2222-4222-8222-222222222222', name: 'Mano jogurtas', brand: null, barcode: CODE, verification: 'unverified', value_origin: 'manual', form: null, label_checked_at: null,
  kcal_per100: 60, protein_g_per100: 4, fat_g_per100: 3, carbs_g_per100: 5, fiber_g_per100: null, sugar_g_per100: 4, sat_fat_g_per100: 2, salt_g_per100: 0.1, extra_nutrients: {}, deleted_at: null, ...over,
});

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const button = (name: string) => screen.queryByRole('button', { name }) ?? screen.getByRole('button', { name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
const press = async (name: string) => { await fireEvent.press(button(name)); await settle(); };

// A camera that only reports what the test tells it to.
let cam: CameraProps | null = null;
const FakeCamera = (props: CameraProps) => { cam = props; return null; };
const status = (s: CameraStatus, torch = false) => act(async () => { cam?.onStatus(s, { torch }); });
const frame = (text: string) => act(async () => { cam?.onText(text); });
const change = async (label: string, text: string) => { await fireEvent.changeText(screen.getByLabelText(label), text); };

const decoder = (over: Partial<Decoder> = {}): Decoder => ({ ready: jest.fn(async () => undefined), decodeFrame: jest.fn(async () => []), decodeBlob: jest.fn(async () => []), ...over });

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-16T10:00:00Z') });
  cam = null;
});
afterEach(() => jest.useRealTimers());

describe('ScanPanel', () => {
  const setup = async (d = decoder()) => {
    const onCode = jest.fn<void, [GoodCode]>();
    await render(<ScanPanel decoder={d} onCode={onCode} Camera={FakeCamera} />);
    return { onCode, d };
  };

  it('a code is accepted when the camera has read the same text twice in a row, not after one reading', async () => {
    const { onCode } = await setup();
    await status('live');
    await frame(CODE);
    expect(onCode).not.toHaveBeenCalled();
    await frame(CODE);
    expect(onCode).toHaveBeenCalledWith(expect.objectContaining({ code: CODE, format: 'ean13', kind: 'product' }));
    await frame(CODE);
    expect(onCode).toHaveBeenCalledTimes(1); // told once
  });
  it('a misread frame (wrong check digit) is never passed on', async () => {
    const { onCode } = await setup();
    await status('live');
    await frame('5901234123458');
    await frame('5901234123458');
    expect(onCode).not.toHaveBeenCalled();
  });
  it('typed digits: each mistake has its own message, and nothing is passed on', async () => {
    const { onCode } = await setup();
    const type = async (t: string) => { await change(lt.scan.manualLabel, t); await press(lt.scan.manualButton); };
    await type('');
    expect(screen.getByText('⚠ ' + lt.scan.problem.empty)).toBeTruthy();
    await type('12x');
    expect(screen.getByText('⚠ ' + lt.scan.problem.notDigits)).toBeTruthy();
    await type('12345');
    expect(screen.getByText('⚠ ' + lt.scan.problem.length)).toBeTruthy();
    await type('5901234123458');
    expect(screen.getByText('⚠ ' + lt.scan.problem.checkDigit)).toBeTruthy();
    expect(onCode).not.toHaveBeenCalled();
    await type(' 5901234 123457 ');
    expect(onCode).toHaveBeenCalledWith(expect.objectContaining({ code: CODE }));
  });
  it('an in-store code is explained and not passed on (typed or filmed)', async () => {
    const { onCode } = await setup();
    await change(lt.scan.manualLabel, INTERNAL);
    await press(lt.scan.manualButton);
    expect(screen.getByText('⚠ ' + lt.scan.internalTitle)).toBeTruthy();
    expect(onCode).not.toHaveBeenCalled();
  });
  it('a UPC-A code is passed on stored as 13 digits, with its format kept', async () => {
    const { onCode } = await setup();
    await change(lt.scan.manualLabel, '036000291452');
    await press(lt.scan.manualButton);
    expect(onCode).toHaveBeenCalledWith(expect.objectContaining({ code: '0036000291452', format: 'upca' }));
  });
  it('camera refused or missing: its own explanation, and typing is still there; "denied" can be retried', async () => {
    await setup();
    await status('denied');
    expect(screen.getByText(lt.scan.deniedTitle)).toBeTruthy();
    expect(screen.getByLabelText(lt.scan.manualLabel)).toBeTruthy();
    const before = cam;
    await press(lt.scan.cameraRetry);
    expect(cam?.attempt).toBe((before?.attempt ?? 0) + 1);
    await status('unavailable');
    expect(screen.getByText(lt.scan.unavailableTitle)).toBeTruthy();
    expect(screen.queryByText(lt.scan.cameraRetry)).toBeNull();
  });
  it('the reader did not load: its own message with "Bandyti vėl" (not a camera that seems to scan), typing still there', async () => {
    await setup();
    await status('failed');
    expect(screen.getByText(lt.scan.readerFailedTitle)).toBeTruthy();
    expect(screen.getByLabelText(lt.scan.manualLabel)).toBeTruthy();
    const before = cam?.attempt ?? 0;
    await press(lt.scan.cameraRetryShort);
    expect(cam?.attempt).toBe(before + 1);
    expect(screen.queryByText(lt.scan.readerFailedTitle)).toBeNull();
  });
  it('the phone stopped the camera for good: it says so and "Bandyti vėl" starts it again', async () => {
    await setup();
    await status('live');
    await status('stopped');
    expect(screen.getByText(lt.scan.stoppedTitle)).toBeTruthy();
    const before = cam?.attempt ?? 0;
    await press(lt.scan.cameraRetryShort);
    expect(cam?.attempt).toBe(before + 1);
  });
  it('after 8 seconds without a code the screen suggests what helps; the torch button only where the phone has one', async () => {
    await setup();
    await status('live', true);
    expect(screen.getByText(lt.scan.cameraHint)).toBeTruthy();
    expect(screen.getByText(lt.scan.torchOn)).toBeTruthy();
    await act(async () => { await jest.advanceTimersByTimeAsync(8100); });
    expect(screen.getByText(lt.scan.slowHint)).toBeTruthy();
    await press(lt.scan.torchOn);
    expect(cam?.torch).toBe(true);
    await status('live', false);
    expect(screen.queryByText(lt.scan.torchOff)).toBeNull();
  });
});

describe('ScanScreen', () => {
  const fakeOwn = (over: Partial<OwnFoodsApi> = {}): OwnFoodsApi =>
    ({
      list: jest.fn(async () => [toOwnFood(row({ barcode: null }))]),
      search: jest.fn(async () => []),
      get: jest.fn(async () => null),
      findByBarcode: jest.fn(async (_c: string) => null as OwnFood | null),
      setBarcode: jest.fn(async (_id: string, code: string | null) => toOwnFood(row({ barcode: code }))),
      create: jest.fn(),
      update: jest.fn(),
      setDeleted: jest.fn(),
      ...over,
    }) as unknown as OwnFoodsApi;
  const open = async (api: OwnFoodsApi) => {
    await render(<><ScanScreen api={api} decoder={decoder()} Camera={FakeCamera} /><Confirmation /></>);
    await settle();
  };
  const scan = async () => {
    await change(lt.scan.manualLabel, CODE);
    await press(lt.scan.manualButton);
  };

  it('found among the person\'s own products: shown with the code, and the way on carries day and meal and marks it as scanned', async () => {
    setParams({ valgis: 'pietus', diena: '2026-12-15' });
    const api = fakeOwn({ findByBarcode: jest.fn(async () => toOwnFood(row())) });
    await open(api);
    await scan();
    expect(api.findByBarcode).toHaveBeenCalledWith(CODE);
    expect(screen.getByText(lt.scan.foundTitle)).toBeTruthy();
    expect(screen.getByText('5 901234 123457')).toBeTruthy();
    await press(lt.scan.open);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/produktas/22222222-2222-4222-8222-222222222222', params: { valgis: 'pietus', diena: '2026-12-15', budas: 'kodas' } });
  });
  it('not found: two ways on, and "new product" carries the code', async () => {
    const api = fakeOwn();
    await open(api);
    await scan();
    expect(screen.getByText(lt.scan.notFoundTitle)).toBeTruthy();
    await press(lt.scan.newWithCode);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/mano-produktas', params: { kodas: CODE } });
  });
  it('not found: day and meal go on to the new product form', async () => {
    setParams({ valgis: 'pietus', diena: '2026-12-15' });
    await open(fakeOwn());
    await scan();
    await press(lt.scan.newWithCode);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/mano-produktas', params: { kodas: CODE, valgis: 'pietus', diena: '2026-12-15' } });
  });
  it('a lost connection is NOT "not found": the code stays and can be tried again', async () => {
    const find = jest.fn().mockRejectedValueOnce(new OwnFoodsError('offline')).mockResolvedValueOnce(toOwnFood(row()));
    await open(fakeOwn({ findByBarcode: find }));
    await scan();
    expect(screen.getByText(lt.scan.offlineTitle)).toBeTruthy();
    expect(screen.queryByText(lt.scan.notFoundTitle)).toBeNull();
    expect(screen.getByText('5 901234 123457')).toBeTruthy();
    await press(lt.scan.retry);
    expect(screen.getByText(lt.scan.foundTitle)).toBeTruthy();
  });
  it('"Pridėti esamam produktui": choose a product, the code is saved on it, a confirmation is shown', async () => {
    const api = fakeOwn();
    await open(api);
    await scan();
    await press(lt.scan.addToExisting);
    expect(screen.getByText(lt.scan.pickTitle)).toBeTruthy();
    await fireEvent.press(screen.getByText('Mano jogurtas'));
    await settle();
    expect(api.setBarcode).toHaveBeenCalledWith('22222222-2222-4222-8222-222222222222', CODE);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/produktas/22222222-2222-4222-8222-222222222222', params: { budas: 'kodas' } });
    expect(screen.getByText('✓ ' + lt.scan.attached('Mano jogurtas'))).toBeTruthy();
  });
  it('"Pridėti esamam produktui" keeps day and meal for the entry form', async () => {
    setParams({ valgis: 'pietus', diena: '2026-12-15' });
    await open(fakeOwn());
    await scan();
    await press(lt.scan.addToExisting);
    await fireEvent.press(screen.getByText('Mano jogurtas'));
    await settle();
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/produktas/22222222-2222-4222-8222-222222222222', params: { valgis: 'pietus', diena: '2026-12-15', budas: 'kodas' } });
  });
  it('a product that already has ANOTHER code: old and new are shown, nothing is written until the person confirms', async () => {
    const other = toOwnFood(row({ barcode: '4006381333931' }));
    const api = fakeOwn({ list: jest.fn(async () => [other]), get: jest.fn(async () => other) });
    await open(api);
    await scan();
    await press(lt.scan.addToExisting);
    await fireEvent.press(screen.getByText('Mano jogurtas'));
    await settle();
    expect(screen.getByText('⚠ ' + lt.scan.replaceTitle('Mano jogurtas'))).toBeTruthy();
    expect(screen.getByText(lt.scan.replaceOld('4 006381 333931'))).toBeTruthy();
    expect(screen.getByText(lt.scan.replaceNew('5 901234 123457'))).toBeTruthy();
    expect(api.setBarcode).not.toHaveBeenCalled();
    await press(lt.scan.replaceConfirm);
    expect(api.setBarcode).toHaveBeenCalledWith('22222222-2222-4222-8222-222222222222', CODE);
  });
  it('"Palikti seną kodą" changes nothing and goes back to the product', async () => {
    setParams({ produktui: '22222222-2222-4222-8222-222222222222' });
    const other = toOwnFood(row({ barcode: '4006381333931' }));
    const api = fakeOwn({ get: jest.fn(async () => other) });
    await open(api);
    await scan();
    await press(lt.scan.replaceKeep);
    expect(api.setBarcode).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/produktas/22222222-2222-4222-8222-222222222222', params: {} });
  });
  it('with produktui=<id> the code goes straight onto that product', async () => {
    setParams({ produktui: '22222222-2222-4222-8222-222222222222' });
    const api = fakeOwn();
    await open(api);
    await scan();
    expect(api.setBarcode).toHaveBeenCalledWith('22222222-2222-4222-8222-222222222222', CODE);
    expect(api.findByBarcode).not.toHaveBeenCalled();
  });
  it('a code another product has: that product is named, nothing is moved, and it can be opened', async () => {
    setParams({ produktui: '22222222-2222-4222-8222-222222222222' });
    const holder = toOwnFood(row({ id: '33333333-3333-4333-8333-333333333333', name: 'Kitas produktas' }));
    const api = fakeOwn({ setBarcode: jest.fn().mockRejectedValue(new OwnFoodsError('barcode-taken', holder)) });
    await open(api);
    await scan();
    expect(screen.getByText('⚠ ' + lt.scan.taken('Kitas produktas'))).toBeTruthy();
    await press(lt.scan.openHolder);
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/produktas/33333333-3333-4333-8333-333333333333' });
    expect(router.replace).toHaveBeenCalledTimes(1);
  });
  it('a failed save can be tried again', async () => {
    setParams({ produktui: '22222222-2222-4222-8222-222222222222' });
    const set = jest.fn().mockRejectedValueOnce(new OwnFoodsError('failed')).mockResolvedValueOnce(toOwnFood(row()));
    await open(fakeOwn({ setBarcode: set }));
    await scan();
    expect(screen.getByText(lt.scan.attachFailed)).toBeTruthy();
    await press(lt.scan.retry);
    expect(set).toHaveBeenCalledTimes(2);
  });
});
