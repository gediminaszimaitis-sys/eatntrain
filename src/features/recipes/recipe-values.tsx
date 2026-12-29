import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import { type NutrientKey, type NutrientValues } from '@/domain/entry-totals';
import { perServing, type RecipeValues } from '@/domain/recipe-server';
import { formatAmount, formatGrams } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { StatusTag } from '@/features/eat/status-tag';
import { SPACING } from '@/theme/layout';

const r = lt.recipes;
const ROWS: { key: NutrientKey; label: string; unit: string; sub?: boolean }[] = [
  { key: 'kcal', label: r.kcal, unit: 'kcal' },
  { key: 'protein_g', label: r.protein, unit: 'g' },
  { key: 'fat_g', label: r.fat, unit: 'g' },
  { key: 'sat_fat_g', label: r.satFat, unit: 'g', sub: true },
  { key: 'carbs_g', label: r.carbs, unit: 'g' },
  { key: 'sugar_g', label: r.sugar, unit: 'g', sub: true },
  { key: 'fiber_g', label: r.fiber, unit: 'g' },
  { key: 'salt_g', label: r.salt, unit: 'g' },
];

/** A value for display: unknown is "—" (never 0). */
export function valueText(v: number | null, unit: string): string {
  const text = formatAmount(v, unit === 'kcal' ? 0 : 1);
  return text === null ? r.valuesUnknown : `${text}\u00A0${unit}`;
}

/** "Porcijoje: 235 kcal" for the list; unknown says so. */
export const perServingKcal = (values: RecipeValues | null): string => {
  const kcal = values ? perServing(values).kcal : null;
  return kcal === null ? r.rowNoValues : r.rowPerServing(valueText(kcal, 'kcal'));
};

/** What the SERVER says about a recipe: per 100 g and per serving, how sure it is, and what is only an assumption. Nothing is counted here. */
export function RecipeValuesCard({ values, unsaved }: { values: RecipeValues | null; unsaved?: boolean }) {
  if (!values) {
    return (
      <Card>
        <Text variant="h2" role="heading" aria-level={2}>
          {r.valuesTitle}
        </Text>
        <Text tone="textMuted">{r.valuesNone}</Text>
      </Card>
    );
  }
  const serving: NutrientValues = perServing(values);
  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {r.valuesTitle}
      </Text>
      {unsaved ? <Text variant="caption" tone="textMuted">{r.valuesUnsaved}</Text> : null}
      <View style={styles.status}>
        <Text variant="captionStrong" tone="textMuted">
          {r.confidenceLabel}
        </Text>
        <StatusTag status={values.confidence} />
      </View>
      {values.valuesImpossible ? (
        <Notice tone="danger" role="alert">
          {r.valuesImpossible}
        </Notice>
      ) : null}
      {values.weightIsAssumed && values.weightG !== null ? (
        <Notice tone="warning" role="alert">
          {r.valuesAssumed(formatGrams(values.weightG, 1))}
        </Notice>
      ) : null}
      {values.mlItems > 0 ? (
        <Notice tone="warning" role="alert">
          {r.valuesMl}
        </Notice>
      ) : null}
      <View style={styles.row}>
        <Text variant="captionStrong" tone="textMuted" style={styles.name}>
          {' '}
        </Text>
        <Text variant="captionStrong" tone="textMuted" style={styles.col}>
          {r.valuesPer100}
        </Text>
        <Text variant="captionStrong" tone="textMuted" style={styles.col}>
          {r.valuesPerServing}
        </Text>
      </View>
      {ROWS.map((row) => (
        <View key={row.key} style={styles.row} testID={`recipe-value-${row.key}`}>
          <Text variant={row.sub ? 'caption' : 'body'} tone={row.sub ? 'textMuted' : 'text'} style={styles.name}>
            {row.label}
          </Text>
          <Text style={styles.col}>{valueText(values.per100[row.key], row.unit)}</Text>
          <Text style={styles.col}>{valueText(serving[row.key], row.unit)}</Text>
        </View>
      ))}
      {values.portionG !== null ? (
        <Text variant="caption" tone="textMuted">
          {r.valuesPortionWeight(formatGrams(values.portionG, 1))}
        </Text>
      ) : null}
      <Text variant="caption" tone="textMuted">
        {r.valuesUnknownHint}
      </Text>
    </Card>
  );
}


const styles = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  name: { flex: 1.2 },
  col: { flex: 1, textAlign: 'right' },
});
