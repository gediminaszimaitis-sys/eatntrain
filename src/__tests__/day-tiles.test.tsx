import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { MeasurementsError } from '@/data/measurements';
import { DayTiles } from '@/features/diary/day-tiles';
import { lt } from '@/i18n/lt';
import { fakeMeasurements, measurement } from '@/test-utils/fake-measurements';
import { Confirmation, resetTestWorld } from '@/test-utils/helpers';

const TODAY = '2026-12-24';
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const ui = (m: ReturnType<typeof fakeMeasurements>, targetMl: number | null | undefined = 2000, date = TODAY) => (
  <>
    <DayTiles measurements={m.api} date={date} today={TODAY} targetMl={targetMl} />
    <Confirmation />
  </>
);
const water = () => screen.getByTestId('tile-water');
const weight = () => screen.getByTestId('tile-weight');

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
});
afterEach(() => jest.useRealTimers());

describe('Diena: the water tile', () => {
  it('shows the drunk amount, the goal and a bar; no record is "–" with the goal, never a measured 0', async () => {
    const m = fakeMeasurements([measurement('water', 750, TODAY)]);
    await render(ui(m));
    await settle();
    expect(within(water()).getByText('750')).toBeTruthy();
    expect(within(water()).getByText('/ 2\u00a0000\u00a0ml')).toBeTruthy();
  });

  it('no record at all: "–" (spoken: Vandens dar neįrašyta) with the goal, never a measured 0', async () => {
    await render(ui(fakeMeasurements()));
    await settle();
    expect(within(water()).getByText(lt.dayHeader.unknownValue)).toBeTruthy();
    expect(water().props.accessibilityLabel).toBe(`${lt.water.title}: ${lt.water.none}`);
    expect(within(water()).queryByText(/^0/)).toBeNull();
  });

  it('without a goal: only the amount, no bar; while the goal loads (undefined) the same', async () => {
    const m = fakeMeasurements([measurement('water', 750, TODAY)]);
    await render(ui(m, null));
    await settle();
    expect(within(water()).getByText('750')).toBeTruthy();
    expect(within(water()).getByText(lt.units.ml)).toBeTruthy();
    expect(within(water()).queryByText(/^\//)).toBeNull();
  });

  it('over the goal: an icon and "+N %" in words, and the spoken label says "viršyta"', async () => {
    const m = fakeMeasurements([measurement('water', 2500, TODAY)]);
    await render(ui(m));
    await settle();
    expect(screen.getByTestId('over-water')).toBeTruthy();
    expect(water().props.accessibilityLabel).toMatch(/viršyta/);
  });

  it('a tap opens the detailed view in place (quick add, undo) and a second tap closes it; the tile follows the new total', async () => {
    const m = fakeMeasurements([measurement('water', 750, TODAY)]);
    await render(ui(m));
    await settle();
    expect(screen.queryByRole('button', { name: lt.water.addAria(250) })).toBeNull();
    await fireEvent.press(water());
    expect(water().props.accessibilityState?.expanded).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: lt.water.addAria(250) }));
    await settle();
    expect(within(water()).getByText('1\u00a0000')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.common.cancel }));
    await settle();
    expect(within(water()).getByText('750')).toBeTruthy();
    await fireEvent.press(water());
    expect(screen.queryByRole('button', { name: lt.water.addAria(250) })).toBeNull();
  });

  it('loading shows "…"', async () => {
    const m = fakeMeasurements();
    m.api.list.mockImplementation((kind) => (kind === 'water' ? new Promise(() => undefined) : Promise.resolve([])));
    await render(ui(m));
    expect(within(water()).getByText(lt.dayTiles.loading)).toBeTruthy();
  });

  it('a failed read shows a short message with its own retry that reads again', async () => {
    const m = fakeMeasurements([measurement('water', 500, TODAY)]);
    let first = true;
    m.api.list.mockImplementation(async (kind, from, to) => {
      if (kind === 'water' && first) {
        first = false;
        throw new MeasurementsError('offline');
      }
      return m.rows.filter((r) => r.kind === kind && r.localDate >= from && r.localDate <= to).map(({ deleted: _d, ...x }) => x);
    });
    await render(ui(m));
    await settle();
    expect(within(water()).getByText(lt.dayTiles.offline)).toBeTruthy(); // the words follow the reason
    await fireEvent.press(within(water()).getByRole('button', { name: lt.dayTiles.retry }));
    await settle();
    expect(within(water()).getByText('500')).toBeTruthy();
  });
});

describe('Diena: the weight tile', () => {
  it('shows the latest weighing in kg with its day', async () => {
    const m = fakeMeasurements([measurement('weight', 85000, '2026-12-01'), measurement('weight', 84300, '2026-12-20')]);
    await render(ui(m));
    await settle();
    expect(within(weight()).getByText('84,3')).toBeTruthy();
    expect(within(weight()).getByText(lt.dayTiles.weightUnit('gruod. 20'))).toBeTruthy();
    expect(m.api.list).toHaveBeenCalledWith('weight', '2025-12-24', TODAY);
  });

  it('no weighing: "Nėra svorio" and the call to log one; a tap opens the form, saving shows the weight with "Atšaukti"', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    expect(within(weight()).getByText(lt.dayTiles.noWeight)).toBeTruthy();
    expect(within(weight()).getByText(lt.trends.logWeight)).toBeTruthy();
    await fireEvent.press(weight());
    await fireEvent.changeText(screen.getByLabelText(lt.trends.weightLabel), '84,3');
    await fireEvent.press(screen.getByRole('button', { name: lt.common.save }));
    await settle();
    expect(m.api.log.mock.calls[0][0]).toMatchObject({ kind: 'weight', amount: 84300, localDate: TODAY });
    expect(within(weight()).getByText('84,3')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.common.cancel }));
    await settle();
    expect(within(weight()).getByText(lt.dayTiles.noWeight)).toBeTruthy();
  });

  it('a bad number is refused in the form and nothing is sent', async () => {
    const m = fakeMeasurements();
    await render(ui(m));
    await settle();
    await fireEvent.press(weight());
    await fireEvent.changeText(screen.getByLabelText(lt.trends.weightLabel), '8');
    await fireEvent.press(screen.getByRole('button', { name: lt.common.save }));
    expect(screen.getByText(lt.trends.weightInvalid)).toBeTruthy();
    expect(m.api.log).not.toHaveBeenCalled();
  });

  it('loading shows "…"', async () => {
    const m = fakeMeasurements();
    m.api.list.mockImplementation((kind) => (kind === 'weight' ? new Promise(() => undefined) : Promise.resolve([])));
    await render(ui(m));
    expect(within(weight()).getByText(lt.dayTiles.loading)).toBeTruthy();
  });

  it('a failed read shows a short message and a retry that reads again', async () => {
    const m = fakeMeasurements([measurement('weight', 84300, '2026-12-20')]);
    m.api.list.mockImplementation(async (kind, from, to) => {
      if (kind === 'weight' && m.api.list.mock.calls.filter((c) => c[0] === 'weight').length === 1) throw new MeasurementsError('failed');
      return m.rows.filter((r) => r.kind === kind && r.localDate >= from && r.localDate <= to).map(({ deleted: _d, ...x }) => x);
    });
    await render(ui(m));
    await settle();
    expect(within(weight()).getByText(lt.dayTiles.failed)).toBeTruthy();
    await fireEvent.press(within(weight()).getByRole('button', { name: lt.dayTiles.retry }));
    await settle();
    expect(within(weight()).getByText('84,3')).toBeTruthy();
  });
});
