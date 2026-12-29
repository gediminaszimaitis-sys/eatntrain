import { StyleSheet, View } from 'react-native';

import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Text } from '../text';

export type NutritionRow = { label: string; value: string };
type Props = { columns: readonly [string, string]; rows: readonly NutritionRow[]; total?: NutritionRow };

/**
 * A table of values: black header, thin grid, numbers with equal-width digits. The "Iš viso" row has the soft lime fill
 * and its number is big enough (16 px) for the Mono font.
 */
export function NutritionTable({ columns, rows, total }: Props) {
  const t = useTokens();
  const cell = { borderColor: t.color.line };
  return (
    <View accessibilityRole="table" role="table" style={[styles.table, { borderColor: t.color.line }]}>
      <View role="row" style={[styles.row, { backgroundColor: t.color.ink }]}>
        <Text variant="smallStrong" tone="onInk" role="columnheader" style={styles.label}>
          {columns[0]}
        </Text>
        <Text variant="smallStrong" tone="onInk" role="columnheader" style={styles.value}>
          {columns[1]}
        </Text>
      </View>
      {rows.map((r) => (
        <View key={r.label} role="row" style={[styles.row, styles.bodyRow, cell]}>
          <Text variant="small" role="cell" style={[styles.label, styles.cellLeft, cell]}>
            {r.label}
          </Text>
          <Text variant="number" role="cell" style={styles.value}>
            {r.value}
          </Text>
        </View>
      ))}
      {total ? (
        <View role="row" testID="nutrition-total" style={[styles.row, { backgroundColor: t.color.accentSoft, borderTopWidth: 1, borderColor: t.color.line }]}>
          <Text variant="bodyStrong" role="cell" style={[styles.label, styles.cellLeft, cell]}>
            {total.label}
          </Text>
          <Text variant="numberLarge" role="cell" style={[styles.value, styles.totalValue]}>
            {total.value}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  table: { borderWidth: 1, borderRadius: RADII.tag, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center' },
  bodyRow: { borderTopWidth: 1 },
  label: { flex: 1, paddingVertical: SPACE.sm, paddingHorizontal: SPACE.md },
  cellLeft: { borderRightWidth: 1 },
  value: { minWidth: 112, textAlign: 'right', paddingVertical: SPACE.sm, paddingHorizontal: SPACE.md },
  totalValue: { fontSize: 16, lineHeight: 22 },
});
