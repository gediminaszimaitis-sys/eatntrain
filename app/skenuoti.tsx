import { useRouter } from 'expo-router';

import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';
import { useFoodsApi } from '@/features/foods/foods-context';
import { ScanScreen } from '@/features/scan/scan-screen';

/** Barcode scanner. Only in the real app (signed in): the sketch has no database. */
export default function ScanRoute() {
  const router = useRouter();
  const foods = useFoodsApi();
  if (foods?.own) return <ScanScreen api={foods.own} off={foods.off} />;
  return (
    <Screen title={lt.scan.title} top={<BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/produktai'))} />}>
      <ScreenState kind="empty" title={lt.photo.sketchTitle} hint={lt.photo.sketchHint} />
    </Screen>
  );
}
