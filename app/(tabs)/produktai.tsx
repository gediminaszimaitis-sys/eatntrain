import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';

export default function FoodsScreen() {
  return (
    <Screen title={lt.screens.foods.title}>
      <ScreenState kind="empty" title={lt.screens.foods.emptyTitle} hint={lt.screens.foods.emptyHint} />
    </Screen>
  );
}
