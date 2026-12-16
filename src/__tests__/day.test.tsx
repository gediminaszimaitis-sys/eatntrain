import { act, fireEvent, render, screen } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import { lt } from '@/i18n/lt';
import { store } from '@/mock/store';

import { Confirmation, DAY_BEFORE, resetTestWorld, router, setParams, setSketch, TODAY, YESTERDAY } from '@/test-utils/helpers';

beforeEach(resetTestWorld);

const renderDay = () =>
  render(
    <>
      <DayScreen />
      <Confirmation />
    </>,
  );

describe('Day: layout and wording', () => {
  it('shows things in the agreed order', async () => {
    await renderDay();
    const tree = JSON.stringify(screen.toJSON());
    const order = [lt.day.prev, lt.day.calories, lt.day.protein, lt.day.fat, lt.day.carbs, lt.day.unverified, lt.meals.pusryciai, lt.day.water, lt.day.more].map(
      (s) => tree.indexOf(s),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('shows remaining kcal and protein', async () => {
    await renderDay();
    expect(screen.getByText(/^Liko .* kcal$/)).toBeTruthy();
    expect(screen.getByText(/^Liko .* g$/)).toBeTruthy();
  });

  it('shows unverified kcal on one line', async () => {
    await renderDay();
    expect(screen.getByText('Nepatikrinta: 255 kcal')).toBeTruthy();
    expect(screen.queryByText(lt.day.allVerified)).toBeNull();
  });

  it('says everything is verified only when there are entries and none is unverified', async () => {
    store.removeMany(TODAY, store.entriesOn(TODAY).filter((e) => e.status !== 'verified').map((e) => e.id));
    await renderDay();
    expect(screen.getByText(lt.day.allVerified)).toBeTruthy();
  });

  it('does not say "all verified" when there are no entries', async () => {
    store.removeMany(TODAY, store.entriesOn(TODAY).map((e) => e.id));
    await renderDay();
    expect(screen.queryByText(lt.day.allVerified)).toBeNull();
    expect(screen.queryByText(/Nepatikrinta/)).toBeNull();
    expect(screen.getByText(lt.day.emptyTitle)).toBeTruthy();
  });

  it('also hides "all verified" on a forced empty day', async () => {
    setSketch({ state: 'empty' });
    await renderDay();
    expect(screen.queryByText(lt.day.allVerified)).toBeNull();
  });

  it('hides the extra nutrients until opened', async () => {
    await renderDay();
    expect(screen.queryByText(lt.day.fiber)).toBeNull();
    await fireEvent.press(screen.getByText(lt.day.more));
    expect(screen.getByText(lt.day.fiber)).toBeTruthy();
    expect(screen.getByText(lt.day.salt)).toBeTruthy();
  });

  it('shows "Viršyta 120 kcal" (no negative number) and "Tikslas pasiektas" when over', async () => {
    setSketch({ scenario: 'over' });
    await renderDay();
    expect(screen.getByText(/^Viršyta 120 kcal$/)).toBeTruthy();
    expect(screen.getByText(lt.day.goalReached)).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).not.toContain('\u2212');
  });

  it.each([
    ['loading', lt.states.loading],
    ['error', lt.states.retry],
  ])('shows the %s state', async (state, text) => {
    setSketch({ state });
    await renderDay();
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('retry leaves the forced state', async () => {
    const sketch = setSketch({ state: 'error' })!;
    await renderDay();
    await fireEvent.press(screen.getByText(lt.states.retry));
    expect(sketch.clear).toHaveBeenCalled();
  });
});

describe('Day: moving between days (the day is in the address)', () => {
  it('shows "Šiandien" only when looking at another day', async () => {
    await renderDay();
    expect(screen.queryByText(lt.day.today)).toBeNull();
    expect(screen.getByLabelText(lt.day.next)).toBeDisabled();
  });

  it('previous day sets ?diena= to the day before', async () => {
    await renderDay();
    await fireEvent.press(screen.getByLabelText(lt.day.prev));
    expect(router.setParams).toHaveBeenCalledWith({ diena: YESTERDAY });
  });

  it('shows the day from the address, with "Šiandien" and next day enabled', async () => {
    setParams({ diena: YESTERDAY });
    await renderDay();
    expect(screen.getByText('Antradienis, gruodžio 15 d.')).toBeTruthy();
    expect(screen.getByLabelText(lt.day.next)).toBeEnabled();
    await fireEvent.press(screen.getByLabelText(lt.day.next));
    expect(router.setParams).toHaveBeenLastCalledWith({ diena: undefined }); // next day is today
    await fireEvent.press(screen.getByText(lt.day.today));
    expect(router.setParams).toHaveBeenLastCalledWith({ diena: undefined });
  });

  it('goes two days back to the right date', async () => {
    setParams({ diena: YESTERDAY });
    await renderDay();
    await fireEvent.press(screen.getByLabelText(lt.day.prev));
    expect(router.setParams).toHaveBeenCalledWith({ diena: DAY_BEFORE });
  });

  it('treats a bad or future day in the address as today', async () => {
    setParams({ diena: '2099-01-01' });
    await renderDay();
    expect(screen.getByText('Trečiadienis, gruodžio 16 d.')).toBeTruthy();
    expect(screen.queryByText(lt.day.today)).toBeNull();
  });
});

describe('Day: adding, copying and editing on any day', () => {
  it('opens Įrašyti with the meal from the "+" (today: no day in the link)', async () => {
    await renderDay();
    await fireEvent.press(screen.getByLabelText(`${lt.day.addTo}: ${lt.meals.pietus}`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/irasyti', params: { valgis: 'pietus' } });
  });

  it('a past day can be filled too: the "+" carries the day', async () => {
    setParams({ diena: YESTERDAY });
    await renderDay();
    await fireEvent.press(screen.getByLabelText(`${lt.day.addTo}: ${lt.meals.pietus}`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/irasyti', params: { valgis: 'pietus', diena: YESTERDAY } });
  });

  it('opens an entry in edit mode with its day', async () => {
    setParams({ diena: YESTERDAY });
    await renderDay();
    await fireEvent.press(screen.getByLabelText(`${lt.day.entryOpen}: Lašiša, kepta`));
    const entry = store.entriesOn(YESTERDAY).find((e) => e.foodId === 'lasisa-kepta')!;
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/produktas/lasisa-kepta',
      params: { irasas: entry.id, diena: YESTERDAY },
    });
  });

  it('opens a today entry without a day in the link', async () => {
    await renderDay();
    await fireEvent.press(screen.getByLabelText(`${lt.day.entryOpen}: Bananas`));
    const entry = store.entriesOn(TODAY).find((e) => e.foodId === 'bananas')!;
    expect(router.push).toHaveBeenCalledWith({ pathname: '/produktas/bananas', params: { irasas: entry.id } });
  });

  it('today: copies yesterday into an empty meal, and "Atšaukti" removes the copy', async () => {
    await renderDay();
    const before = store.entriesOn(TODAY).length;
    await fireEvent.press(screen.getByText(lt.day.copyYesterday));
    expect(store.entriesOn(TODAY)).toHaveLength(before + 3); // dinner had 3 items yesterday
    expect(screen.getByText(/Lašiša, kepta/)).toBeTruthy();
    expect(screen.getByText(/Nukopijuota/)).toBeTruthy();
    await fireEvent.press(screen.getByText(lt.common.cancel));
    expect(store.entriesOn(TODAY)).toHaveLength(before);
  });

  it('another day: "Kopijuoti" takes the day before the one shown', async () => {
    store.addEntry(DAY_BEFORE, { meal: 'uzkandziai', foodId: 'obuolys', grams: 150, status: 'verified' });
    setParams({ diena: YESTERDAY });
    await renderDay();
    // yesterday has no snack; the day before it has one
    expect(screen.queryByText(lt.day.copyYesterday)).toBeNull();
    await fireEvent.press(screen.getByText(lt.day.copyPrevious));
    const copied = store.entriesOn(YESTERDAY).filter((e) => e.meal === 'uzkandziai');
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatchObject({ foodId: 'obuolys', grams: 150 });
  });

  it('offers no copy when the previous day has nothing for that meal', async () => {
    setParams({ diena: DAY_BEFORE });
    await renderDay();
    expect(screen.queryByText(lt.day.copyPrevious)).toBeNull();
    expect(screen.queryByText(lt.day.copyYesterday)).toBeNull();
  });

  it('adds water to the shown day, and undo takes it back', async () => {
    setParams({ diena: YESTERDAY });
    await renderDay();
    const before = store.waterOn(YESTERDAY);
    await fireEvent.press(screen.getByLabelText(lt.day.addWater));
    expect(store.waterOn(YESTERDAY)).toBe(before + 250);
    expect(store.waterOn(TODAY)).toBe(750);
    await fireEvent.press(screen.getByText(lt.common.cancel));
    expect(store.waterOn(YESTERDAY)).toBe(before);
  });
});

describe('Day: after midnight', () => {
  it('shows the new "today" (no "Šiandien" button, no past-day look) once the day changes', async () => {
    await renderDay();
    expect(screen.getByText(/gruodžio\s16\sd\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: lt.day.today })).toBeNull();
    await act(async () => store.refreshToday(new Date('2026-12-16T22:30:00Z')));
    expect(screen.getByText(/gruodžio\s17\sd\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: lt.day.today })).toBeNull(); // still "today", just a new one
  });

  it('a past day stays that day, and "Šiandien" now goes to the new today', async () => {
    setParams({ diena: TODAY });
    await renderDay();
    expect(screen.queryByRole('button', { name: lt.day.today })).toBeNull();
    await act(async () => store.refreshToday(new Date('2026-12-16T22:30:00Z')));
    expect(screen.getByRole('button', { name: lt.day.today })).toBeTruthy(); // 16th is now a past day
    await fireEvent.press(screen.getByRole('button', { name: lt.day.today }));
    expect(router.setParams).toHaveBeenLastCalledWith({ diena: undefined });
  });
});
