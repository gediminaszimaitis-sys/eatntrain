import { Pressable, StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Text } from '@/components/text';
import type { MealId } from '@/domain/meals';
import { formatGrams, formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { HAIR, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';
import { getFood } from '@/mock/foods';
import { entryKcal, type MockEntry } from '@/mock/day';
import { StatusTag } from './status-tag';

type Props = {
  meal: MealId;
  entries: MockEntry[];
  /** Label of the copy button, or null when the previous day has nothing for this meal. */
  copyLabel: string | null;
  onAdd: () => void;
  onCopy: () => void;
  onOpenEntry: (entry: MockEntry) => void;
};

export function MealSection({ meal, entries, copyLabel, onAdd, onCopy, onOpenEntry }: Props) {
  const tok = useTokens();
  const name = lt.meals[meal];
  const subtotal = entries.reduce((a, e) => a + entryKcal(e), 0);
  return (
    <Card>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text variant="h2" role="heading" aria-level={2}>
            {name}
          </Text>
          {entries.length > 0 ? (
            <Text variant="small" tone="textMuted">
              {formatKcal(subtotal)}
            </Text>
          ) : null}
        </View>
        <IconButton icon="irasyti" label={`${lt.day.addTo}: ${name}`} onPress={onAdd} variant="filled" />
      </View>

      {entries.length === 0 ? (
        <View style={styles.empty}>
          <Text tone="textMuted">{lt.day.emptyMeal}</Text>
          {copyLabel ? <Button label={copyLabel} variant="secondary" icon="kopijuoti" onPress={onCopy} /> : null}
        </View>
      ) : (
        entries.map((e) => {
          const food = getFood(e.foodId)!;
          return (
            <Pressable
              key={e.id}
              accessibilityRole="link"
              accessibilityLabel={`${lt.day.entryOpen}: ${food.name}`}
              onPress={() => onOpenEntry(e)}
              style={[styles.entry, { borderTopColor: tok.color.line }]}
            >
              <View style={styles.entryText}>
                <Text variant="bodyStrong" lines={2}>{food.name}</Text>
                <Text variant="small" tone="textMuted">
                  {`${formatGrams(e.grams)} · ${formatKcal(entryKcal(e))}`}
                </Text>
              </View>
              <StatusTag status={e.status} />
            </Pressable>
          );
        })
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  headerText: { flex: 1 },
  empty: { gap: SPACE.sm, alignItems: 'flex-start' },
  entry: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  entryText: { flex: 1, gap: HAIR },
});
