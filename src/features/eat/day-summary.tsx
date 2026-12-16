import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { ProgressBar } from '@/components/progress-bar';
import { Text } from '@/components/text';
import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

export type Goal = {
  title: string;
  statement: string;
  detail: string;
  value: number;
  max: number;
  reached?: boolean;
  over?: boolean;
};

export type Mini = { key: string; title: string; text: string; value: number; max: number; note?: string };

function GoalColumn({ goal }: { goal: Goal }) {
  const { colors } = useTheme();
  return (
    <View style={styles.col}>
      <View style={styles.titleRow}>
        <Text variant="captionStrong" tone="textMuted" style={styles.flex}>
          {goal.title}
        </Text>
        {goal.reached ? <Ionicons name="checkmark-circle" size={18} color={colors.primary} /> : null}
        {goal.over ? <Ionicons name="alert-circle-outline" size={18} color={colors.warning} /> : null}
      </View>
      <Text variant="h2" tone={goal.reached ? 'primary' : goal.over ? 'warning' : 'text'}>
        {goal.statement}
      </Text>
      <ProgressBar value={goal.value} max={goal.max} label={goal.title} text={goal.statement} />
      <Text variant="caption" tone="textMuted">
        {goal.detail}
      </Text>
    </View>
  );
}

/** One card: kcal and protein side by side, fat and carbohydrates compactly below. */
export function DaySummary({ kcal, protein, minis }: { kcal: Goal; protein: Goal; minis: Mini[] }) {
  const { colors } = useTheme();
  return (
    <Card>
      <View style={styles.pair}>
        <GoalColumn goal={kcal} />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <GoalColumn goal={protein} />
      </View>
      <View style={[styles.hr, { backgroundColor: colors.border }]} />
      <View style={styles.pair}>
        {minis.map((m) => (
          <View key={m.key} style={styles.col}>
            <Text variant="caption" tone="textMuted">
              <Text variant="captionStrong">{m.title}</Text>
              {` ${m.text}`}
            </Text>
            <ProgressBar value={m.value} max={m.max} label={m.title} text={m.text} />
            {m.note ? (
              <Text variant="caption" tone="warning">
                {m.note}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: SPACING.sm },
  col: { flex: 1, gap: 4, minWidth: 0 },
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  divider: { width: StyleSheet.hairlineWidth },
  hr: { height: StyleSheet.hairlineWidth },
});
