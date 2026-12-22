import { useRouter } from 'expo-router';

import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';
import { useDiaryApi } from '@/features/diary/diary-context';
import { useFoodsApi } from '@/features/foods/foods-context';
import { RecipeScreen } from '@/features/recipes/recipe-screen';
import { useRecipesApi } from '@/features/recipes/recipes-context';

/** Add, change, delete or log a recipe. Only in the real app (signed in): the sketch has no database. */
export default function RecipeRoute() {
  const router = useRouter();
  const api = useRecipesApi();
  const foods = useFoodsApi();
  const diary = useDiaryApi();
  if (api && foods) return <RecipeScreen api={api} foods={foods} diary={diary} />;
  return (
    <Screen title={lt.recipes.title} top={<BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/receptai'))} />}>
      <ScreenState kind="empty" title={lt.photo.sketchTitle} hint={lt.photo.sketchHint} />
    </Screen>
  );
}
