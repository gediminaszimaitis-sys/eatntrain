import { useRouter } from 'expo-router';

import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';
import { useDiaryApi } from '@/features/diary/diary-context';
import { useFoodsApi } from '@/features/foods/foods-context';
import { OwnFoodScreen } from '@/features/own-foods/own-food-screen';
import { usePhotoApi } from '@/features/photo/photo-context';

/** Add, change or save an own product. Only in the real app (signed in): the sketch has no database. */
export default function OwnFoodRoute() {
  const router = useRouter();
  const foods = useFoodsApi();
  const diary = useDiaryApi();
  const photo = usePhotoApi();
  if (foods?.own) return <OwnFoodScreen api={foods.own} diary={diary} photo={photo} />;
  return (
    <Screen title={lt.own.addTitle} top={<BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/produktai'))} />}>
      <ScreenState kind="empty" title={lt.photo.sketchTitle} hint={lt.photo.sketchHint} />
    </Screen>
  );
}
