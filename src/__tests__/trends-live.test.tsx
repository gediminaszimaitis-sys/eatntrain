import { act, fireEvent, render, screen } from '@testing-library/react-native';

import TrendsScreen from '../../app/(tabs)/pokytis';
import { MeasurementsError } from '@/data/measurements';
import { AccountProvider } from '@/features/profile/account-context';
import { lt } from '@/i18n/lt';
import { fakeMeasurements, measurement } from '@/test-utils/fake-measurements';
import { Confirmation, resetTestWorld } from '@/test-utils/helpers';

const TODAY = '2026-12-24';
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const accountWith = (measurements: ReturnType<typeof fakeMeasurements>['api']) => ({
  targets: { forDay: jest.fn(), save: jest.fn(), saveCalculated: jest.fn() }, usage: { month: jest.fn() }, export: { build: jest.fn() }, goals: { load: jest.fn(), saveProfile: jest.fn(), saveWeight: jest.fn() }, measurements, healthKeys: { address: '', active: jest.fn(), create: jest.fn(), revoke: jest.fn() },
});
const ui = (m: ReturnType<typeof fakeMeasurements>) => (
  <AccountProvider apis={accountWith(m.api)}>
    <TrendsScreen />
    <Confirmation />
  </AccountProvider>
);
const ok = (t: string) => `✓ ${t}`;
const warn = (t: string) => `⚠ ${t}`;
const kgs = (...v: [number, string][]) => v.map(([kg, day]) => measurement('weight', Math.round(kg * 1000), day));
const open = async () => {
  await fireEvent.press(screen.getByText(lt.trends.logWeight));
};
const typeKg = async (text: string) => fireEvent.changeText(screen.getByLabelText(lt.trends.weightLabel), text);
const save = async () => {
  await fireEvent.press(screen.getByRole('button', { name: lt.common.save }));
  await settle();
};

describe('Pokytis with real weighings', () => {
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
  });
  afterEach(() => jest.useRealTimers());

  it('no weighing yet: an empty state with a hint, and NO fictional numbers or banner', async () => {
    await render(ui(fakeMeasurements()));
    await settle();
    expect(screen.getByText(lt.weight.noWeightsTitle)).toBeTruthy();
    expect(screen.getByText(lt.weight.noWeightsHint)).toBeTruthy();
    expect(screen.queryByText(lt.env.sampleData)).toBeNull();
    expect(screen.queryByText(lt.trends.weeklyTrend)).toBeNull();
  });

  it('the calories chart is not drawn (it has no real data yet) and the screen says so', async () => {
    await render(ui(fakeMeasurements()));
    await settle();
    expect(screen.getByText(lt.weight.kcalNotReadyTitle)).toBeTruthy();
    expect(screen.getByText(lt.weight.kcalNotReady)).toBeTruthy();
    expect(screen.queryByLabelText(new RegExp(lt.trends.chartKcalAria))).toBeNull();
    expect(screen.queryByText(lt.trends.average)).toBeNull();
  });

  it('shows loading while it reads', async () => {
    const m = fakeMeasurements();
    m.api.list.mockImplementationOnce(() => new Promise(() => undefined));
    await render(ui(m));
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
  });

  it('a failing read: a message for the kind of failure and a way to try again', async () => {
    const m = fakeMeasurements();
    m.api.list.mockRejectedValueOnce(new MeasurementsError('offline'));
    await render(ui(m));
    await settle();
    expect(screen.getByText(lt.weight.loadOffline)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.weight.loadRetry }));
    await settle();
    expect(screen.getByText(lt.weight.noWeightsTitle)).toBeTruthy();
  });

  it('too few weighings in the range: it says so instead of drawing a trend, and counts them', async () => {
    const m = fakeMeasurements(kgs([80, '2026-12-24'], [81, '2026-12-23']));
    await render(ui(m));
    await settle();
    expect(screen.getByText(lt.weight.notEnough)).toBeTruthy();
    expect(screen.getByText(lt.weight.notEnoughCount(2, 30))).toBeTruthy();
    expect(screen.queryByLabelText(new RegExp(lt.trends.chartWeightAria))).toBeNull();
    expect(screen.queryByText(lt.weight.current)).toBeNull();
  });

  it('enough weighings: the chart, the trend now and its change, the explanation, and the records (newest first)', async () => {
    const m = fakeMeasurements(kgs([82, '2026-12-10'], [81.5, '2026-12-17'], [81, '2026-12-21'], [80.4, '2026-12-24']));
    await render(ui(m));
    await settle();
    expect(screen.getByLabelText(new RegExp(lt.trends.chartWeightAria))).toBeTruthy();
    expect(screen.getByText(lt.weight.current)).toBeTruthy();
    expect(screen.getByText(lt.weight.changeOver(30))).toBeTruthy();
    expect(screen.getByText(lt.weight.smoothed)).toBeTruthy();
    expect(screen.getByText(lt.trends.legendRaw)).toBeTruthy();
    await fireEvent.press(screen.getByText(lt.weight.recordsTitle(4)));
    expect(screen.getByText(lt.weight.recordLine('gruodžio 24\u00a0d.', '80,4\u00a0kg'))).toBeTruthy();
  });

  it('the range chips change what is read: 7 days with fewer weighings says "not enough"', async () => {
    const m = fakeMeasurements(kgs([82, '2026-12-10'], [81.5, '2026-12-17'], [81, '2026-12-21'], [80.4, '2026-12-24']));
    await render(ui(m));
    await settle();
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(lt.trends.range7) }));
    await settle();
    expect(screen.getByText(lt.weight.notEnough)).toBeTruthy(); // only 2 weigh-ins in the last 7 days
    expect(m.api.list).toHaveBeenLastCalledWith('weight', '2026-11-18', TODAY); // 7 shown days + 30 warm-up days
  });

  it('typing a weight: wrong values are refused with a message and nothing is sent', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    await open();
    for (const bad of ['', 'abc', '5', '19,9', '401']) {
      await typeKg(bad);
      await save();
      expect(screen.getByText(`⚠ ${lt.trends.weightInvalid}`)).toBeTruthy();
    }
    expect(m.api.log).not.toHaveBeenCalled();
  });

  it('saves for today in grams, closes the form, shows the new weighing and offers "Atšaukti"', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    await open();
    await typeKg('84,3');
    await save();
    expect(m.api.log).toHaveBeenCalledTimes(1);
    expect(m.api.log.mock.calls[0][0]).toMatchObject({ kind: 'weight', amount: 84300, localDate: TODAY });
    expect(screen.queryByLabelText(lt.trends.weightLabel)).toBeNull();
    expect(screen.getByText(ok(lt.weight.saved('84,3\u00a0kg', 'gruodžio 24\u00a0d.')))).toBeTruthy();
    expect(screen.getByText(lt.weight.notEnough)).toBeTruthy(); // 1 weighing: told, not drawn
    await fireEvent.press(screen.getByRole('button', { name: lt.common.cancel }));
    await settle();
    expect(m.api.setDeleted).toHaveBeenCalledWith(m.rows[0].id, true);
    expect(screen.getByText(lt.weight.noWeightsTitle)).toBeTruthy();
  });

  it('a past day can be chosen (a day at a time), not a later one', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    await open();
    expect(screen.getByRole('button', { name: lt.weight.nextDay }).props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: lt.weight.prevDay }));
    await fireEvent.press(screen.getByRole('button', { name: lt.weight.prevDay }));
    await typeKg('80');
    await save();
    expect(m.api.log.mock.calls[0][0]).toMatchObject({ amount: 80000, localDate: '2026-12-22' });
  });

  it('a second weighing the same day is another record; the last one counts for the day', async () => {
    const m = fakeMeasurements(kgs([80, '2026-12-24']));
    await render(ui(m));
    await settle();
    await open();
    await typeKg('81');
    await save();
    expect(m.rows).toHaveLength(2);
    expect(m.api.log.mock.calls[0][0].clientId).not.toBe(m.rows[0].clientId);
  });

  it('no internet: a message, the typed weight stays, "Bandyti dar kartą" sends the SAME client id (one record)', async () => {
    const m = fakeMeasurements();
    m.api.log.mockRejectedValueOnce(new MeasurementsError('offline'));
    await render(ui(m));
    await settle();
    await open();
    await typeKg('84,3');
    await save();
    expect(screen.getByText(lt.weight.errOffline)).toBeTruthy();
    expect(screen.getByLabelText(lt.trends.weightLabel).props.value).toBe('84,3');
    await fireEvent.press(screen.getByRole('button', { name: lt.weight.retry }));
    await settle();
    expect(m.api.log).toHaveBeenCalledTimes(2);
    expect(m.api.log.mock.calls[1][0].clientId).toBe(m.api.log.mock.calls[0][0].clientId);
    expect(m.rows).toHaveLength(1);
  });

  it('a refusal the person cannot fix by retrying has no retry button', async () => {
    const m = fakeMeasurements();
    m.api.log.mockRejectedValueOnce(new MeasurementsError('failed', 'date_out_of_range'));
    await render(ui(m));
    await settle();
    await open();
    await typeKg('80');
    await save();
    expect(screen.getByText(lt.weight.errDate)).toBeTruthy();
    expect(screen.queryByRole('button', { name: lt.weight.retry })).toBeNull();
  });

  it('a rapid second press is the same save, not another weighing', async () => {
    const m = fakeMeasurements();
    let release: () => void = () => undefined;
    m.api.log.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(measurement('weight', 80000, TODAY)); }));
    await render(ui(m));
    await settle();
    await open();
    await typeKg('80');
    await fireEvent.press(screen.getByRole('button', { name: lt.common.save }));
    await fireEvent.press(screen.getByRole('button', { name: lt.weight.saving }));
    expect(m.api.log).toHaveBeenCalledTimes(1);
    await act(async () => { release(); });
    await settle();
  });

  it('a record can be removed and brought back with "Atšaukti"', async () => {
    const m = fakeMeasurements(kgs([80, '2026-12-24'], [81, '2026-12-23'], [82, '2026-12-22']));
    await render(ui(m));
    await settle();
    await fireEvent.press(screen.getByText(lt.weight.recordsTitle(3)));
    await fireEvent.press(screen.getByRole('button', { name: lt.weight.removeAria('gruodžio 23\u00a0d.', '81\u00a0kg') }));
    await settle();
    expect(m.rows[1].deleted).toBe(true);
    expect(screen.getByText(warnless(lt.weight.removed('81\u00a0kg')))).toBeTruthy();
    expect(screen.getByText(lt.weight.notEnough)).toBeTruthy(); // 2 left
    await fireEvent.press(screen.getByRole('button', { name: lt.common.cancel }));
    await settle();
    expect(m.rows[1].deleted).toBe(false);
    expect(screen.queryByText(lt.weight.notEnough)).toBeNull();
  });

  it('a failing remove says so and keeps the record', async () => {
    const m = fakeMeasurements(kgs([80, '2026-12-24']));
    m.api.setDeleted.mockRejectedValueOnce(new MeasurementsError('offline'));
    await render(ui(m));
    await settle();
    await fireEvent.press(screen.getByText(lt.weight.recordsTitle(1)));
    await fireEvent.press(screen.getByRole('button', { name: lt.weight.removeAria('gruodžio 24\u00a0d.', '80\u00a0kg') }));
    await settle();
    expect(screen.getByText(warn(lt.weight.errFailed))).toBeTruthy();
    expect(m.rows[0].deleted).toBe(false);
  });
});

function warnless(t: string) {
  return ok(t);
}
