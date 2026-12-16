import { fireEvent, render, screen, act } from '@testing-library/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native';

import DayScreen from '../../app/(tabs)/index';
import LogScreen from '../../app/(tabs)/irasyti';
import FoodsScreen from '../../app/(tabs)/produktai';
import TrendsScreen from '../../app/(tabs)/pokytis';
import ProfileScreen from '../../app/(tabs)/profilis';
import ProductScreen from '../../app/produktas/[id]';
import { Screen } from '@/components/screen';
import { lt } from '@/i18n/lt';

const router = jest.requireMock('expo-router').__router;
const expoRouter = jest.requireMock('expo-router');

let mockSketch: { state?: string; scenario?: string; clear: () => void } = { clear: jest.fn() };
jest.mock('@/sketch/use-sketch', () => ({ useSketch: () => mockSketch }));

beforeEach(() => {
  mockSketch = { clear: jest.fn() };
  router.push.mockClear();
  router.replace.mockClear();
  router.back.mockClear();
  router.canGoBack.mockReturnValue(true);
  expoRouter.useLocalSearchParams.mockReturnValue({});
});

const flat = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never) as Record<string, number>;

describe('Day screen', () => {
  it('shows things in the agreed order', async () => {
    await render(<DayScreen />);
    const tree = JSON.stringify(screen.toJSON());
    const order = [
      lt.day.prev,
      lt.day.calories,
      lt.day.protein,
      lt.day.fat,
      lt.day.carbs,
      lt.day.unverified,
      lt.day.meals,
      lt.meals.pusryciai,
      lt.day.water,
      lt.day.more,
    ].map((s) => tree.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('shows remaining kcal and protein', async () => {
    await render(<DayScreen />);
    expect(screen.getByText(/^Liko .* kcal$/)).toBeTruthy();
    expect(screen.getByText(/^Liko .* g$/)).toBeTruthy();
  });

  it('hides the extra nutrients until opened', async () => {
    await render(<DayScreen />);
    expect(screen.queryByText(lt.day.fiber)).toBeNull();
    await fireEvent.press(screen.getByText(lt.day.more));
    expect(screen.getByText(lt.day.fiber)).toBeTruthy();
    expect(screen.getByText(lt.day.salt)).toBeTruthy();
  });

  it('opens Įrašyti with the meal preselected from the meal "+"', async () => {
    await render(<DayScreen />);
    await fireEvent.press(screen.getByLabelText(`${lt.day.addTo}: ${lt.meals.pietus}`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/irasyti', params: { valgis: 'pietus' } });
  });

  it('offers to copy yesterday into an empty meal', async () => {
    await render(<DayScreen />);
    expect(screen.getAllByText(lt.day.copyYesterday)).toHaveLength(1); // only dinner is empty today
    await fireEvent.press(screen.getByText(lt.day.copyYesterday));
    expect(screen.queryByText(lt.day.copyYesterday)).toBeNull();
    expect(screen.getByText(/Lašiša, kepta/)).toBeTruthy();
  });

  it('shows "Viršyta 120 kcal" (no negative number) and "Tikslas pasiektas" when over', async () => {
    mockSketch = { scenario: 'over', clear: jest.fn() };
    await render(<DayScreen />);
    expect(screen.getByText(/^Viršyta 120 kcal$/)).toBeTruthy();
    expect(screen.getByText(lt.day.goalReached)).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).not.toContain('\u2212');
  });

  it('moves between days and back to today', async () => {
    await render(<DayScreen />);
    const today = screen.getByText(lt.day.today);
    expect(today.parent).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(lt.day.prev));
    expect(screen.getByLabelText(lt.day.next)).toBeEnabled();
    await fireEvent.press(screen.getByLabelText(lt.day.next));
    expect(screen.getByLabelText(lt.day.next)).toBeDisabled();
  });

  it('shows an empty-day state', async () => {
    mockSketch = { state: 'empty', clear: jest.fn() };
    await render(<DayScreen />);
    expect(screen.getByText(lt.day.emptyTitle)).toBeTruthy();
    expect(screen.getByText(lt.day.allVerified)).toBeTruthy();
  });

  it.each([
    ['loading', lt.states.loading],
    ['error', lt.states.retry],
  ])('shows the %s state', async (state, text) => {
    mockSketch = { state, clear: jest.fn() };
    await render(<DayScreen />);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('retry leaves the forced state', async () => {
    mockSketch = { state: 'error', clear: jest.fn() };
    await render(<DayScreen />);
    await fireEvent.press(screen.getByText(lt.states.retry));
    expect(mockSketch.clear).toHaveBeenCalled();
  });
});

describe('Log screen', () => {
  it('shows the selected meal and lets it change', async () => {
    expoRouter.useLocalSearchParams.mockReturnValue({ valgis: 'vakariene' });
    await render(<LogScreen />);
    const selected = screen.getByRole('radio', { name: new RegExp(lt.meals.vakariene) });
    expect(selected.props['aria-selected'] ?? selected.props.accessibilityState?.selected).toBe(true);
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(lt.meals.pusryciai) }));
    const now = screen.getByRole('radio', { name: new RegExp(lt.meals.pusryciai) });
    expect(now.props['aria-selected'] ?? now.props.accessibilityState?.selected).toBe(true);
  });

  it('shows the usual amount in each row', async () => {
    await render(<LogScreen />);
    expect(screen.getByText(/^120 g · 186 kcal$/)).toBeTruthy();
  });

  it('logs the usual amount with "Įrašyta" and a working "Atšaukti"', async () => {
    jest.useFakeTimers();
    await render(<LogScreen />);
    await fireEvent.press(screen.getByLabelText(/^Įrašyti: Kiaušinis virtas, 120/));
    expect(screen.getByText(/Įrašyta: Kiaušinis virtas/)).toBeTruthy();
    await fireEvent.press(screen.getByText(lt.common.cancel));
    expect(screen.queryByText(/Įrašyta: Kiaušinis virtas/)).toBeNull();
    jest.useRealTimers();
  });

  it('hides the confirmation after a while', async () => {
    jest.useFakeTimers();
    await render(<LogScreen />);
    await fireEvent.press(screen.getByLabelText(/^Įrašyti: Kiaušinis virtas/));
    await act(async () => {
      jest.advanceTimersByTime(9000);
    });
    expect(screen.queryByText(/Įrašyta: Kiaušinis virtas/)).toBeNull();
    jest.useRealTimers();
  });

  it('finds products without Lithuanian letters', async () => {
    await render(<LogScreen />);
    await fireEvent.changeText(screen.getByLabelText(lt.common.search), 'kiausinis');
    expect(screen.getByText('Kiaušinis virtas')).toBeTruthy();
    expect(screen.queryByText('Obuolys')).toBeNull();
  });

  it('shows "nothing found" for an unknown query', async () => {
    await render(<LogScreen />);
    await fireEvent.changeText(screen.getByLabelText(lt.common.search), 'zzzz');
    expect(screen.getByText(lt.log.noResultsTitle)).toBeTruthy();
  });

  it('opens the product with the chosen meal', async () => {
    expoRouter.useLocalSearchParams.mockReturnValue({ valgis: 'pietus' });
    await render(<LogScreen />);
    await fireEvent.press(screen.getByText('Obuolys'));
    expect(router.push).toHaveBeenCalledWith('/produktas/obuolys?valgis=pietus');
  });

  it('rejects a bad barcode', async () => {
    await render(<LogScreen />);
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(lt.log.tabs.code) }));
    await fireEvent.changeText(screen.getByLabelText(lt.log.codeLabel), '123');
    await fireEvent.press(screen.getByText(lt.log.codeSearch));
    expect(screen.getByText(`⚠ ${lt.log.codeError}`)).toBeTruthy();
  });
});

describe('Foods screen', () => {
  it('lists products and filters recipes', async () => {
    await render(<FoodsScreen />);
    expect(screen.getByText('Obuolys')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp(lt.foods.filterRecipes) }));
    expect(screen.getByText('Mano barščiai')).toBeTruthy();
    expect(screen.queryByText('Obuolys')).toBeNull();
  });
  it('opens /produktas/[id]', async () => {
    await render(<FoodsScreen />);
    await fireEvent.press(screen.getByText('Obuolys'));
    expect(router.push).toHaveBeenCalledWith('/produktas/obuolys');
  });
  it('shows the empty state', async () => {
    mockSketch = { state: 'empty', clear: jest.fn() };
    await render(<FoodsScreen />);
    expect(screen.getByText(lt.foods.emptyTitle)).toBeTruthy();
  });
});

describe('Product screen', () => {
  const open = async (id = 'juoda-duona') => {
    expoRouter.useLocalSearchParams.mockReturnValue({ id, valgis: 'pietus' });
    await render(<ProductScreen />);
  };

  it('starts with the usual amount and scales values with typed grams', async () => {
    await open('obuolys');
    const input = screen.getByLabelText(lt.product.grams);
    expect(input.props.value).toBe('180');
    await fireEvent.changeText(input, '200,5');
    expect(screen.getByText(/^104 kcal$/)).toBeTruthy();
  });

  it('shows "nežinoma" (not 0) for an unknown value', async () => {
    await open('cepelinai');
    expect(screen.getByText(lt.common.unknown)).toBeTruthy();
    expect(screen.getByText(lt.product.unknownNote)).toBeTruthy();
  });

  it('keeps the log button pinned in the footer and disables it for bad grams', async () => {
    await open();
    expect(screen.getByTestId('screen-footer')).toBeTruthy();
    const button = screen.getByRole('button', { name: /Įrašyti į dieną/ });
    expect(button).toBeEnabled();
    await fireEvent.changeText(screen.getByLabelText(lt.product.grams), '');
    expect(button).toBeDisabled();
    expect(screen.getByText(`⚠ ${lt.product.gramsInvalid}`)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(lt.product.grams), '6000');
    expect(screen.getByText(`⚠ ${lt.product.gramsTooLarge}`)).toBeTruthy();
  });

  it('steps by 10 g and picks a portion', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText(lt.product.plus10));
    expect(screen.getByLabelText(lt.product.grams).props.value).toBe('70');
    await fireEvent.press(screen.getByRole('radio', { name: new RegExp('riekė 30 g') }));
    expect(screen.getByLabelText(lt.product.grams).props.value).toBe('30');
  });

  it('"Atgal" goes to the previous screen when there is one', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText(lt.common.back));
    expect(router.back).toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('"Atgal" goes to Produktai when opened directly', async () => {
    router.canGoBack.mockReturnValue(false);
    await open();
    await fireEvent.press(screen.getByLabelText(lt.common.back));
    expect(router.replace).toHaveBeenCalledWith('/produktai');
  });

  it('shows a not-found state for an unknown id', async () => {
    await open('nera-tokio');
    expect(screen.getByText(lt.product.notFoundTitle)).toBeTruthy();
  });

  it('confirms the log with "Atšaukti"', async () => {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: /Įrašyti į dieną/ }));
    expect(screen.getByText(/Įrašyta: Juoda duona/)).toBeTruthy();
    expect(screen.getByText(lt.common.cancel)).toBeTruthy();
  });
});

describe('Trends screen', () => {
  it('shows a text summary next to the charts', async () => {
    await render(<TrendsScreen />);
    expect(screen.getAllByText(lt.trends.summary)).toHaveLength(2);
    expect(screen.getByText(lt.trends.weeklyTrend)).toBeTruthy();
  });
  it('validates the weight and confirms it', async () => {
    await render(<TrendsScreen />);
    await fireEvent.press(screen.getByText(lt.trends.logWeight));
    await fireEvent.changeText(screen.getByLabelText(lt.trends.weightLabel), '5');
    await fireEvent.press(screen.getByText(lt.common.save));
    expect(screen.getByText(`⚠ ${lt.trends.weightInvalid}`)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(lt.trends.weightLabel), '84,3');
    await fireEvent.press(screen.getByText(lt.common.save));
    expect(screen.getByText(/Svoris įrašytas: 84,3/)).toBeTruthy();
  });
  it('shows the empty state', async () => {
    mockSketch = { state: 'empty', clear: jest.fn() };
    await render(<TrendsScreen />);
    expect(screen.getByText(lt.trends.emptyTitle)).toBeTruthy();
  });
});

describe('Profile screen', () => {
  it('shows that the Claude connection is not connected', async () => {
    await render(<ProfileScreen />);
    expect(screen.getByText('Claude jungtis: neprijungta')).toBeTruthy();
  });
});

describe('safe areas', () => {
  it('keeps the screen below a notch and the pinned footer above the home indicator', async () => {
    (useSafeAreaInsets as jest.Mock).mockReturnValue({ top: 47, bottom: 34, left: 0, right: 0 });
    await render(
      <Screen title="Bandymas" footer={<></>} bottomSafeArea>
        <></>
      </Screen>,
    );
    expect(flat(screen.getByTestId('screen-root')).paddingTop).toBe(47);
    expect(flat(screen.getByTestId('screen-footer')).paddingBottom).toBeGreaterThanOrEqual(34);
  });

  it("renders on screens without a tab bar", async () => {
    (useSafeAreaInsets as jest.Mock).mockReturnValue({ top: 0, bottom: 34, left: 0, right: 0 });
    await render(
      <Screen title="Bandymas" bottomSafeArea>
        <></>
      </Screen>,
    );
    expect(screen.getByTestId('screen-root')).toBeTruthy();
  });
});
