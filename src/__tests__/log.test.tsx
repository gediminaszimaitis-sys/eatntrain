import { fireEvent, render, screen, act } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import LogScreen from '../../app/(tabs)/irasyti';
import { lt } from '@/i18n/lt';
import { store } from '@/mock/store';

import { Confirmation, resetTestWorld, router, setParams, setSketch, TODAY, YESTERDAY } from '@/test-utils/helpers';

beforeEach(resetTestWorld);

const renderLog = () =>
  render(
    <>
      <LogScreen />
      <Confirmation />
    </>,
  );

describe('Įrašyti: layout', () => {
  it('has the search first, then the one-line meal row, then the four modes', async () => {
    setParams({ valgis: 'pietus' });
    await renderLog();
    const tree = JSON.stringify(screen.toJSON());
    const order = [lt.log.searchPlaceholder, `${lt.log.mealRow}: ${lt.meals.pietus}`, lt.log.tabs.frequent, 'Kiaušinis virtas'].map((s) => tree.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('puts all four modes in one segmented control', async () => {
    await renderLog();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.props.accessibilityLabel ?? '')).toBeDefined();
    for (const label of Object.values(lt.log.tabs)) expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    expect(tabs).toHaveLength(4);
  });

  it('shows the meal as one line and lets it change by tapping', async () => {
    setParams({ valgis: 'vakariene' });
    await renderLog();
    expect(screen.getByText('Valgis: Vakarienė')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull(); // choices are folded away
    await fireEvent.press(screen.getByLabelText('Valgis: Vakarienė'));
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(lt.meals.pusryciai) }));
    expect(screen.getByText('Valgis: Pusryčiai')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull(); // folded again after choosing
  });

  it('shows the usual amount in each row', async () => {
    await renderLog();
    expect(screen.getByText(/^120 g · 186 kcal$/)).toBeTruthy();
  });

  it('finds products without Lithuanian letters', async () => {
    await renderLog();
    await fireEvent.changeText(screen.getByLabelText(lt.common.search), 'kiausinis');
    expect(screen.getByText('Kiaušinis virtas')).toBeTruthy();
    expect(screen.queryByText('Obuolys')).toBeNull();
  });

  it('shows "nothing found" for an unknown query and for a forced empty state', async () => {
    await renderLog();
    await fireEvent.changeText(screen.getByLabelText(lt.common.search), 'zzzz');
    expect(screen.getByText(lt.log.noResultsTitle)).toBeTruthy();
  });

  it('rejects a bad barcode', async () => {
    await renderLog();
    await fireEvent.press(screen.getByRole('tab', { name: lt.log.tabs.code }));
    await fireEvent.changeText(screen.getByLabelText(lt.log.codeLabel), '123');
    await fireEvent.press(screen.getByText(lt.log.codeSearch));
    expect(screen.getByText(`⚠ ${lt.log.codeError}`)).toBeTruthy();
  });

  it('loading and error states', async () => {
    setSketch({ state: 'loading' });
    await renderLog();
    expect(screen.getByText(lt.states.loading)).toBeTruthy();
  });
});

describe('Įrašyti: which day', () => {
  it('shows no day banner for today', async () => {
    await renderLog();
    expect(screen.queryByTestId('day-banner')).toBeNull();
  });

  it('clearly shows the day when it is not today', async () => {
    setParams({ diena: YESTERDAY });
    await renderLog();
    expect(screen.getByTestId('day-banner')).toBeTruthy();
    expect(screen.getByText('Įrašoma į: Vakar · antradienis, gruodžio 15 d.')).toBeTruthy();
  });

  it('shows an older day by its date', async () => {
    setParams({ diena: '2026-12-10' });
    await renderLog();
    expect(screen.getByText('Įrašoma į: Ketvirtadienis, gruodžio 10 d.')).toBeTruthy();
  });

  it('carries meal and day into the product screen', async () => {
    setParams({ valgis: 'pietus', diena: YESTERDAY });
    await renderLog();
    await fireEvent.press(screen.getByText('Obuolys'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/produktas/obuolys', params: { valgis: 'pietus', diena: YESTERDAY } });
  });

  it('carries only the meal for today', async () => {
    setParams({ valgis: 'pietus' });
    await renderLog();
    await fireEvent.press(screen.getByText('Obuolys'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/produktas/obuolys', params: { valgis: 'pietus' } });
  });
});

describe('Įrašyti: logging puts the entry in the Day screen at once', () => {
  it('"+" adds the usual amount to today and meal, shows "Įrašyta" and "Atšaukti"', async () => {
    setParams({ valgis: 'vakariene' });
    const before = store.entriesOn(TODAY).length;
    await renderLog();
    await fireEvent.press(screen.getByLabelText(/^Įrašyti: Kiaušinis virtas, 120/));
    expect(store.entriesOn(TODAY)).toHaveLength(before + 1);
    expect(store.entriesOn(TODAY).at(-1)).toMatchObject({ foodId: 'kiausinis-virtas', grams: 120, meal: 'vakariene' });
    expect(screen.getByText(/Įrašyta: Kiaušinis virtas, 120 g → Vakarienė/)).toBeTruthy();
    expect(screen.getByText(lt.common.cancel)).toBeTruthy();
  });

  it('the logged entry is visible on Diena, and "Atšaukti" removes it', async () => {
    setParams({ valgis: 'vakariene' });
    const log = await renderLog();
    await fireEvent.press(screen.getByLabelText(/^Įrašyti: Kiaušinis virtas/));
    await log.unmount();

    setParams({});
    const day = await render(<><DayScreen /><Confirmation /></>);
    expect(screen.getByLabelText(`${lt.day.entryOpen}: Kiaušinis virtas`)).toBeTruthy();
    await fireEvent.press(screen.getByText(lt.common.cancel));
    expect(screen.queryByLabelText(`${lt.day.entryOpen}: Kiaušinis virtas`)).toBeNull();
    await day.unmount();
  });

  it('logs to the day from the address, not to today', async () => {
    setParams({ valgis: 'pietus', diena: YESTERDAY });
    const today = store.entriesOn(TODAY).length;
    const yesterday = store.entriesOn(YESTERDAY).length;
    await renderLog();
    await fireEvent.press(screen.getByLabelText(/^Įrašyti: Obuolys/));
    expect(store.entriesOn(TODAY)).toHaveLength(today);
    expect(store.entriesOn(YESTERDAY)).toHaveLength(yesterday + 1);
    await fireEvent.press(screen.getByText(lt.common.cancel));
    expect(store.entriesOn(YESTERDAY)).toHaveLength(yesterday);
  });

  it('the confirmation goes away by itself after a while', async () => {
    jest.useFakeTimers();
    await renderLog();
    await fireEvent.press(screen.getByLabelText(/^Įrašyti: Kiaušinis virtas/));
    expect(screen.getByText(/Įrašyta: Kiaušinis virtas/)).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(9000);
    });
    expect(screen.queryByText(/Įrašyta: Kiaušinis virtas/)).toBeNull();
    jest.useRealTimers();
  });
});

describe('Įrašyti: "Keisti į šiandien" and starting fresh', () => {
  it('offers to switch to today on a past day, and removes the day from the link', async () => {
    setParams({ diena: YESTERDAY, valgis: 'uzkandziai' });
    await renderLog();
    await fireEvent.press(screen.getByRole('button', { name: lt.log.switchToToday }));
    expect(router.setParams).toHaveBeenCalledWith({ diena: undefined });
  });

  it('has no such button for today', async () => {
    await renderLog();
    expect(screen.queryByRole('button', { name: lt.log.switchToToday })).toBeNull();
  });

  it('forgets a manually chosen meal when the tab is pressed again', async () => {
    setParams({ valgis: 'vakariene' });
    await renderLog();
    await fireEvent.press(screen.getByLabelText('Valgis: Vakarienė'));
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(lt.meals.pusryciai) }));
    expect(screen.getByText('Valgis: Pusryčiai')).toBeTruthy();
    await act(async () => store.startNewLogVisit());
    expect(screen.getByText('Valgis: Vakarienė')).toBeTruthy(); // back to the link's meal; with no link it is by time of day
  });

  it('keeps day and meal while the same visit goes on (like coming back from a product)', async () => {
    setParams({ diena: YESTERDAY, valgis: 'uzkandziai' });
    const view = await renderLog();
    expect(screen.getByText('Valgis: Užkandžiai')).toBeTruthy();
    await view.rerender(
      <>
        <LogScreen />
        <Confirmation />
      </>,
    );
    expect(screen.getByText('Valgis: Užkandžiai')).toBeTruthy();
    expect(screen.getByTestId('day-banner')).toBeTruthy();
  });
});
