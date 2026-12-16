import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';

export default function LogScreen() {
  return (
    <Screen title={lt.screens.log.title}>
      <ScreenState kind="empty" title={lt.screens.log.emptyTitle} hint={lt.screens.log.emptyHint} />
    </Screen>
  );
}
