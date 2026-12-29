import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

type Props = {
  title: string;
  statement: string;
  detail: string;
  /** The picture of the progress: the ring (kcal) or the macro bars (protein). The statement is text, the picture only repeats it. */
  visual: ReactNode;
  /** Shows a check mark (goal reached). */
  reached?: boolean;
  /** Shows the "more than the goal" icon (over the target). */
  over?: boolean;
  /** Extra lines under the detail (e.g. "the number is incomplete"); empty ones are skipped. */
  notes?: (string | null)[];
};

/** Big "remaining" card of the day: the statement in words, then the ring or bars. */
export function GoalCard({ title, statement, detail, visual, reached, over, notes }: Props) {
  const t = useTokens();
  return (
    <Card>
      <Text variant="smallStrong" tone="textMuted">
        {title}
      </Text>
      <View style={styles.row}>
        {reached ? <Icon name="patikrinta" size={24} color={t.color.primary} /> : null}
        {over ? <Icon name="virsyta" size={24} color={t.color.over} /> : null}
        <Text variant="h2" tone={reached ? 'primary' : over ? 'over' : 'text'} style={styles.statement}>
          {statement}
        </Text>
      </View>
      <View style={styles.visual}>{visual}</View>
      <Text variant="small" tone="textMuted">
        {detail}
      </Text>
      {(notes ?? []).filter((n): n is string => !!n).map((n) => (
        <View key={n} style={styles.row}>
          <Icon name="ispejimas" size={18} color={t.state.unclear.text} />
          <Text variant="small" tone="unclear" style={styles.statement}>
            {n}
          </Text>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  statement: { flexShrink: 1 },
  visual: { alignItems: 'stretch' },
});
