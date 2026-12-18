import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { IconButton } from '@/components/button';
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

/** Produktai with real data: USDA reference foods, searched in the database. No sample-data banner here. */
export function LiveFoodsScreen({ api }: { api: FoodsApi }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const { state, retry } = useFoodSearch(api, query);
  const s = lt.foods.search;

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

      {state.kind === 'loading' ? <ScreenState kind="loading" /> : null}

      {state.kind === 'none' ? <ScreenState kind="empty" title={s.noneTitle} hint={s.noneHint} /> : null}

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
