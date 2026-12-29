import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ScreenState } from '@/components/screen-state';
import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import type { FoodsApi } from '@/data/foods';
import type { ReferenceFood } from '@/domain/reference-food';
import { lt } from '@/i18n/lt';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { rowValues } from '@/features/foods/reference-food-row';
import { useFoodSearch } from '@/features/foods/use-food-search';
import { RADII, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

/** Looks a product up in the product table and hands the chosen one back. Used to change a product and to add a missing one. */
export function ProductSearch({ foods, title, onPick, onClose }: { foods: FoodsApi; title: string; onPick: (food: ReferenceFood) => void; onClose: () => void }) {
  const tok = useTokens();
  const [query, setQuery] = useState('');
  const search = useFoodSearch(foods, query);
  return (
    <View style={[styles.box, { borderColor: tok.color.line }]}>
      <Text variant="bodyStrong" role="heading" aria-level={3}>
        {title}
      </Text>
      <TextField label={lt.photo.searchLabel} value={query} onChangeText={setQuery} placeholder={lt.log.searchPlaceholder} autoCapitalize="none" autoCorrect={false} maxLength={100} returnKeyType="search" />
      {search.state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
      {search.state.kind === 'none' ? <Text tone="textMuted">{lt.photo.searchNone}</Text> : null}
      {search.state.kind === 'error' ? <FoodsFailure reason={search.state.reason} onRetry={search.retry} /> : null}
      {search.state.kind === 'results'
        ? search.state.foods.map((f) => (
            <Pressable key={f.id} accessibilityRole="button" accessibilityLabel={f.name} onPress={() => onPick(f)} style={[styles.row, { borderBottomColor: tok.color.line }]}>
              <Text variant="bodyStrong" lines={2}>{f.name}</Text>
              {f.source === 'own' ? <Tag label={lt.own.tag} icon="profilis" /> : null}
              <Text variant="small" tone="textMuted">
                {rowValues(f)}
              </Text>
            </Pressable>
          ))
        : null}
      <Button label={lt.photo.searchClose} variant="secondary" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: SPACE.sm, borderWidth: 1, borderRadius: RADII.card, padding: SPACE.sm },
  row: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingVertical: SPACE.xs, borderBottomWidth: StyleSheet.hairlineWidth },
});
