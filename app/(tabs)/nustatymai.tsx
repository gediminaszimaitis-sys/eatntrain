import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';

export default function SettingsScreen() {
  return (
    <Screen title={lt.screens.settings.title}>
      <ScreenState kind="empty" title={lt.screens.settings.emptyTitle} hint={lt.screens.settings.emptyHint} />
    </Screen>
  );
}
