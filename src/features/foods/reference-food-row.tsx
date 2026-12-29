import { Pressable, StyleSheet, View } from 'react-native';

import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { foodBasis, type ReferenceFood } from '@/domain/reference-food';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { HAIR, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

const amount = (v: number | null, unit: string, decimals: number) =>
  v === null ? lt.common.unknown : `${formatNumber(v, decimals)} ${unit}`;

/** The line under a product name in the list: kcal and protein per 100 g (per 100 ml for a drink). Unknown is written out, never 0. */
export const rowValues = (food: ReferenceFood) =>
  (foodBasis(food) === 'ml' ? lt.foods.search.rowValuesMl : lt.foods.search.rowValues)(amount(food.per100.kcal, lt.units.kcal, 0), amount(food.per100.protein, lt.units.g, 1));

export function ReferenceFoodRow({ food, onOpen }: { food: ReferenceFood; onOpen: () => void }) {
  const tok = useTokens();
  return (
    <View style={[styles.row, { borderBottomColor: tok.color.line }]}>
      <Pressable accessibilityRole="link" onPress={onOpen} style={styles.main}>
        <Text variant="bodyStrong" lines={2}>{food.name}</Text>
        {food.source === 'own' ? <Tag label={lt.own.tag} icon="profilis" /> : null}
        <Text variant="small" tone="textMuted">
          {rowValues(food)}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: SPACE.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  main: { minHeight: MIN_TOUCH, justifyContent: 'center', gap: HAIR },
});
