import { StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Text } from '@/components/text';
import type { MealId } from '@/domain/meals';
import { formatGrams, formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { getFood } from '@/mock/foods';
import { entryKcal, type MockEntry } from '@/mock/day';
import { StatusTag } from './status-tag';

type Props = {
  meal: MealId;
  entries: MockEntry[];
  /** Past days are read-only: no "+" and no copy button. */
  editable: boolean;
  canCopyYesterday: boolean;
  onAdd: () => void;
  onCopyYesterday: () => void;
};

export function MealSection({ meal, entries, editable, canCopyYesterday, onAdd, onCopyYesterday }: Props) {
  const { colors } = useTheme();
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
            <Text variant="caption" tone="textMuted">
              {formatKcal(subtotal)}
            </Text>
          ) : null}
        </View>
        {editable ? <IconButton icon="add" label={`${lt.day.addTo}: ${name}`} onPress={onAdd} filled /> : null}
      </View>

      {entries.length === 0 ? (
        <View style={styles.empty}>
          <Text tone="textMuted">{lt.day.emptyMeal}</Text>
          {editable && canCopyYesterday ? (
            <Button label={lt.day.copyYesterday} variant="secondary" icon="copy-outline" onPress={onCopyYesterday} />
          ) : null}
        </View>
      ) : (
        entries.map((e) => (
          <View key={e.id} style={[styles.entry, { borderTopColor: colors.border }]}>
            <View style={styles.entryText}>
              <Text variant="strong">{getFood(e.foodId)!.name}</Text>
              <Text variant="caption" tone="textMuted">
                {`${formatGrams(e.grams)} · ${formatKcal(entryKcal(e))}`}
              </Text>
            </View>
            <StatusTag status={e.status} />
          </View>
        ))
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  headerText: { flex: 1 },
  empty: { gap: SPACING.sm, alignItems: 'flex-start' },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  entryText: { flex: 1, gap: 2 },
});
