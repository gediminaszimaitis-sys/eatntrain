import { render, screen } from '@testing-library/react-native';

import DayScreen from '../../app/(tabs)/index';
import LogScreen from '../../app/(tabs)/registruoti';
import FoodsScreen from '../../app/(tabs)/produktai';
import TrendsScreen from '../../app/(tabs)/tendencijos';
import SettingsScreen from '../../app/(tabs)/nustatymai';
import { lt } from '@/i18n/lt';

const cases = [
  ['day', DayScreen],
  ['log', LogScreen],
  ['foods', FoodsScreen],
  ['trends', TrendsScreen],
  ['settings', SettingsScreen],
] as const;

describe.each(cases)('%s screen', (key, Component) => {
  it('shows its title and empty state', async () => {
    await render(<Component />);
    expect(screen.getAllByText(lt.screens[key].title).length).toBeGreaterThan(0);
    expect(screen.getByText(lt.screens[key].emptyTitle)).toBeTruthy();
  });
});
