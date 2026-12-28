import { act, fireEvent, render, screen } from '@testing-library/react-native';

import TrendsScreen from '../../app/(tabs)/pokytis';
import { AdvisorError, type AdvisorApi } from '@/data/advisor';
import { TargetsError, type CalculatedTarget } from '@/data/targets';
import { adaptTargets, MIN_COUNTED_LONG, MIN_COUNTED_SHORT, MIN_WEIGH_IN_DAYS, MIN_WEIGH_SPAN_DAYS, renderReason, weeklyInputsJson, type AdaptInput, type Suggestion } from '@/domain/adapt';
import { formatKcal, formatMl, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { AdvisorCard } from '@/features/trends/advisor-card';
import { dismissForThisWeek, isDismissed, showAgain, weekStart } from '@/features/trends/advisor-dismiss';
import { AccountProvider } from '@/features/profile/account-context';
import { aTarget, A_TODAY, dayEntries, intake, suggestInput } from '@/test-utils/advisor-fixtures';
import { fakeMeasurements } from '@/test-utils/fake-measurements';
import { resetTestWorld } from '@/test-utils/helpers';

const c = lt.advisor.card;
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string) => { await fireEvent.press(screen.getByRole('button', { name })); await settle(); };

function store() {
  const data: Record<string, string> = {};
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] },
  });
  return data;
}

function setup(input: AdaptInput | (() => Promise<AdaptInput>) = suggestInput(), saveCalculated = jest.fn(async (t: CalculatedTarget, _today: string) => ({ id: 't', validFrom: A_TODAY, kcal: t.kcal, proteinG: t.proteinG, fatG: t.fatG, carbsG: t.carbsG, waterMl: t.waterMl }))) {
  const advisor: AdvisorApi = { load: jest.fn(typeof input === 'function' ? input : async () => input) };
  return { advisor, saveCalculated, view: <AdvisorCard advisor={advisor} targets={{ saveCalculated }} /> };
}
const suggestion = (input = suggestInput()): Suggestion => {
  const r = adaptTargets(input);
  if (r.status !== 'suggest') throw new Error('expected a suggestion');
  return r;
};

describe('Pokytis: Siūlomas naujas tikslas (A2)', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2027-03-01T10:00:00Z') });
    store();
  });
  afterEach(() => {
    jest.useRealTimers();
    if (real) Object.defineProperty(globalThis, 'localStorage', real);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it('shows loading while it reads', async () => {
    const { view } = setup(() => new Promise<AdaptInput>(() => undefined));
    await render(view);
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
  });

  it('a failing read: a message for the kind of failure and its own retry button; retrying shows the result', async () => {
    const { view, advisor } = setup();
    (advisor.load as jest.Mock).mockRejectedValueOnce(new AdvisorError('offline'));
    await render(view);
    await settle();
    expect(screen.getByText(c.loadOffline)).toBeTruthy();
    await press(c.loadRetry);
    expect(screen.getByText(c.willSave)).toBeTruthy();
    expect(screen.queryByText(c.loadOffline)).toBeNull();
  });

  it('no target: says the calculator comes first', async () => {
    const { view } = setup(suggestInput({ target: null }));
    await render(view);
    await settle();
    expect(screen.getByText(c.noTarget)).toBeTruthy();
    expect(screen.queryByRole('button', { name: c.confirm })).toBeNull();
  });

  it('too few days: says WHAT is missing with the exact numbers and that nothing is suggested', async () => {
    const { view } = setup(suggestInput({ entries: intake(2300, 8) }));
    await render(view);
    await settle();
    expect(screen.getByText(c.insufficientTitle)).toBeTruthy();
    expect(screen.getByText(c.insufficientIntro)).toBeTruthy();
    expect(screen.getByText('• ' + c.fewDays(8, 8, MIN_COUNTED_LONG, MIN_COUNTED_SHORT))).toBeTruthy();
    expect(screen.queryByRole('button', { name: c.confirm })).toBeNull();
  });

  it('no weigh-ins at all: the weigh-in numbers are named', async () => {
    const few = setup(suggestInput({ weights: [] }));
    await render(few.view);
    await settle();
    expect(screen.getByText('• ' + c.fewWeights(0, 0, MIN_WEIGH_IN_DAYS, MIN_WEIGH_SPAN_DAYS))).toBeTruthy();
  });

  it('no profile: the profile line', async () => {
    const { view } = setup(suggestInput({ profile: { heightCm: null, birthYear: null, sex: null, goal: null, ratePct: null } }));
    await render(view);
    await settle();
    expect(screen.getByText('• ' + c.noProfile)).toBeTruthy();
  });

  it('an implausible measured energy use is named with its number', async () => {
    const { view } = setup(suggestInput({ entries: intake(900) }));
    await render(view);
    await settle();
    const r = adaptTargets(suggestInput({ entries: intake(900) }));
    expect(r.status).toBe('insufficient');
    expect(screen.getByText(/neatrodo tikėtinos/)).toBeTruthy();
  });

  it('too soon after the last target: says from which day', async () => {
    const { view } = setup(suggestInput({ target: aTarget({ validFrom: '2027-02-27' }) }));
    await render(view);
    await settle();
    expect(screen.getByText(/Naujas siūlymas bus nuo/)).toBeTruthy();
  });

  it('the target fits: says so, with the days that were not counted', async () => {
    const { view } = setup(suggestInput({ target: aTarget({ kcal: 2135 }), entries: [...intake(2300).filter((e) => e.localDate > '2027-02-03'), ...dayEntries('2027-02-02', 150)] }));
    await render(view);
    await settle();
    expect(screen.getByText('✓ ' + c.fitsTitle)).toBeTruthy();
    expect(screen.getByText(/įskaičiuota dienų – 25, neįskaičiuota – 3 \(1 – per mažai kcal visai dienai/)).toBeTruthy();
  });

  it('a suggestion: old → new kcal, the reason in words with the not-counted days, the numbers that will be saved, and nothing is written yet', async () => {
    const entries = intake(2300, 28, (i) => i >= 4); // the first four days have no entries
    const input = suggestInput({ entries });
    const { view, saveCalculated } = setup(input);
    await render(view);
    await settle();
    const s = suggestion(input);
    expect(screen.getByText(c.kcalChange(formatNumber(2000), formatNumber(2135), '+135'))).toBeTruthy();
    const reason = renderReason(s, lt.advisor.adapt);
    expect(reason).toMatch(/neįskaičiuota – 4 \(4 – be įrašų\)/);
    expect(screen.getByText(reason)).toBeTruthy();
    expect(screen.getByText(`${c.kcal}: ${formatKcal(2135)}`)).toBeTruthy();
    expect(screen.getByText(`${c.water}: ${formatMl(2400)} (${c.waterSame})`)).toBeTruthy();
    expect(screen.getByText(c.unsaved)).toBeTruthy();
    expect(screen.getByText(c.autoNote)).toBeTruthy();
    expect(saveCalculated).not.toHaveBeenCalled();
  });

  it('a manual target: only kcal, fat and carbs change and the card says so', async () => {
    const { view } = setup(suggestInput({ target: aTarget({ source: 'manual' }) }));
    await render(view);
    await settle();
    expect(screen.getByText(c.manualNote)).toBeTruthy();
    expect(screen.queryByText(c.autoNote)).toBeNull();
  });

  it('an old target without a source is treated like a manual one', async () => {
    const { view } = setup(suggestInput({ target: aTarget({ source: null }) }));
    await render(view);
    await settle();
    expect(screen.getByText(c.manualNote)).toBeTruthy();
  });

  it('confirm writes ONE target: today, the suggested numbers, source auto, the reason and the inputs', async () => {
    const input = suggestInput();
    const s = suggestion(input);
    const { view, saveCalculated } = setup(input);
    await render(view);
    await settle();
    await press(c.confirm);
    expect(saveCalculated).toHaveBeenCalledTimes(1);
    expect(saveCalculated).toHaveBeenCalledWith(
      { kcal: s.kcal, proteinG: s.proteinG, fatG: s.fatG, carbsG: s.carbsG, waterMl: s.waterMl, reason: renderReason(s, lt.advisor.adapt), source: 'auto', inputs: weeklyInputsJson(s) },
      A_TODAY,
    );
    expect(s.kcal).toBe(2135);
    expect(screen.getByText('✓ ' + c.doneTitle)).toBeTruthy();
    expect(screen.getByText(c.done(formatKcal(2135)))).toBeTruthy();
    expect(screen.queryByRole('button', { name: c.confirm })).toBeNull();
  });

  it('the reason that is saved always says how many days were not counted', async () => {
    const input = suggestInput({ entries: intake(2300, 28, (i) => i >= 4) });
    const { view, saveCalculated } = setup(input);
    await render(view);
    await settle();
    await press(c.confirm);
    const saved = saveCalculated.mock.calls[0][0] as CalculatedTarget;
    expect(saved.reason).toMatch(/neįskaičiuota – 4/);
    expect((saved.inputs as { excluded_days: number }).excluded_days).toBe(4);
  });

  it('two quick taps make one write', async () => {
    let release: (v: unknown) => void = () => undefined;
    const save = jest.fn((t: CalculatedTarget) => new Promise((r) => { release = () => r({ id: 't', validFrom: A_TODAY, kcal: t.kcal }); }));
    const { view } = setup(suggestInput(), save as never);
    await render(view);
    await settle();
    const button = screen.getByRole('button', { name: c.confirm });
    await fireEvent.press(button);
    await fireEvent.press(button);
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: c.saving })).toBeTruthy();
    await act(async () => { release(null); });
    await settle();
    expect(screen.getByText('✓ ' + c.doneTitle)).toBeTruthy();
  });

  it('a failed write says why, keeps the suggestion and a retry writes the very same target (no second, different one)', async () => {
    const save = jest.fn().mockRejectedValueOnce(new TargetsError('offline')).mockRejectedValueOnce(new TargetsError('auth')).mockRejectedValueOnce(new TargetsError('failed')).mockImplementation(async (t: CalculatedTarget) => ({ id: 't', validFrom: A_TODAY, kcal: t.kcal }));
    const { view } = setup(suggestInput(), save as never);
    await render(view);
    await settle();
    await press(c.confirm);
    expect(screen.getByText('⚠ ' + c.failOffline)).toBeTruthy();
    expect(screen.getByText(c.kcalChange(formatNumber(2000), formatNumber(2135), '+135'))).toBeTruthy();
    await press(c.failRetry);
    expect(screen.getByText('⚠ ' + c.failAuth)).toBeTruthy();
    await press(c.failRetry);
    expect(screen.getByText('⚠ ' + c.failFailed)).toBeTruthy();
    await press(c.failRetry);
    expect(screen.getByText('✓ ' + c.doneTitle)).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(4);
    for (const call of save.mock.calls) expect(call).toEqual(save.mock.calls[0]);
  });

  it('"Atmesti" writes nothing, hides the suggestion on this device until next Monday and comes back with "Rodyti vėl"', async () => {
    const data = store();
    const { view, saveCalculated } = setup();
    await render(view);
    await settle();
    await press(c.dismiss);
    expect(screen.getByText(c.dismissed)).toBeTruthy();
    expect(screen.queryByRole('button', { name: c.confirm })).toBeNull();
    expect(saveCalculated).not.toHaveBeenCalled();
    expect(Object.values(data)).toEqual(['2027-03-01']); // only the Monday of this week, on this device
    await screen.unmount();
    const again = setup();
    await render(again.view);
    await settle();
    expect(screen.getByText(c.dismissed)).toBeTruthy(); // survives a reload
    await press(c.showAgain);
    expect(screen.getByRole('button', { name: c.confirm })).toBeTruthy();
    expect(Object.values(data)).toEqual([]);
  });

  it('a dismissal of an earlier week does not hide this week\'s suggestion', async () => {
    const data = store();
    data['eat.advisor-dismissed.v1'] = '2027-02-22';
    const { view } = setup();
    await render(view);
    await settle();
    expect(screen.getByRole('button', { name: c.confirm })).toBeTruthy();
  });
});

describe('advisor dismissal memory', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  afterEach(() => {
    if (real) Object.defineProperty(globalThis, 'localStorage', real);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it('the week starts on Monday (Vilnius dates)', () => {
    expect(weekStart('2027-03-01')).toBe('2027-03-01'); // a Monday
    expect(weekStart('2027-03-07')).toBe('2027-03-01'); // the Sunday after
    expect(weekStart('2027-03-08')).toBe('2027-03-08');
    expect(weekStart('2027-03-03')).toBe('2027-03-01');
  });
  it('lasts until the next Monday, not longer', () => {
    store();
    dismissForThisWeek('2027-03-03');
    expect(isDismissed('2027-03-01')).toBe(true);
    expect(isDismissed('2027-03-07')).toBe(true);
    expect(isDismissed('2027-03-08')).toBe(false);
    showAgain();
    expect(isDismissed('2027-03-03')).toBe(false);
  });
  it('blocked storage: nothing is remembered and nothing breaks', () => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('blocked'); } });
    expect(() => dismissForThisWeek('2027-03-03')).not.toThrow();
    expect(isDismissed('2027-03-03')).toBe(false);
    expect(() => showAgain()).not.toThrow();
  });
});

describe('Pokytis shows the card', () => {
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2027-03-01T10:00:00Z') });
    store();
  });
  afterEach(() => jest.useRealTimers());

  const accountWith = (advisor?: AdvisorApi) => ({
    targets: { forDay: jest.fn(), save: jest.fn(), saveCalculated: jest.fn() }, usage: { month: jest.fn() }, export: { build: jest.fn() }, goals: { load: jest.fn(), saveProfile: jest.fn(), saveWeight: jest.fn() },
    measurements: fakeMeasurements().api, healthKeys: { address: '', active: jest.fn(), create: jest.fn(), revoke: jest.fn() }, advisor,
  });

  it('with the real account: the card is on the screen, together with the weights', async () => {
    await render(<AccountProvider apis={accountWith({ load: jest.fn(async () => suggestInput()) })}><TrendsScreen /></AccountProvider>);
    await settle();
    expect(screen.getByText(c.title)).toBeTruthy();
    expect(screen.getByText(lt.trends.logWeight)).toBeTruthy();
    expect(screen.getByRole('button', { name: c.confirm })).toBeTruthy();
  });

  it('without the advisor api (older wiring) nothing breaks and there is no card', async () => {
    await render(<AccountProvider apis={accountWith(undefined)}><TrendsScreen /></AccountProvider>);
    await settle();
    expect(screen.queryByText(c.title)).toBeNull();
    expect(screen.getByText(lt.trends.logWeight)).toBeTruthy();
  });

  it('a failing card does not hide the weights', async () => {
    await render(<AccountProvider apis={accountWith({ load: jest.fn(async () => { throw new AdvisorError('failed'); }) })}><TrendsScreen /></AccountProvider>);
    await settle();
    expect(screen.getByText(c.loadFailed)).toBeTruthy();
    expect(screen.getByText(lt.weight.noWeightsTitle)).toBeTruthy();
  });

  it('the sketch build (no account) has no card', async () => {
    await render(<TrendsScreen />);
    expect(screen.queryByText(c.title)).toBeNull();
  });
});
