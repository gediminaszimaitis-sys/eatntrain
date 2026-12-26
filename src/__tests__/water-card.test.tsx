import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { MeasurementsError } from '@/data/measurements';
import { getWaterPortion, setWaterPortion } from '@/features/diary/water-portion';
import { WaterCard } from '@/features/diary/water-card';
import { AccountProvider } from '@/features/profile/account-context';
import { lt } from '@/i18n/lt';
import { fakeMeasurements, measurement } from '@/test-utils/fake-measurements';
import { Confirmation, resetTestWorld } from '@/test-utils/helpers';

const TODAY = '2026-12-24';
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const accountWith = (measurements: ReturnType<typeof fakeMeasurements>['api']) => ({
  targets: { forDay: jest.fn(), save: jest.fn(), saveCalculated: jest.fn() }, usage: { month: jest.fn() }, export: { build: jest.fn() }, goals: { load: jest.fn(), saveProfile: jest.fn(), saveWeight: jest.fn() }, measurements, healthKeys: { address: '', active: jest.fn(), create: jest.fn(), revoke: jest.fn() },
});
const ui = (m: ReturnType<typeof fakeMeasurements>, props: { date?: string; targetMl?: number | null | undefined } = {}) => (
  <AccountProvider apis={accountWith(m.api)}>
    <WaterCard date={props.date ?? TODAY} today={TODAY} targetMl={'targetMl' in props ? props.targetMl : 2000} />
    <Confirmation />
  </AccountProvider>
);
const ok = (t: string) => `✓ ${t}`;
const warn = (t: string) => `⚠ ${t}`;
const addButton = (ml = 250) => screen.getByRole('button', { name: lt.water.addAria(ml) });

describe('Diena: vanduo', () => {
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
  });
  afterEach(() => jest.useRealTimers());

  it('is not shown in the sketch build (no account)', async () => {
    const { toJSON } = await render(<AccountProvider apis={null}><WaterCard date={TODAY} today={TODAY} targetMl={2000} /></AccountProvider>);
    expect(toJSON()).toBeNull();
  });

  it('a day without records says so in words (never a measured 0) and shows the goal', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    expect(screen.getByText(lt.water.none)).toBeTruthy();
    expect(screen.getByText(lt.water.targetLine('2\u00a0000\u00a0ml'.replace(/\u00a0/g, '\u00a0')))).toBeTruthy();
    expect(screen.queryByText(/^0/)).toBeNull();
    expect(m.api.list).toHaveBeenCalledWith('water', TODAY, TODAY);
  });

  it('one tap: logs 250 ml for the day shown, the total grows, and "Atšaukti" takes it back', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    await fireEvent.press(addButton());
    await settle();
    expect(m.api.log).toHaveBeenCalledTimes(1);
    expect(m.api.log.mock.calls[0][0]).toMatchObject({ kind: 'water', amount: 250, localDate: TODAY });
    expect(screen.getByText(lt.water.targetOf('250\u00a0ml', '2\u00a0000\u00a0ml'))).toBeTruthy();
    expect(screen.getByText(ok(lt.water.added(250)))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.common.cancel }));
    await settle();
    expect(m.api.setDeleted).toHaveBeenCalledWith(m.rows[0].id, true);
    expect(screen.getByText(lt.water.none)).toBeTruthy();
    expect(screen.getByText(ok(lt.water.undone))).toBeTruthy();
  });

  it('a failing "Atšaukti" says so and the record stays', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    await fireEvent.press(addButton());
    await settle();
    m.api.setDeleted.mockRejectedValueOnce(new MeasurementsError('offline'));
    await fireEvent.press(screen.getByRole('button', { name: lt.common.cancel }));
    await settle();
    expect(screen.getByText(warn(lt.water.undoFailed))).toBeTruthy();
    expect(m.rows[0].deleted).toBe(false);
  });

  it('the portion can be changed (150 / 250 / 330 / 500), one tap adds that portion, and the choice is remembered', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    for (const ml of [150, 250, 330, 500]) expect(screen.getByRole('radio', { name: new RegExp(`${ml} ml`) })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: /330 ml/ }));
    expect(addButton(330)).toBeTruthy();
    await fireEvent.press(addButton(330));
    await settle();
    expect(m.api.log.mock.calls[0][0]).toMatchObject({ amount: 330 });
  });

  it('two taps are two records, but a tap still on its way is not counted twice', async () => {
    const m = fakeMeasurements();
    let release: () => void = () => undefined;
    m.api.log.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(measurement('water', 250, TODAY)); }));
    await render(ui(m));
    await settle();
    await fireEvent.press(addButton());
    await fireEvent.press(addButton()); // the same press again while the first is on its way
    expect(m.api.log).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: lt.water.addAria(250) }).props.accessibilityState?.disabled).toBe(true);
    await act(async () => { release(); });
    await settle();
    await fireEvent.press(addButton()); // a new tap after it finished
    await settle();
    expect(m.api.log).toHaveBeenCalledTimes(2);
    expect(m.api.log.mock.calls[0][0].clientId).not.toBe(m.api.log.mock.calls[1][0].clientId);
  });

  it('no internet: a clear message, nothing is lost; "Bandyti dar kartą" sends the SAME client id and makes ONE record', async () => {
    const m = fakeMeasurements();
    m.api.log.mockRejectedValueOnce(new MeasurementsError('offline'));
    await render(ui(m));
    await settle();
    await fireEvent.press(addButton());
    await settle();
    expect(screen.getByText(lt.water.errOffline)).toBeTruthy();
    expect(screen.getByText(lt.water.none)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.water.retry }));
    await settle();
    expect(m.api.log).toHaveBeenCalledTimes(2);
    expect(m.api.log.mock.calls[1][0].clientId).toBe(m.api.log.mock.calls[0][0].clientId);
    expect(m.rows).toHaveLength(1);
    expect(screen.queryByText(lt.water.errOffline)).toBeNull();
  });

  it('signed out, other failure, and a refusal the person cannot fix by retrying (no retry button)', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    m.api.log.mockRejectedValueOnce(new MeasurementsError('auth'));
    await fireEvent.press(addButton());
    await settle();
    expect(screen.getByText(lt.water.errAuth)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.water.dismiss }));
    m.api.log.mockRejectedValueOnce(new MeasurementsError('failed'));
    await fireEvent.press(addButton());
    await settle();
    expect(screen.getByText(lt.water.errFailed)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.water.dismiss }));
    m.api.log.mockRejectedValueOnce(new MeasurementsError('failed', 'date_out_of_range'));
    await fireEvent.press(addButton());
    await settle();
    expect(screen.getByText(lt.water.errDate)).toBeTruthy();
    expect(screen.queryByRole('button', { name: lt.water.retry })).toBeNull();
  });

  it('records of the day: the total is their sum; a record can be removed and brought back', async () => {
    const m = fakeMeasurements([measurement('water', 250, TODAY, { measuredAt: '2026-12-24T07:05:00.000Z' }), measurement('water', 330, TODAY, { measuredAt: '2026-12-24T09:30:00.000Z' }), measurement('water', 500, '2026-12-23')]);
    await render(ui(m));
    await settle();
    expect(screen.getByText(lt.water.targetOf('580\u00a0ml', '2\u00a0000\u00a0ml'))).toBeTruthy(); // the other day is not counted
    await fireEvent.press(screen.getByText(lt.water.records(2)));
    expect(screen.getByText(lt.water.recordLine('11:30', '330\u00a0ml'))).toBeTruthy(); // newest first, Vilnius time
    await fireEvent.press(screen.getByRole('button', { name: lt.water.removeAria('11:30', '330\u00a0ml') }));
    await settle();
    expect(m.api.setDeleted).toHaveBeenCalledWith(m.rows[1].id, true);
    expect(screen.getByText(lt.water.targetOf('250\u00a0ml', '2\u00a0000\u00a0ml'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.common.cancel }));
    await settle();
    expect(m.api.setDeleted).toHaveBeenLastCalledWith(m.rows[1].id, false);
    expect(screen.getByText(lt.water.targetOf('580\u00a0ml', '2\u00a0000\u00a0ml'))).toBeTruthy();
  });

  it('without a goal: only the total, no bar, never "0 of 0"; while the goal still loads: no goal line yet', async () => {
    const m = fakeMeasurements([measurement('water', 250, TODAY)]);
    const { rerender } = await render(ui(m, { targetMl: null }));
    await settle();
    expect(screen.getByText(lt.water.totalOnly('250\u00a0ml'))).toBeTruthy();
    expect(screen.getByText(lt.water.noTarget)).toBeTruthy();
    expect(screen.queryByLabelText(lt.water.title, { exact: true })).toBeNull();
    await rerender(ui(m, { targetMl: undefined }));
    await settle();
    expect(screen.queryByText(lt.water.noTarget)).toBeNull();
    expect(screen.getByText(lt.water.totalOnly('250\u00a0ml'))).toBeTruthy();
  });

  it('with a goal the total has a bar that says the same in words', async () => {
    const m = fakeMeasurements([measurement('water', 1000, TODAY)]);
    await render(ui(m));
    await settle();
    expect(screen.getByLabelText(lt.water.title, { exact: true })).toBeTruthy();
    expect(screen.getByText(lt.water.targetOf('1\u00a0000\u00a0ml', '2\u00a0000\u00a0ml'))).toBeTruthy();
  });

  it('a day more than 30 days back, and a later day, cannot get water: the reason is written instead of the button', async () => {
    const old = fakeMeasurements();
    await render(ui(old, { date: '2026-11-01' }));
    await settle();
    expect(screen.queryByRole('button', { name: lt.water.addAria(250) })).toBeNull();
    expect(screen.getByText(lt.water.tooOld)).toBeTruthy();
    const later = fakeMeasurements();
    await render(ui(later, { date: '2026-12-26' }));
    await settle();
    expect(screen.getByText(lt.water.futureDay)).toBeTruthy();
  });

  it('the list AND the write fail: two buttons with different names, each does only its own job', async () => {
    const m = fakeMeasurements();
    m.api.list.mockRejectedValueOnce(new MeasurementsError('offline'));
    m.api.log.mockRejectedValueOnce(new MeasurementsError('offline'));
    await render(ui(m));
    await settle();
    await fireEvent.press(addButton());
    await settle();
    expect(screen.getAllByRole('button', { name: lt.water.loadRetry })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: lt.water.retry })).toHaveLength(1);
    expect(lt.water.loadRetry).not.toBe(lt.water.retry);
    await fireEvent.press(screen.getByRole('button', { name: lt.water.loadRetry })); // only shows the list again
    await settle();
    expect(m.api.log).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: lt.water.retry })); // only writes
    await settle();
    expect(m.api.log).toHaveBeenCalledTimes(2);
    expect(m.api.log.mock.calls[1][0].clientId).toBe(m.api.log.mock.calls[0][0].clientId);
  });

  it('shows loading while it reads', async () => {
    const m = fakeMeasurements();
    m.api.list.mockImplementationOnce(() => new Promise(() => undefined));
    await render(ui(m));
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
  });

  it('shows an error with a way to try again', async () => {
    const m = fakeMeasurements();
    m.api.list.mockRejectedValueOnce(new MeasurementsError('offline'));
    await render(ui(m));
    await settle();
    expect(screen.getByText(lt.water.loadOffline)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.water.loadRetry }));
    await settle();
    expect(screen.getByText(lt.water.none)).toBeTruthy();
  });
});

describe('the water portion kept on this device', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  afterEach(() => {
    if (real) Object.defineProperty(globalThis, 'localStorage', real);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  });
  const stub = () => {
    const data: Record<string, string> = {};
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) } });
    return data;
  };

  it('is 250 ml until chosen; a chosen portion comes back; anything else (old or broken value) falls back to 250', () => {
    const data = stub();
    expect(getWaterPortion()).toBe(250);
    setWaterPortion(330);
    expect(getWaterPortion()).toBe(330);
    setWaterPortion(300); // not a portion offered: ignored
    expect(getWaterPortion()).toBe(330);
    data['eat.water-portion.v1'] = 'abc';
    expect(getWaterPortion()).toBe(250);
  });
  it('without storage (blocked) nothing breaks', () => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('blocked'); } });
    expect(getWaterPortion()).toBe(250);
    expect(() => setWaterPortion(150)).not.toThrow();
  });
});
