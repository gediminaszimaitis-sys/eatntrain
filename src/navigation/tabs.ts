import type { Ionicons } from '@expo/vector-icons';

import { lt } from '@/i18n/lt';

type IconName = keyof typeof Ionicons.glyphMap;

export type TabConfig = {
  /** File name under app/(tabs)/. */
  name: string;
  title: string;
  /** Outline icon for inactive tabs. */
  icon: IconName;
  /** Filled icon for the active tab, so the active state is not shown by colour alone. */
  iconFocused: IconName;
};

export const TABS: readonly TabConfig[] = [
  { name: 'index', title: lt.tabs.day, icon: 'today-outline', iconFocused: 'today' },
  { name: 'irasyti', title: lt.tabs.log, icon: 'add-circle-outline', iconFocused: 'add-circle' },
  { name: 'produktai', title: lt.tabs.foods, icon: 'nutrition-outline', iconFocused: 'nutrition' },
  { name: 'pokytis', title: lt.tabs.trends, icon: 'stats-chart-outline', iconFocused: 'stats-chart' },
  { name: 'profilis', title: lt.tabs.profile, icon: 'person-outline', iconFocused: 'person' },
];
