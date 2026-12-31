import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { MacroChip } from '@/components/ui/macro-chip';
import type { DiaryEntry, Sum } from '@/domain/diary';
import { sumKnown } from '@/domain/nutrition';
import { formatKcal, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACE } from '@/theme/shapes';

export type MealSumsData = { kcal: Sum; protein: Sum; fat: Sum; carbs: Sum; /** How many entries know all four values (kcal, B, R, A). */ known: number; total: number };

/** The sums of one meal: kcal, B, R, A (the same order as the day's header), each of the known values only (unknown is null, never 0). */
export function mealSums(items: readonly DiaryEntry[]): MealSumsData {
  const sum = (pick: (e: DiaryEntry) => number | null): Sum => sumKnown(items.map(pick));
  const kcal = sum((e) => e.kcal);
  const protein = sum((e) => e.protein);
  const fat = sum((e) => e.fat);
  const carbs = sum((e) => e.carbs);
  return { kcal, protein, fat, carbs, known: items.filter((e) => [e.kcal, e.protein, e.fat, e.carbs].every((v) => v !== null)).length, total: items.length };
}

const gramsText = (s: Sum): string => (s.sum === null ? lt.dayHeader.unknownValue : `${formatNumber(s.sum, 1)} ${lt.units.g}`);

/** Under a meal's name: kcal, then B / R / A chips, and "Žinoma N iš M įrašų" when some entry lacks a value. Nothing for an empty meal. */
export function MealSums({ items }: { items: readonly DiaryEntry[] }) {
  if (items.length === 0) return null;
  const m = mealSums(items);
  return (
    <View style={styles.box} testID="meal-sums">
      <Text variant="small" tone="textMuted">
        {m.kcal.sum === null ? `${lt.day.calories}: ${lt.live.unknownSum}` : formatKcal(m.kcal.sum)}
      </Text>
      <View style={styles.chips}>
        <MacroChip macro="protein" value={gramsText(m.protein)} />
        <MacroChip macro="fat" value={gramsText(m.fat)} />
        <MacroChip macro="carbs" value={gramsText(m.carbs)} />
      </View>
      {m.known < m.total ? (
        <Text variant="small" tone="textMuted" testID="meal-known">
          {lt.live.knownOf(m.known, m.total)}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: SPACE.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs },
});
