import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import type { RecipesApi } from '@/data/recipes';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { useLoad, useRefreshOnFocus } from '@/features/diary/use-load';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { HAIR, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';
import { perServingKcal } from './recipe-values';

/** The person's recipes: a list with the server's values, and a button for a new one. */
export function RecipeListScreen({ api }: { api: RecipesApi }) {
  const router = useRouter();
  const tok = useTokens();
  const r = lt.recipes;
  const load = useCallback(() => api.list(), [api]);
  const loaded = useLoad(load, 'list', { keepOnReload: true });
  useRefreshOnFocus(loaded.reload);
  const back = <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/produktai'))} />;

  return (
    <Screen title={r.title} top={back} bottomSafeArea>
      <Text tone="textMuted">{r.listHint}</Text>
      {/* ONE "Naujas receptas": at the top while there is a list (or it loads); in an empty list the empty state's own button is the only one */}
      {loaded.state.kind === 'ready' && loaded.state.data.length === 0 ? null : <Button label={r.add} icon="irasyti" onPress={() => router.push('/receptas')} fullWidth />}
      {loaded.state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
      {loaded.state.kind === 'error' ? (
        <FoodsFailure reason={loaded.state.reason === 'conflict' ? 'failed' : loaded.state.reason} onRetry={loaded.reload} titles={{ offline: lt.foods.search.offlineTitle, auth: lt.foods.search.authTitle, failed: r.loadFailed }} />
      ) : null}
      {loaded.state.kind === 'ready' && loaded.state.data.length === 0 ? <ScreenState kind="empty" title={r.emptyTitle} hint={r.emptyHint} actionLabel={r.add} onAction={() => router.push('/receptas')} /> : null}
      {loaded.state.kind === 'ready' && loaded.state.data.length > 0 ? (
        <Card>
          {loaded.state.data.map(({ recipe, values }, index, all) => (
            <Pressable
              key={recipe.id}
              accessibilityRole="button"
              accessibilityLabel={`${r.rowOpen}: ${recipe.name}`}
              onPress={() => router.push({ pathname: '/receptas', params: { id: recipe.id } })}
              style={[styles.row, { borderBottomColor: tok.color.line }, index === all.length - 1 && styles.lastRow]}
            >
              <Text variant="bodyStrong" lines={2}>{recipe.name}</Text>
              <View style={styles.meta}>
                <Text variant="small" tone="textMuted">
                  {r.rowServings(formatNumber(recipe.servings, 2))}
                </Text>
                <Text variant="small" tone="textMuted">
                  {perServingKcal(values)}
                </Text>
              </View>
            </Pressable>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  lastRow: { borderBottomWidth: 0 },
  row: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingVertical: SPACE.xs, borderBottomWidth: StyleSheet.hairlineWidth, gap: HAIR },
  meta: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
});
