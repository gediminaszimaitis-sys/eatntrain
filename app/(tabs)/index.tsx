import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';

export default function DayScreen() {
  return (
    <Screen title={lt.screens.day.title}>
      <ScreenState kind="empty" title={lt.screens.day.emptyTitle} hint={lt.screens.day.emptyHint} />
    </Screen>
  );
}
