import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';

export default function TrendsScreen() {
  return (
    <Screen title={lt.screens.trends.title}>
      <ScreenState kind="empty" title={lt.screens.trends.emptyTitle} hint={lt.screens.trends.emptyHint} />
    </Screen>
  );
}
