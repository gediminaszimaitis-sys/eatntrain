import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import { mealSums } from '@/features/diary/meal-sums';
import { dateTiny } from '@/features/eat/day-label';
import { lt } from '@/i18n/lt';
import { createSketchDiary } from '@/mock/sketch-sources';
import { store } from '@/mock/store';

import { Confirmation, DAY_BEFORE, resetTestWorld, router, setParams, setSketch, TODAY, YESTERDAY } from '@/test-utils/helpers';

// The sketch build ("BANDYMŲ APLINKA") shows the SAME Day screen as the real app, fed with example data (src/mock/sketch-sources.ts).
// What the real source does (database, errors, the dishes, the editor's details) is tested in diary-live, copy-screens and dish-day.
// only the clock's date is fixed (to the sketch memory's "today"); timers and promises run for real
const ONLY_DATE = ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] as const;
beforeEach(() => {
  resetTestWorld();
  jest.useFakeTimers({ now: new Date('2026-12-16T10:00:00Z'), doNotFake: [...ONLY_DATE] });
});
afterEach(() => jest.useRealTimers());

const renderDay = async () => {
  await render(
    <>
      <DayScreen />
      <Confirmation />
    </>,
  );
  await screen.findByTestId('day-header');
};
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('Day in the sketch: the one Day screen', () => {
  it('has the compact header, the meals with sums, the water and weight tiles and the extra nutrients, in this order', async () => {
    await renderDay();
    const tree = JSON.stringify(screen.toJSON());
    const order = ['day-header', lt.meals.pusryciai, 'tile-water', lt.day.more].map((s) => tree.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const id of ['tile-kcal', 'tile-protein', 'tile-fat', 'tile-carbs', 'tile-water', 'tile-weight']) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.getAllByTestId('meal-sums')).toHaveLength(3); // breakfast, lunch, snacks: the dinner has nothing yet
  });

  it('shows the example day: eaten kcal in the kcal tile, the photo / text buttons, and the example entries', async () => {
    await renderDay();
    expect(screen.getByLabelText(new RegExp(`^${lt.day.calories} .* iš 2.?300 kcal`))).toBeTruthy();
    expect(screen.getByRole('button', { name: new RegExp(lt.photo.button) })).toBeTruthy();
    expect(screen.getByLabelText(`${lt.live.editEntry}: Bananas`)).toBeTruthy();
  });

  it('an empty meal says so; the meal sums of a meal with an unknown value show "–" and "Žinoma N iš M", never 0', async () => {
    setParams({ diena: YESTERDAY }); // yesterday's lunch is the cepelinai, whose fat is unknown
    await renderDay();
    const lunch = within(screen.getAllByTestId('meal-sums')[1]);
    expect(lunch.getByText(lt.dayHeader.unknownValue, { exact: false })).toBeTruthy();
    expect(lunch.getByText(lt.live.knownOf(0, 1))).toBeTruthy();
    expect(lunch.queryByText(/^R 0/)).toBeNull();
  });

  it('mealSums adds only what is known and counts the entries that know all four values', async () => {
    const day = await createSketchDiary().day(YESTERDAY);
    const lunch = mealSums(day.entries.filter((e) => e.meal === 'pietus'));
    expect(lunch.fat).toEqual({ sum: null, known: 0, total: 1 });
    expect(lunch.protein.sum).toBeCloseTo(18);
    expect(lunch.known).toBe(0);
    expect(lunch.total).toBe(1);
    expect(mealSums([])).toMatchObject({ known: 0, total: 0 });
  });

  it('a day without entries: the empty state with its button, no sums, "all verified" never', async () => {
    store.removeMany(TODAY, store.entriesOn(TODAY).map((e) => e.id));
    await renderDay();
    expect(screen.getByText(lt.live.emptyDayTitle)).toBeTruthy();
    expect(screen.queryByTestId('meal-sums')).toBeNull();
    expect(screen.queryByText(lt.day.allVerified)).toBeNull();
  });

  it('a forced empty day (?busena=tuscia) is the same empty state', async () => {
    setSketch({ state: 'empty' });
    await renderDay();
    expect(screen.getByText(lt.live.emptyDayTitle)).toBeTruthy();
    expect(screen.getByTestId('day-header')).toBeTruthy();
  });

  it('hides the extra nutrients until opened', async () => {
    await renderDay();
    expect(screen.queryByText(lt.day.fiber)).toBeNull();
    await fireEvent.press(screen.getByText(lt.day.more));
    expect(screen.getByText(lt.day.fiber)).toBeTruthy();
    expect(screen.getByText(lt.day.salt)).toBeTruthy();
  });

  it('the "over" scenario shows the exceeded kcal as an icon and "+N %" in the tile and "Viršyta 120 kcal" in the details', async () => {
    setSketch({ scenario: 'over' });
    await renderDay();
    expect(screen.getByTestId('over-kcal')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tile-kcal'));
    expect(await screen.findByText(/^Viršyta 120 kcal$/)).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).not.toContain('\u2212');
  });

  it.each([
    ['loading', lt.states.loading],
    ['error', lt.states.retry],
  ])('shows the forced %s state', async (state, text) => {
    setSketch({ state });
    await render(<DayScreen />);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('retry leaves the forced state', async () => {
    const sketch = setSketch({ state: 'error' })!;
    await render(<DayScreen />);
    await fireEvent.press(screen.getByText(lt.states.retry));
    expect(sketch.clear).toHaveBeenCalled();
  });
});

describe('Day in the sketch: moving between days (the day is in the address)', () => {
  it('shows "Šiandien" only when looking at another day; the next day (a plan) can be looked at from today', async () => {
    await renderDay();
    expect(screen.queryByTestId('day-today')).toBeNull();
    expect(screen.getByLabelText(lt.day.next)).toBeEnabled();
  });

  it('previous day sets ?diena= to the day before', async () => {
    await renderDay();
    await fireEvent.press(screen.getByLabelText(lt.day.prev));
    expect(router.setParams).toHaveBeenCalledWith({ diena: YESTERDAY, taisyti: undefined });
  });

  it('shows the day from the address with its entries, "Šiandien" and next day on', async () => {
    setParams({ diena: YESTERDAY });
    await renderDay();
    expect(screen.getByText('Antr., gruodžio 15 d.')).toBeTruthy();
    expect(screen.getByLabelText(`${lt.live.editEntry}: Lašiša, kepta`)).toBeTruthy();
    expect(screen.getByLabelText(lt.day.next)).toBeEnabled();
    await fireEvent.press(screen.getByTestId('day-today'));
    expect(router.setParams).toHaveBeenLastCalledWith({ diena: undefined, taisyti: undefined });
  });

  it('goes two days back to the right date', async () => {
    setParams({ diena: YESTERDAY });
    await renderDay();
    await fireEvent.press(screen.getByLabelText(lt.day.prev));
    expect(router.setParams).toHaveBeenCalledWith({ diena: DAY_BEFORE, taisyti: undefined });
  });

  it('a day far in the future in the address falls back to today', async () => {
    setParams({ diena: '2099-01-01' });
    await renderDay();
    expect(screen.getByText('Trečiadienis, gruodžio 16 d.')).toBeTruthy();
  });
});

describe('Day in the sketch: adding, copying and editing', () => {
  it('opens Įrašyti with the meal from the "+" (today: no day in the link; a past day carries the day)', async () => {
    await renderDay();
    await fireEvent.press(screen.getByLabelText(`${lt.live.addToMeal}: ${lt.meals.pietus}`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/irasyti', params: { valgis: 'pietus' } });
  });

  it('a past day can be filled too: the "+" carries the day', async () => {
    setParams({ diena: YESTERDAY });
    await renderDay();
    await fireEvent.press(screen.getByLabelText(`${lt.live.addToMeal}: ${lt.meals.pietus}`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/irasyti', params: { valgis: 'pietus', diena: YESTERDAY } });
  });

  it('what is logged on Įrašyti shows on the Day at once, and "Atšaukti" removes it again', async () => {
    await renderDay();
    expect(screen.queryByLabelText(`${lt.live.editEntry}: Kiaušinis virtas`)).toBeNull();
    let id = '';
    await act(async () => {
      id = store.addEntry(TODAY, { meal: 'pusryciai', foodId: 'kiausinis-virtas', grams: 120, status: 'verified' }).id;
    });
    expect(await screen.findByLabelText(`${lt.live.editEntry}: Kiaušinis virtas`)).toBeTruthy();
    await act(async () => store.removeMany(TODAY, [id]));
    await settle();
    expect(screen.queryByLabelText(`${lt.live.editEntry}: Kiaušinis virtas`)).toBeNull();
  });

  it('an entry opens its editor in place; saving changes it, deleting offers "Atšaukti" that puts it back where it was', async () => {
    await renderDay();
    const banana = store.entriesOn(TODAY).find((e) => e.foodId === 'bananas')!;
    const order = store.entriesOn(TODAY).map((e) => e.id);
    await fireEvent.press(screen.getByLabelText(`${lt.live.editEntry}: Bananas`));
    await fireEvent.changeText(screen.getByLabelText(lt.live.gramsLabel), '150');
    await fireEvent.press(screen.getByRole('button', { name: lt.live.save }));
    await settle();
    expect(store.findEntry(TODAY, banana.id)).toMatchObject({ grams: 150 });
    expect(screen.getByText(lt.live.saved)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(`${lt.live.editEntry}: Bananas`));
    await fireEvent.press(screen.getByRole('button', { name: lt.live.remove }));
    await settle();
    expect(store.findEntry(TODAY, banana.id)).toBeUndefined();
    await fireEvent.press(screen.getByText(lt.common.cancel));
    await settle();
    expect(store.entriesOn(TODAY).map((e) => e.id)).toEqual(order);
  });

  it('copies yesterday\'s dinner into today\'s empty dinner after showing what will be added; "Atšaukti" removes the copy', async () => {
    await renderDay();
    const before = store.entriesOn(TODAY).length;
    await fireEvent.press(screen.getByRole('button', { name: lt.copy.asDayAria(dateTiny(YESTERDAY), lt.meals.vakariene.toLowerCase()) }));
    expect(store.entriesOn(TODAY)).toHaveLength(before); // nothing is written before "Pridėti"
    await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${lt.copy.confirm(3, 'įrašai')}`) }));
    await settle();
    expect(store.entriesOn(TODAY)).toHaveLength(before + 3);
    expect(await screen.findByLabelText(`${lt.live.editEntry}: Lašiša, kepta`)).toBeTruthy();
    await fireEvent.press(screen.getByText(lt.common.cancel));
    await settle();
    expect(store.entriesOn(TODAY)).toHaveLength(before);
  });
});

describe('Day in the sketch: water and weight tiles', () => {
  it('water: the drunk amount and the goal, the detailed view opens in place, one tap adds a portion and "Atšaukti" takes it back', async () => {
    await renderDay();
    const tile = screen.getByTestId('tile-water');
    expect(within(tile).getByText('750')).toBeTruthy();
    expect(within(tile).getByText('/ 2\u00a0000\u00a0ml')).toBeTruthy();
    expect(screen.queryByRole('button', { name: lt.water.addAria(250) })).toBeNull();
    await fireEvent.press(tile);
    await fireEvent.press(await screen.findByRole('button', { name: lt.water.addAria(250) }));
    await settle();
    expect(within(screen.getByTestId('tile-water')).getByText('1\u00a0000')).toBeTruthy();
    await fireEvent.press(screen.getByText(lt.common.cancel));
    await settle();
    expect(within(screen.getByTestId('tile-water')).getByText('750')).toBeTruthy();
  });

  it('water over the goal says it with an icon and words, not colour alone', async () => {
    store.addMeasurement({ clientId: 'big', kind: 'water', amount: 1500, localDate: TODAY });
    await renderDay();
    expect(await screen.findByTestId('over-water')).toBeTruthy();
    expect(screen.getByLabelText(/viršyta/)).toBeTruthy();
  });

  it('weight: the latest weighing and its day; a tap opens the form, saving shows the new weight on the tile', async () => {
    await renderDay();
    const tile = await screen.findByTestId('tile-weight');
    expect(within(tile).getByText('84,3')).toBeTruthy();
    expect(within(tile).getByText(lt.dayTiles.weightUnit(dateTiny('2026-12-13')))).toBeTruthy();
    await fireEvent.press(tile);
    await fireEvent.changeText(await screen.findByLabelText(lt.trends.weightLabel), '83,9');
    await fireEvent.press(screen.getByRole('button', { name: lt.common.save }));
    await settle();
    expect(within(screen.getByTestId('tile-weight')).getByText('83,9')).toBeTruthy();
    expect(screen.queryByLabelText(lt.trends.weightLabel)).toBeNull(); // the sheet closed
  });

  it('weight: no weighing yet says "Nėra svorio" and offers to log one', async () => {
    for (const m of store.getState().measurements.filter((x) => x.kind === 'weight')) store.setMeasurementDeleted(m.id, true);
    await renderDay();
    const tile = await screen.findByTestId('tile-weight');
    expect(within(tile).getByText(lt.dayTiles.noWeight)).toBeTruthy();
    expect(within(tile).getByText(lt.trends.logWeight)).toBeTruthy();
    expect(within(tile).queryByText(/^0/)).toBeNull();
  });
});

describe('Day in the sketch: after midnight', () => {
  it('shows the new "today" (no "Šiandien" button) once the day changes', async () => {
    await renderDay();
    expect(screen.getByText(/gruodžio\s16\sd\./)).toBeTruthy();
    await act(async () => store.refreshToday(new Date('2026-12-16T22:30:00Z')));
    expect(screen.getByText(/gruodžio\s17\sd\./)).toBeTruthy();
    expect(screen.queryByTestId('day-today')).toBeNull();
  });

  it('a past day stays that day, and "Šiandien" now goes to the new today', async () => {
    setParams({ diena: TODAY });
    await renderDay();
    expect(screen.queryByTestId('day-today')).toBeNull();
    jest.setSystemTime(new Date('2026-12-16T22:30:00Z'));
    await act(async () => store.refreshToday());
    await fireEvent.press(screen.getByTestId('day-today')); // the 16th is a past day now
    expect(router.setParams).toHaveBeenLastCalledWith({ diena: undefined, taisyti: undefined });
  });
});
