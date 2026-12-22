import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { TextField } from '@/components/text-field';
import { Text } from '@/components/text';
import type { FoodsApi } from '@/data/foods';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { FoodsFailure } from './foods-failure';
import { ReferenceFoodRow } from './reference-food-row';
import { SEARCH_LIMIT } from '@/data/foods';
import { useFoodSearch } from './use-food-search';
import { useLoad, useRefreshOnFocus } from '@/features/diary/use-load';
import { useRecipesApi } from '@/features/recipes/recipes-context';
import { RecipeRow } from '@/features/recipes/recipe-row';
import { useRecipeMatches } from '@/features/recipes/use-recipe-matches';

/** Produktai with real data: USDA reference foods, searched in the database. No sample-data banner here. */
export function LiveFoodsScreen({ api }: { api: FoodsApi }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const { state, retry } = useFoodSearch(api, query);
  const recipes = useRecipeMatches(useRecipesApi(), query);
  const s = lt.foods.search;
  // the person's own products: shown under the search when nothing is typed, and the way to add one
  const own = api.own;
  const loadOwn = useCallback(() => (own ? own.list() : Promise.resolve([])), [own]);
  const mine = useLoad(loadOwn, 'own');
  useRefreshOnFocus(mine.reload);
  const o = lt.own;

  return (
    <Screen title={lt.foods.title}>
      <View style={styles.search}>
        <View style={styles.flex}>
          <TextField
            label={s.label}
            hideLabel
            value={query}
            onChangeText={setQuery}
            placeholder={s.placeholder}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            maxLength={100}
          />
        </View>
        {query ? <IconButton icon="close" label={s.clear} onPress={() => setQuery('')} /> : null}
      </View>
      <Text variant="caption" tone="textMuted">
        {s.hint}
      </Text>
      {own ? <Button label={lt.scan.scanButton} icon="barcode-outline" onPress={() => router.push('/skenuoti')} fullWidth /> : null}
      {own ? <Button label={o.add} icon="add" variant="secondary" onPress={() => router.push('/mano-produktas')} fullWidth /> : null}
      {own ? <Button label={lt.recipes.open} icon="restaurant-outline" variant="secondary" onPress={() => router.push('/receptai')} fullWidth /> : null}

      {state.kind === 'idle' ? (
        <Card>
          <Text variant="h2">{s.startTitle}</Text>
          <Text tone="textMuted">{s.startHint}</Text>
          <Text variant="captionStrong" tone="textMuted">
            {s.examples}
          </Text>
          <View style={styles.chips}>
            {s.example.map((word) => (
              <Chip key={word} label={word} selected={false} onPress={() => setQuery(word)} />
            ))}
          </View>
        </Card>
      ) : null}

      {own && state.kind === 'idle' ? (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {o.listTitle}
          </Text>
          {mine.state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
          {mine.state.kind === 'error' ? <FoodsFailure reason={mine.state.reason === 'conflict' ? 'failed' : mine.state.reason} onRetry={mine.reload} titles={{ offline: s.offlineTitle, auth: s.authTitle, failed: o.listFailed }} /> : null}
          {mine.state.kind === 'ready' && mine.state.data.length === 0 ? <ScreenState kind="empty" title={o.listEmpty} hint={o.listEmptyHint} /> : null}
          {mine.state.kind === 'ready' ? mine.state.data.map((f) => <ReferenceFoodRow key={f.id} food={f} onOpen={() => router.push(`/produktas/${f.id}`)} />) : null}
        </Card>
      ) : null}

      {state.kind === 'loading' ? <ScreenState kind="loading" /> : null}

      {recipes.length > 0 ? (
        <View accessibilityLabel={lt.recipes.title}>
          {recipes.map((rc) => (
            <RecipeRow key={rc.id} name={rc.name} onOpen={() => router.push({ pathname: '/receptas', params: { id: rc.id } })} />
          ))}
        </View>
      ) : null}

      {state.kind === 'none' && recipes.length === 0 ? <ScreenState kind="empty" title={s.noneTitle} hint={s.noneHint} /> : null}

      {state.kind === 'error' ? <FoodsFailure reason={state.reason} onRetry={retry} /> : null}

      {state.kind === 'results' ? (
        <View accessibilityLabel={s.resultsLabel}>
          <Text variant="captionStrong" tone="textMuted" role="status">
            {s.resultCount(state.foods.length)}
          </Text>
          {state.foods.map((f) => (
            <ReferenceFoodRow key={f.id} food={f} onOpen={() => router.push(`/produktas/${f.id}`)} />
          ))}
          {state.foods.length >= SEARCH_LIMIT ? (
            <Text variant="caption" tone="textMuted">
              {s.mayHaveMore}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.sm },
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
