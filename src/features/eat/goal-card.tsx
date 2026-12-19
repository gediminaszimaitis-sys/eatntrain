import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { ProgressBar } from '@/components/progress-bar';
import { Text } from '@/components/text';
import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

type Props = {
  title: string;
  statement: string;
  detail: string;
  value: number;
  max: number;
  /** Shows a check mark (goal reached). */
  reached?: boolean;
  /** Shows an info mark (over the target). */
  over?: boolean;
  /** Extra lines under the detail (e.g. "the number is incomplete"); empty ones are skipped. */
  notes?: (string | null)[];
};

/** Big "remaining" card: the statement is text, the bar only repeats it. */
export function GoalCard({ title, statement, detail, value, max, reached, over, notes }: Props) {
  const { colors } = useTheme();
  return (
    <Card>
      <Text variant="captionStrong" tone="textMuted">
        {title}
      </Text>
      <View style={styles.row}>
        {reached ? <Ionicons name="checkmark-circle" size={28} color={colors.primary} /> : null}
        {over ? <Ionicons name="alert-circle-outline" size={28} color={colors.warning} /> : null}
        <Text variant="big" tone={reached ? 'primary' : over ? 'warning' : 'text'} style={styles.statement}>
          {statement}
        </Text>
      </View>
      <ProgressBar value={value} max={max} label={title} text={statement} />
      <Text variant="caption" tone="textMuted">
        {detail}
      </Text>
      {(notes ?? []).filter((n): n is string => !!n).map((n) => (
        <View key={n} style={styles.row}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.warning} />
          <Text variant="caption" tone="warning" style={styles.statement}>
            {n}
          </Text>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  statement: { flexShrink: 1 },
});
