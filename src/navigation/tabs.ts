import type { IconName } from '@/components/icon';
import { lt } from '@/i18n/lt';

export type TabConfig = {
  /** File name under app/(tabs)/. */
  name: string;
  title: string;
  /** Line icon of our own set (src/components/icon.tsx). The active tab is told apart by the pill behind the icon and the bold label, not by the icon or the colour alone. */
  icon: IconName;
};

export const TABS: readonly TabConfig[] = [
  { name: 'index', title: lt.tabs.day, icon: 'diena' },
  { name: 'produktai', title: lt.tabs.foods, icon: 'produktai' },
  { name: 'pokytis', title: lt.tabs.trends, icon: 'pokytis' },
  { name: 'profilis', title: lt.tabs.profile, icon: 'profilis' },
];

/**
 * The centre "+" is an action, not a tab: it sits in the bar between the 2nd and 3rd tab, never shows as the active one and opens the log screen.
 * The route stays app/(tabs)/irasyti.tsx so `/irasyti` and its links (valgis, diena) keep working.
 */
export const LOG_ACTION: TabConfig = { name: 'irasyti', title: lt.tabs.newEntry, icon: 'irasyti' };
/** How many tabs come before the centre "+". */
export const TABS_BEFORE_LOG = 2;
