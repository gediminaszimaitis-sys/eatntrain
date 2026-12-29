import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { GoalsError, type GoalsApi } from '@/data/goals';
import { toTarget, type Target } from '@/domain/targets';
import { lt } from '@/i18n/lt';
import { AccountProvider } from '@/features/profile/account-context';
import { GoalCalcCard } from '@/features/profile/goal-calc-card';
import { resetTestWorld } from '@/test-utils/helpers';

const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const saved: Target = toTarget({ id: 't', valid_from: '2026-12-24', kcal: 2273, protein_g: 160, fat_g: 63.1, carbs_g: 262.8, water_ml: 2400 });

function setup(over: { goals?: Partial<GoalsApi>; saveCalculated?: jest.Mock; start?: Awaited<ReturnType<GoalsApi['load']>> } = {}) {
  const calls: string[] = [];
  const goals: GoalsApi = {
    load: jest.fn().mockResolvedValue(over.start ?? { profile: null, latestWeight: null }),
    saveProfile: jest.fn(async () => void calls.push('profile')),
    saveWeight: jest.fn(async () => void calls.push('weight')),
    ...over.goals,
  };
  const saveCalculated = over.saveCalculated ?? jest.fn(async () => (calls.push('targets'), saved));
  const apis = { targets: { forDay: jest.fn(), save: jest.fn(), saveCalculated }, usage: { month: jest.fn() }, export: { build: jest.fn() }, goals, measurements: { list: jest.fn(), log: jest.fn(), setDeleted: jest.fn() }, healthKeys: { address: '', active: jest.fn(), create: jest.fn(), revoke: jest.fn() } };
  const onSaved = jest.fn();
  return { goals, saveCalculated, calls, onSaved, ui: <AccountProvider apis={apis}><GoalCalcCard onSaved={onSaved} /></AccountProvider> };
}

async function fillForm() {
  await fireEvent.changeText(screen.getByLabelText(lt.goalCalc.height), '180');
  await fireEvent.changeText(screen.getByLabelText(lt.goalCalc.birthYear), '1990');
  await fireEvent.changeText(screen.getByLabelText(lt.goalCalc.weight), '80');
  await fireEvent.press(screen.getByRole('radio', { name: lt.goalCalc.sexes.male }));
  await fireEvent.press(screen.getByRole('radio', { name: lt.goalCalc.activities.moderate }));
  await fireEvent.press(screen.getByRole('radio', { name: lt.goalCalc.goalOptions.lose }));
  await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.calculate }));
  await settle();
}

describe('Profilis: Apskaičiuoti tikslus', () => {
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2026-12-24T10:00:00Z') });
  });
  afterEach(() => jest.useRealTimers());

  it('is not shown without the goal calculator (the sketch has none)', async () => {
    const { toJSON } = await render(<AccountProvider apis={null}><GoalCalcCard /></AccountProvider>);
    expect(toJSON()).toBeNull();
  });

  it('opens with the saved profile and weight in the form, and nothing is written yet', async () => {
    const s = setup({ start: { profile: { heightCm: 180, birthYear: 1990, sex: 'male', activity: 'moderate', goal: 'lose', goalRatePct: 0.75 }, latestWeight: { grams: 82400, localDate: '2026-12-20' } } });
    await render(s.ui);
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.start }));
    await settle();
    expect(screen.getByLabelText(lt.goalCalc.height).props.value).toBe('180');
    expect(screen.getByLabelText(lt.goalCalc.weight).props.value).toBe('82,4');
    expect(screen.getByRole('radio', { name: /0,75 %/, checked: true })).toBeTruthy(); // a chosen chip has a check mark before its words
    expect(s.calls).toEqual([]);
  });

  it('says why it could not open, with a retry', async () => {
    const s = setup({ goals: { load: jest.fn().mockRejectedValueOnce(new GoalsError('offline', 'load')).mockResolvedValue({ profile: null, latestWeight: null }) } });
    await render(s.ui);
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.start }));
    await settle();
    expect(screen.getByText('⚠ ' + lt.goalCalc.loadOffline)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.retry }));
    await settle();
    expect(screen.getByLabelText(lt.goalCalc.height)).toBeTruthy();
  });

  it('wrong or missing answers are explained and nothing is calculated', async () => {
    const s = setup();
    await render(s.ui);
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.start }));
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.calculate }));
    await settle();
    for (const text of [lt.goalCalc.errHeight, lt.goalCalc.errBirthYear, lt.goalCalc.errWeight]) expect(screen.getByText(text)).toBeTruthy();
    for (const text of [lt.goalCalc.errSex, lt.goalCalc.errActivity, lt.goalCalc.errGoal]) expect(screen.getByText('⚠ ' + text)).toBeTruthy();
    expect(screen.queryByText(lt.goalCalc.unsavedNote)).toBeNull();
  });

  it('shows the numbers, writes in order profile → weight → target only after "Patvirtinti", and a second tap while it works changes nothing', async () => {
    let finish: (t: Target) => void = () => {};
    const slow = jest.fn(() => new Promise<Target>((resolve) => { finish = resolve; }));
    const s = setup({ saveCalculated: slow });
    await render(s.ui);
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.start }));
    await settle();
    await fillForm();
    expect(screen.getByText(lt.goalCalc.unsavedNote)).toBeTruthy();
    expect(screen.getByLabelText(lt.goalCalc.kcal).props.value).toBe('2273');
    expect(s.calls).toEqual([]); // nothing before the confirmation
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.confirm }));
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.saving })); // a second tap while it works
    await settle();
    expect(s.calls).toEqual(['profile', 'weight']);
    await act(async () => finish(saved));
    await settle();
    expect(s.saveCalculated).toHaveBeenCalledTimes(1);
    const [target, today] = s.saveCalculated.mock.calls[0];
    expect(today).toBe('2026-12-24');
    expect(target).toMatchObject({ kcal: 2273, proteinG: 160, source: 'auto', reason: 'Apskaičiuota: Mifflin–St Jeor × 1,55, mažinti 0,5 %/sav.', inputs: expect.objectContaining({ weight_g: 80000, goal: 'lose', rate_pct: 0.5 }) });
    expect(s.onSaved).toHaveBeenCalledTimes(1);
    expect(screen.getByText('✓ ' + lt.goalCalc.doneTitle)).toBeTruthy();
  });

  it('a number changed by hand makes the target manual, with its own reason; a bad number blocks the confirmation with a message', async () => {
    const s = setup();
    await render(s.ui);
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.start }));
    await settle();
    await fillForm();
    await fireEvent.changeText(screen.getByLabelText(lt.goalCalc.kcal), '300');
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.confirm }));
    await settle();
    expect(screen.getByText(lt.goalCalc.errKcal)).toBeTruthy();
    expect(s.calls).toEqual([]);
    await fireEvent.changeText(screen.getByLabelText(lt.goalCalc.kcal), '2100');
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.confirm }));
    await settle();
    expect(s.saveCalculated.mock.calls[0][0]).toMatchObject({ kcal: 2100, source: 'manual', reason: lt.goalCalc.reasonEdited });
  });

  it('"Atšaukti" in the result writes nothing', async () => {
    const s = setup();
    await render(s.ui);
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.start }));
    await settle();
    await fillForm();
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.cancel }));
    await settle();
    expect(s.calls).toEqual([]);
    expect(screen.getByRole('button', { name: lt.goalCalc.start })).toBeTruthy();
  });

  it('a failed step is named, what was saved is said, and pressing again finishes with the same weight id', async () => {
    const saveCalculated = jest.fn().mockRejectedValueOnce(Object.assign(new Error('x'), { kind: 'offline' })).mockResolvedValue(saved);
    const s = setup({ saveCalculated });
    await render(s.ui);
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.start }));
    await settle();
    await fillForm();
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.confirm }));
    await settle();
    expect(screen.getByText(`⚠ ${lt.goalCalc.failOffline} ${lt.goalCalc.failTargets}`)).toBeTruthy();
    expect(s.onSaved).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.confirm }));
    await settle();
    expect(screen.getByText('✓ ' + lt.goalCalc.doneTitle)).toBeTruthy();
    const ids = (s.goals.saveWeight as jest.Mock).mock.calls.map((c) => c[0].clientId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]); // the retry sends the same id: the database adds no second weight
  });

  it('the same weight as today\'s latest record is not sent again', async () => {
    const s = setup({ start: { profile: null, latestWeight: { grams: 80000, localDate: '2026-12-24' } } });
    await render(s.ui);
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.start }));
    await settle();
    await fillForm();
    await fireEvent.press(screen.getByRole('button', { name: lt.goalCalc.confirm }));
    await settle();
    expect(s.calls).toEqual(['profile', 'targets']);
  });
});
