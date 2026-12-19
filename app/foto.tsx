import { useRouter } from 'expo-router';

import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';
import { useDiaryApi } from '@/features/diary/diary-context';
import { useFoodsApi } from '@/features/foods/foods-context';
import { LivePhotoScreen } from '@/features/photo/live-photo-screen';
import { usePhotoApi } from '@/features/photo/photo-context';

/** "Fotografuoti": only in the real app (signed in). The sketch build has no recognition. */
export default function PhotoRoute() {
  const router = useRouter();
  const photo = usePhotoApi();
  const foods = useFoodsApi();
  const diary = useDiaryApi();
  if (photo && foods && diary) return <LivePhotoScreen photo={photo} foods={foods} diary={diary} />;
  return (
    <Screen title={lt.photo.title} top={<BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}>
      <ScreenState kind="empty" title={lt.photo.sketchTitle} hint={lt.photo.sketchHint} />
    </Screen>
  );
}
