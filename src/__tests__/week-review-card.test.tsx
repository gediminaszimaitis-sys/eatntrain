import { act, fireEvent, render, screen } from '@testing-library/react-native';

import TrendsScreen from '../../app/(tabs)/pokytis';
import { AdvisorError, type WeekReviewApi } from '@/data/advisor';
import { renderWeekReview, weekReview, type WeekInput } from '@/domain/week-review';
import { lt } from '@/i18n/lt';
import { dateShort } from '@/features/eat/day-label';
import { AccountProvider } from '@/features/profile/account-context';
import { WeekReviewCard } from '@/features/trends/week-review-card';
import { A_TODAY, weekEntries, weekInput, WEEK_DAYS, weigh } from '@/test-utils/advisor-fixtures';
import { fakeMeasurements, measurement } from '@/test-utils/fake-measurements';
import { resetTestWorld } from '@/test-utils/helpers';

const t = lt.advisor.weekCard;
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string) => { await fireEvent.press(screen.getByRole('button', { name })); await settle(); };

function setup(input: WeekInput | (() => Promise<WeekInput>) = weekInput()) {
  const api: WeekReviewApi = { load: jest.fn(typeof input === 'function' ? input : async () => input) };
  return { api, view: <WeekReviewCard api={api} /> };
}
const sentences = (input: WeekInput) => renderWeekReview(weekReview(input), lt.advisor.week);

describe('Pokytis: Savaitės apžvalga (A5)', () => {
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2027-03-01T10:00:00Z') });
  });
  afterEach(() => jest.useRealTimers());

  it('shows loading while it reads', async () => {
    const { view } = setup(() => new Promise<WeekInput>(() => undefined));
    await render(view);
    expect(screen.getByLabelText(lt.states.loading)).toBeTruthy();
    expect(screen.getByText(t.title)).toBeTruthy();
  });

  it('the week, ONE trend, ONE problem and ONE action, with the sentences of the domain', async () => {
    const input = weekInput({ entries: weekEntries(2200, 100) }); // protein 100 g of 150 g
    const { view } = setup(input);
    await render(view);
    await settle();
    const s = sentences(input);
    expect(screen.getByText(t.range(dateShort('2027-02-22'), dateShort('2027-02-28')))).toBeTruthy();
    expect(screen.getByText(t.trendLabel)).toBeTruthy();
    expect(screen.getByText(s.trend)).toBeTruthy();
    expect(screen.getByText(t.problemLabel)).toBeTruthy();
    expect(screen.getByText(s.problem)).toBeTruthy();
    expect(screen.getByText(t.actionLabel)).toBeTruthy();
    expect(screen.getByText(s.action)).toBeTruthy();
    expect(s.problem).toContain('baltymų');
  });

  it.each([
    ['kcal over', { entries: weekEntries(2600) }, 'valgyta daugiau'],
    ['kcal under', { entries: weekEntries(1700) }, 'valgyta mažiau'],
    ['protein low', { entries: weekEntries(2200, 90) }, 'baltymų'],
    // 5 counted days (15 entries) and 2 days of 3 entries with no kcal (not counted): 6 of 21 entries, 29 %, have no kcal
    ['unknown share', { entries: [...weekEntries(2200, 150, WEEK_DAYS.slice(0, 5)), ...WEEK_DAYS.slice(5).flatMap((d) => [1, 2, 3].map(() => ({ localDate: d, kcal: null, proteinG: null })))] }, 'be kalorijų'],
    ['water low', { measurements: [...weekInput().measurements, ...WEEK_DAYS.map((d) => measurement('water', 800, d))] }, 'išgerta'],
    ['no big problems', {}, lt.advisor.week.problem.none],
  ] as const)('problem: %s', async (_name, over, text) => {
    const input = weekInput(over as Partial<WeekInput>);
    const { view } = setup(input);
    await render(view);
    await settle();
    const s = sentences(input);
    expect(screen.getByText(s.problem)).toBeTruthy();
    expect(s.problem).toContain(text);
    expect(screen.getByText(s.action)).toBeTruthy();
  });

  it('too little logged is the PROBLEM (a review), not an error', async () => {
    const input = weekInput({ entries: weekEntries(2200, 150, WEEK_DAYS.slice(0, 2)) });
    const { view } = setup(input);
    await render(view);
    await settle();
    expect(screen.getByText(lt.advisor.week.problem.few_data(2, 5))).toBeTruthy();
    expect(screen.getByText(lt.advisor.week.action.log_more(5))).toBeTruthy();
    expect(screen.queryByText(t.loadFailed)).toBeNull();
    expect(screen.queryByText(t.empty)).toBeNull();
  });

  it('nothing in the two weeks yet: the first review comes after the first full week', async () => {
    const { view } = setup(weekInput({ entries: [{ localDate: A_TODAY, kcal: 500, proteinG: 10 }], measurements: [weigh(A_TODAY, 80)] }));
    await render(view);
    await settle();
    expect(screen.getByText(t.empty)).toBeTruthy();
    expect(screen.getByText(t.emptyHint)).toBeTruthy();
    expect(screen.queryByText(t.problemLabel)).toBeNull();
  });

  it('no target: the review is still there and says what is missing', async () => {
    const { view } = setup(weekInput({ targets: [] }));
    await render(view);
    await settle();
    expect(screen.getByText('ℹ ' + t.missingTarget)).toBeTruthy();
    expect(screen.getByText(t.problemLabel)).toBeTruthy();
    expect(screen.queryByText('ℹ ' + t.missingGoal)).toBeNull();
  });

  it('no goal in the profile: the review is still there and says so', async () => {
    const { view } = setup(weekInput({ profile: { goal: null, ratePct: null } }));
    await render(view);
    await settle();
    expect(screen.getByText('ℹ ' + t.missingGoal)).toBeTruthy();
    expect(screen.queryByText('ℹ ' + t.missingTarget)).toBeNull();
  });

  it('"Kaip skaičiuota" opens and closes the numbers: counted days and why not, averages, unknown share, water, weight, the week before', async () => {
    const entries = [...weekEntries(2200, 100, WEEK_DAYS.slice(0, 5)), { localDate: WEEK_DAYS[5], kcal: 300, proteinG: 5 }];
    const { view } = setup(weekInput({ entries, measurements: [...weekInput().measurements, ...WEEK_DAYS.slice(0, 4).map((d) => measurement('water', 2000, d))] }));
    await render(view);
    await settle();
    expect(screen.queryByText(t.howIntro)).toBeNull();
    const toggle = screen.getByRole('button', { name: t.howShow });
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
    await press(t.howShow);
    expect(screen.getByRole('button', { name: t.howHide }).props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByText(t.howIntro)).toBeTruthy();
    expect(screen.getByText(/Įskaičiuota dienų: 5 iš 7, neįskaičiuota 2 \(1 – neįrašytos \(tik vienas mažas įrašas\), 1 – be įrašų\)\./)).toBeTruthy();
    expect(screen.getByText(/Vidutiniškai kcal per dieną: 2.?200\s?kcal \(tikslas 2.?200\s?kcal\)\./)).toBeTruthy();
    expect(screen.getByText(/Baltymų vidurkis: 100\s?g per dieną \(dienų: 5\), tikslas 150\s?g\./)).toBeTruthy();
    expect(screen.getByText(t.unknown(0, 16))).toBeTruthy();
    expect(screen.getByText(/Vandens vidurkis: 2.?000\s?ml per dieną \(dienų su įrašu: 4\), tikslas 2.?400\s?ml\./)).toBeTruthy();
    expect(screen.getByText(/Svorio tendencijos pokytis: 0\s?kg; pagal tikslą numatyta −0,4\s?kg \(svėrimo dienų: 7\)\./)).toBeTruthy();
    expect(screen.getByText(t.previous(0, null))).toBeTruthy();
    expect(screen.getByText(lt.goalCalc.medical)).toBeTruthy();
    await press(t.howHide);
    expect(screen.queryByText(t.howIntro)).toBeNull();
  });

  it('"Kaip skaičiuota": one target all week says nothing about several targets; a target changed on Wednesday is shown as a list and no false problem is raised', async () => {
    const one = setup(weekInput());
    await render(one.view);
    await settle();
    await press(t.howShow);
    expect(screen.queryByTestId('week-targets')).toBeNull();
    expect(screen.getByText(/Vidutinis nuokrypis nuo kiekvienos dienos tikslo: 0 kcal per dieną\./)).toBeTruthy();
  });

  it('a target changed on Wednesday (2 000 → 2 135): the numbers list both targets with their days; eating 2 100 every day is no problem', async () => {
    const targets = [
      { validFrom: '2027-01-01', kcal: 2000, proteinG: 150, waterMl: 2400 },
      { validFrom: WEEK_DAYS[2], kcal: 2135, proteinG: 150, waterMl: 2400 },
    ];
    const { view } = setup(weekInput({ entries: weekEntries(2100), targets }));
    await render(view);
    await settle();
    expect(screen.getByText(sentences(weekInput({ entries: weekEntries(2100), targets })).problem)).toBeTruthy();
    expect(screen.getByText(lt.advisor.week.problem.none)).toBeTruthy();
    await press(t.howShow);
    expect(screen.getByTestId('week-targets').props.children).toMatch(/Savaitėje galiojo keli tikslai \(2\): /);
    expect(screen.getByTestId('week-targets').props.children).toContain(dateShort(WEEK_DAYS[2]));
    expect(screen.getByText(/Vidutinis nuokrypis nuo kiekvienos dienos tikslo: \+4 kcal per dieną\./)).toBeTruthy();
  });

  it('days before the first target are said so (left out of the comparison)', async () => {
    const targets = [{ validFrom: WEEK_DAYS[3], kcal: 2200, proteinG: 150, waterMl: 2400 }];
    const { view } = setup(weekInput({ targets }));
    await render(view);
    await settle();
    await press(t.howShow);
    expect(screen.getByText(t.daysWithoutTarget(3))).toBeTruthy();
  });

  it('"Kaip skaičiuota": no protein, water or weight data is said so, never shown as 0', async () => {
    const { view } = setup(weekInput({ entries: weekEntries(2200, null), measurements: [] }));
    await render(view);
    await settle();
    await press(t.howShow);
    expect(screen.getByText(t.proteinNone)).toBeTruthy();
    expect(screen.getByText(t.waterNone)).toBeTruthy();
    expect(screen.getByText(t.weightNone(0))).toBeTruthy();
  });

  it('a failing read: a message for the kind of failure and its own retry button; retrying shows the review', async () => {
    const { view, api } = setup();
    (api.load as jest.Mock).mockRejectedValueOnce(new AdvisorError('offline'));
    await render(view);
    await settle();
    expect(screen.getByText(t.loadOffline)).toBeTruthy();
    await press(t.loadRetry);
    expect(screen.getByText(t.problemLabel)).toBeTruthy();
    expect(screen.queryByText(t.loadOffline)).toBeNull();
  });

  it.each([
    ['auth', t.loadAuth],
    ['failed', t.loadFailed],
  ] as const)('a failed read (%s) has its own message', async (kind, text) => {
    const { view, api } = setup();
    (api.load as jest.Mock).mockRejectedValueOnce(new AdvisorError(kind));
    await render(view);
    await settle();
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('the card writes nothing: it only has a read', async () => {
    const { view, api } = setup();
    await render(view);
    await settle();
    expect(Object.keys(api)).toEqual(['load']);
  });

  it('Sunday 23:30 in Vilnius: the week is not over, the review is still of the week before', async () => {
    jest.setSystemTime(new Date('2027-03-07T21:30:00Z'));
    const { view, api } = setup(() => Promise.resolve(weekInput({ today: '2027-03-07' })));
    await render(view);
    await settle();
    expect(api.load).toHaveBeenCalledWith('2027-03-07');
    expect(screen.getByText(t.range(dateShort('2027-02-22'), dateShort('2027-02-28')))).toBeTruthy();
  });

  it('Monday 00:30 in Vilnius: the week that has just ended', async () => {
    jest.setSystemTime(new Date('2027-03-07T22:30:00Z'));
    const days = WEEK_DAYS.map((_, i) => `2027-03-0${i + 1}`);
    const { view, api } = setup(() => Promise.resolve(weekInput({ today: '2027-03-08', entries: weekEntries(2200, 150, days) })));
    await render(view);
    await settle();
    expect(api.load).toHaveBeenCalledWith('2027-03-08');
    expect(screen.getByText(t.range(dateShort('2027-03-01'), dateShort('2027-03-07')))).toBeTruthy();
  });
});

describe('Pokytis shows the card', () => {
  beforeEach(() => {
    resetTestWorld();
    jest.useFakeTimers({ now: new Date('2027-03-01T10:00:00Z') });
  });
  afterEach(() => jest.useRealTimers());

  const accountWith = (weekReview?: WeekReviewApi) => ({
    targets: { forDay: jest.fn(), save: jest.fn(), saveCalculated: jest.fn() }, usage: { month: jest.fn() }, export: { build: jest.fn() }, goals: { load: jest.fn(), saveProfile: jest.fn(), saveWeight: jest.fn() },
    measurements: fakeMeasurements().api, healthKeys: { address: '', active: jest.fn(), create: jest.fn(), revoke: jest.fn() }, weekReview,
  });

  it('with the real account: the review is on the screen and the weight form stays', async () => {
    await render(<AccountProvider apis={accountWith({ load: jest.fn(async () => weekInput()) })}><TrendsScreen /></AccountProvider>);
    await settle();
    expect(screen.getByText(t.title)).toBeTruthy();
    expect(screen.getByText(lt.trends.logWeight)).toBeTruthy();
  });

  it('without the review api (older wiring) nothing breaks and there is no card', async () => {
    await render(<AccountProvider apis={accountWith(undefined)}><TrendsScreen /></AccountProvider>);
    await settle();
    expect(screen.queryByText(t.title)).toBeNull();
    expect(screen.getByText(lt.trends.logWeight)).toBeTruthy();
  });

  it('a failing review does not hide the weights', async () => {
    await render(<AccountProvider apis={accountWith({ load: jest.fn(async () => { throw new AdvisorError('failed'); }) })}><TrendsScreen /></AccountProvider>);
    await settle();
    expect(screen.getByText(t.loadFailed)).toBeTruthy();
    expect(screen.getByText(lt.weight.noWeightsTitle)).toBeTruthy();
  });

  it('the sketch build (no account) has no review', async () => {
    await render(<TrendsScreen />);
    expect(screen.queryByText(t.title)).toBeNull();
  });
});
