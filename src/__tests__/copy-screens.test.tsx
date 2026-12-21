import { act, fireEvent, render, screen } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import { DiaryError, type DiaryApi } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { DiaryProvider } from '@/features/diary/diary-context';
import { FoodsProvider } from '@/features/foods/foods-context';
import { lt } from '@/i18n/lt';
import { Confirmation, resetTestWorld, router, setParams } from '@/test-utils/helpers';
import { entry, fakeDiary } from '@/test-utils/fake-diary';

// 2026-12-16 12:00 in Vilnius (UTC+2); the day before is 2026-12-15
const NOON = new Date('2026-12-16T10:00:00Z');
const foodsApi = (): FoodsApi => ({ search: jest.fn().mockResolvedValue([]), get: jest.fn().mockResolvedValue(null) });
const ui = (diary: DiaryApi) => (
  <FoodsProvider api={foodsApi()}>
    <DiaryProvider api={diary}>
      <DayScreen />
      <Confirmation />
    </DiaryProvider>
  </FoodsProvider>
);
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(0); });
const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await settle();
};
const open = async (d: ReturnType<typeof fakeDiary>, params: Record<string, string> = {}) => {
  setParams(params);
  await render(ui(d.api));
  await settle();
};

// a new set for every test: the fake diary changes the objects it is given (deleted flags)
const yesterdayLunch = () => [
  entry({ id: 'y1', name: 'Sriuba', meal: 'pietus', localDate: '2026-12-15', grams: 300, kcal: 150 }),
  entry({ id: 'y2', name: 'Duona', meal: 'pietus', localDate: '2026-12-15', grams: 50, kcal: 130 }),
  entry({ id: 'y3', name: 'Kava', meal: 'pusryciai', localDate: '2026-12-15', grams: null, kcal: null }),
];
const asLunch = lt.copy.asDayAria('gruod. 15', 'pietūs');

beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: NOON });
});
afterEach(() => jest.useRealTimers());

describe('"Kaip gruod. 15" (copy a meal from the day before): two presses', () => {
  it('names the day (not "vakar") and appears only for a meal the day before had', async () => {
    const d = fakeDiary(yesterdayLunch());
    await open(d);
    expect(screen.getByRole('button', { name: asLunch })).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.copy.asDayAria('gruod. 15', 'pusryčiai') })).toBeTruthy();
    expect(screen.queryByRole('button', { name: lt.copy.asDayAria('gruod. 15', 'vakarienė') })).toBeNull(); // nothing to copy there
    expect(screen.getAllByText('Kaip gruod. 15').length).toBeGreaterThan(0);
  });

  it('shows what will be added BEFORE anything is written, then one press copies and "Atšaukti" removes only the copies', async () => {
    const d = fakeDiary(yesterdayLunch());
    await open(d);
    await press(asLunch);
    expect(d.api.copyEntries).not.toHaveBeenCalled();
    expect(screen.getByText(lt.copy.willAdd(2, 'įrašai'))).toBeTruthy();
    expect(screen.getByText(lt.copy.targetLine('šiandien', 'Pietūs'))).toBeTruthy();
    expect(screen.getByText(new RegExp('≈ 280'))).toBeTruthy();
    expect(screen.getByText(lt.copy.existingNone)).toBeTruthy();

    await press(lt.copy.confirm(2, 'įrašai')); // the second press
    expect(d.api.copyEntries).toHaveBeenCalledTimes(1);
    const req = d.api.copyEntries.mock.calls[0][0];
    expect(req).toMatchObject({ sourceIds: ['y1', 'y2'], localDate: '2026-12-16', meal: 'pietus' });
    expect(screen.getByText(`✓ ${lt.copy.done(2, 'įrašai', 'šiandien, pietūs')}`)).toBeTruthy();
    expect(d.rows.filter((e) => e.localDate === '2026-12-16' && !e.deleted).map((e) => e.name)).toEqual(['Sriuba', 'Duona']);
    expect(screen.getAllByText('Sriuba').length).toBe(1);

    await press(lt.common.cancel);
    expect(d.api.deleteBatch).toHaveBeenCalledWith(req.batchId);
    expect(d.rows.filter((e) => e.localDate === '2026-12-16' && !e.deleted)).toHaveLength(0);
    expect(d.rows.filter((e) => e.localDate === '2026-12-15' && !e.deleted)).toHaveLength(3); // the originals are untouched
    expect(screen.getByText(`✓ ${lt.copy.undone}`)).toBeTruthy();
  });

  it('says how many entries the meal already has: the copy is added to them', async () => {
    const d = fakeDiary([...yesterdayLunch(), entry({ id: 't1', name: 'Obuolys', meal: 'pietus', localDate: '2026-12-16', kcal: 50 })]);
    await open(d);
    await press(asLunch);
    expect(screen.getByText(lt.copy.existingMeal(1, 'įrašas'))).toBeTruthy();
  });

  it('warns before copying when the link to a product is cut (the unit changed), and still copies', async () => {
    const d = fakeDiary(yesterdayLunch(), { cutLinks: ['y2'] });
    await open(d);
    await press(asLunch);
    expect(screen.getByText(`⚠ ${lt.copy.linkCut(1, 'įrašas')}`)).toBeTruthy();
    expect(screen.getByText(lt.copy.linkCutHint)).toBeTruthy();
    await press(lt.copy.confirm(2, 'įrašai'));
    expect(d.api.copyEntries).toHaveBeenCalledTimes(1);
  });

  it('an entry that is gone: nothing can be copied, the button is off and the day is read again', async () => {
    const d = fakeDiary(yesterdayLunch());
    await open(d);
    d.rows.find((e) => e.id === 'y1')!.deleted = true;
    await press(asLunch);
    expect(screen.getByText(`⚠ ${lt.copy.gone}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: lt.copy.confirm(2, 'įrašai') }).props.accessibilityState.disabled).toBe(true);
  });

  it('a failed copy writes nothing, says so, and the retry carries the SAME batch id (no duplicates)', async () => {
    const d = fakeDiary(yesterdayLunch());
    d.api.copyEntries.mockRejectedValueOnce(new DiaryError('offline'));
    await open(d);
    await press(asLunch);
    await press(lt.copy.confirm(2, 'įrašai'));
    expect(screen.getByText(`⚠ ${lt.copy.offline}`)).toBeTruthy();
    expect(d.rows.filter((e) => e.localDate === '2026-12-16')).toHaveLength(0);
    await press(lt.copy.confirm(2, 'įrašai'));
    const [first, second] = d.api.copyEntries.mock.calls.map((c) => c[0].batchId);
    expect(second).toBe(first);
    expect(d.rows.filter((e) => e.localDate === '2026-12-16')).toHaveLength(2);
  });

  it('two presses at once send ONE copy (and any second request would carry the same batch id)', async () => {
    const d = fakeDiary(yesterdayLunch());
    await open(d);
    await press(asLunch);
    const confirm = screen.getByRole('button', { name: lt.copy.confirm(2, 'įrašai') });
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    await settle();
    expect(d.api.copyEntries).toHaveBeenCalledTimes(1);
    expect(d.rows.filter((e) => e.localDate === '2026-12-16' && !e.deleted)).toHaveLength(2);
    // and the database side: the same batch asked again gives the same two copies, no new ones
    const req = d.api.copyEntries.mock.calls[0][0];
    await d.api.copyEntries(req);
    expect(d.rows.filter((e) => e.localDate === '2026-12-16' && !e.deleted)).toHaveLength(2);
  });

  it('"Atsisakyti" closes the panel and writes nothing', async () => {
    const d = fakeDiary(yesterdayLunch());
    await open(d);
    await press(asLunch);
    await press(lt.copy.cancel);
    expect(screen.queryByTestId('copy-panel')).toBeNull();
    expect(d.api.copyEntries).not.toHaveBeenCalled();
  });
});

describe('"Kopijuoti į…" (copy a meal to another day or meal)', () => {
  const today = [entry({ id: 't1', name: 'Pietų sriuba', meal: 'pietus', localDate: '2026-12-16', grams: 300, kcal: 150 })];

  it('copies into tomorrow, marks it plainly as a plan, and the future day shows the entry', async () => {
    const d = fakeDiary(today);
    await open(d);
    await press(lt.copy.copyToAria('pietūs'));
    expect(screen.getByRole('radio', { name: /Rytoj/, checked: true })).toBeTruthy(); // a copy from today goes to tomorrow at first
    expect(screen.getByText(lt.copy.planTag)).toBeTruthy();
    expect(screen.getByText(lt.copy.planHint)).toBeTruthy();
    await press(lt.copy.confirm(1, 'įrašas'));
    expect(d.api.copyEntries.mock.calls[0][0]).toMatchObject({ sourceIds: ['t1'], localDate: '2026-12-17', meal: 'pietus' });
    expect(d.rows.find((e) => e.localDate === '2026-12-17')).toMatchObject({ name: 'Pietų sriuba', grams: 300, kcal: 150 });
  });

  it('the person may pick another meal for the copy', async () => {
    const d = fakeDiary(today);
    await open(d);
    await press(lt.copy.copyToAria('pietūs'));
    await fireEvent.press(screen.getByRole('radio', { name: 'Vakarienė' }));
    await settle();
    expect(screen.getByText(lt.copy.targetLine('ketvirtadienis, gruodžio 17 d.', 'Vakarienė'))).toBeTruthy();
    await press(lt.copy.confirm(1, 'įrašas'));
    expect(d.api.copyEntries.mock.calls[0][0]).toMatchObject({ localDate: '2026-12-17', meal: 'vakariene' });
  });

  it('a whole day goes meal by meal (meal = null) and counts all the entries', async () => {
    const d = fakeDiary([...today, entry({ id: 't2', name: 'Kava', meal: 'pusryciai', localDate: '2026-12-16', grams: null, kcal: null })]);
    await open(d);
    await press(lt.copy.copyDay);
    expect(screen.getByText(lt.copy.targetDayMeals)).toBeTruthy();
    expect(screen.getByText(lt.copy.willAdd(2, 'įrašai'))).toBeTruthy();
    await press(lt.copy.confirm(2, 'įrašai'));
    expect(d.api.copyEntries.mock.calls[0][0]).toMatchObject({ sourceIds: ['t1', 't2'], localDate: '2026-12-17', meal: null });
  });
});

describe('an empty day and the day before', () => {
  it('an empty day offers the whole day before, named by its date', async () => {
    const d = fakeDiary(yesterdayLunch());
    await open(d);
    expect(screen.getByRole('button', { name: lt.copy.wholeDayAsDay('gruod. 15') })).toBeTruthy();
    await press(lt.copy.wholeDayAsDay('gruod. 15'));
    expect(screen.getByText(lt.copy.willAdd(3, 'įrašai'))).toBeTruthy();
    await press(lt.copy.confirm(3, 'įrašai'));
    expect(d.api.copyEntries.mock.calls[0][0]).toMatchObject({ sourceIds: ['y1', 'y2', 'y3'], localDate: '2026-12-16', meal: null });
  });

  it('no entries the day before: no copy button, the old empty state stays', async () => {
    const d = fakeDiary();
    await open(d);
    expect(screen.queryByRole('button', { name: /Kaip gruod|Visa diena kaip/ })).toBeNull();
    expect(screen.getByText(lt.live.emptyDayTitle)).toBeTruthy();
  });

  it('the day before could not be read: the buttons are simply not there (the day itself works)', async () => {
    const d = fakeDiary([entry({ id: 't1', meal: 'pietus', localDate: '2026-12-16' })]);
    const original = d.api.day.getMockImplementation()!;
    d.api.day.mockImplementation(async (day: string) => {
      if (day === '2026-12-15') throw new DiaryError('offline');
      return original(day);
    });
    await open(d);
    expect(screen.getByText('Kiaušinis (visas), žalias')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Kaip gruod/ })).toBeNull();
  });
});

describe('a day in the future (a plan)', () => {
  it('is shown plainly as a plan, has no "+" and no photo button, but its entries can be corrected', async () => {
    const d = fakeDiary([entry({ id: 'f1', name: 'Planuota vakarienė', meal: 'vakariene', localDate: '2026-12-18' })]);
    await open(d, { diena: '2026-12-18' });
    expect(screen.getByText(lt.copy.futureBanner)).toBeTruthy();
    expect(screen.getByText('Planuota vakarienė')).toBeTruthy();
    expect(screen.queryByRole('button', { name: new RegExp(lt.live.addToMeal) })).toBeNull();
    expect(screen.queryByRole('button', { name: lt.photo.button })).toBeNull();
    expect(screen.getByRole('button', { name: new RegExp(lt.live.editEntry) })).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });
  it('plan entries are not today: they do not change the sums or the goal left of today', async () => {
    const d = fakeDiary([
      entry({ id: 'a', localDate: '2026-12-16', kcal: 143 }),
      entry({ id: 'p', name: 'Planuota', localDate: '2026-12-17', kcal: 2000 }),
    ]);
    await open(d);
    expect(d.api.day).toHaveBeenCalledWith('2026-12-16');
    expect(screen.getAllByText(/143/).length).toBeGreaterThan(0);
    expect(screen.queryByText('Planuota')).toBeNull();
    expect(screen.queryByText(/2\s?143|2000/)).toBeNull();
  });
  it('an empty future day says so and offers nothing to log', async () => {
    const d = fakeDiary();
    await open(d, { diena: '2026-12-18' });
    expect(screen.getByText(lt.copy.emptyFutureTitle)).toBeTruthy();
    expect(screen.queryByText(lt.live.emptyDayAction)).toBeNull();
  });
  it('a day more than a year ahead falls back to today', async () => {
    const d = fakeDiary();
    await open(d, { diena: '2030-01-01' });
    expect(screen.queryByText(lt.copy.futureBanner)).toBeNull();
  });
});
