import { useRouter } from 'expo-router';

import { BackButton } from '@/components/back-button';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { lt } from '@/i18n/lt';
import { RecipeListScreen } from '@/features/recipes/recipe-list-screen';
import { useRecipesApi } from '@/features/recipes/recipes-context';

/** The person's recipes. Only in the real app (signed in): the sketch has no database. */
export default function RecipesRoute() {
  const router = useRouter();
  const api = useRecipesApi();
  if (api) return <RecipeListScreen api={api} />;
  return (
    <Screen title={lt.recipes.title} top={<BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/produktai'))} />}>
      <ScreenState kind="empty" title={lt.photo.sketchTitle} hint={lt.photo.sketchHint} />
    </Screen>
  );
}
