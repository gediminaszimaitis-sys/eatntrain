import { fireEvent, render, screen } from '@testing-library/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native';

import FoodsScreen from '../../app/(tabs)/produktai';
import TrendsScreen from '../../app/(tabs)/pokytis';
import ProfileScreen from '../../app/(tabs)/profilis';
import { Screen } from '@/components/screen';
import { lt } from '@/i18n/lt';

import { resetTestWorld, router, setSketch } from '@/test-utils/helpers';

beforeEach(resetTestWorld);

const flat = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never) as Record<string, number>;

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
    setSketch({ state: 'empty' });
    await render(<FoodsScreen />);
    expect(screen.getByText(lt.foods.emptyTitle)).toBeTruthy();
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
    setSketch({ state: 'empty' });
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
