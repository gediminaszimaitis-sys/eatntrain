import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { MacroBar, type MacroAmount } from '@/components/ui/macro-bar';
import { ProgressRing } from '@/components/ui/progress-ring';
import { lt } from '@/i18n/lt';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

export type Goal = {
  title: string;
  statement: string;
  detail: string;
  value: number;
  max: number;
  reached?: boolean;
  over?: boolean;
};

/** Fat or carbohydrates: a bar row and, when some entries have no value, a note. */
export type Mini = { key: 'fat' | 'carbs'; title: string; amount: MacroAmount; note?: string };

/** One card: the kcal ring with its words, then the protein, fat and carbohydrate bars. */
export function DaySummary({ kcal, protein, minis }: { kcal: Goal; protein: Goal; minis: Mini[] }) {
  const t = useTokens();
  const fat = minis.find((m) => m.key === 'fat');
  const carbs = minis.find((m) => m.key === 'carbs');
  return (
    <Card>
      <Text variant="smallStrong" tone="textMuted">
        {kcal.title}
      </Text>
      <View style={styles.row}>
        {kcal.over ? <Icon name="virsyta" size={24} color={t.color.over} /> : null}
        <Text variant="h2" tone={kcal.over ? 'over' : 'text'} style={styles.flex}>
          {kcal.statement}
        </Text>
      </View>
      <View style={styles.center} testID="day-kcal-ring">
        <ProgressRing value={kcal.value} goal={kcal.max} unit={lt.units.kcal} size={140} on="surface" />
      </View>
      <Text variant="small" tone="textMuted">
        {kcal.detail}
      </Text>
      <View style={styles.row}>
        {protein.reached ? <Icon name="patikrinta" size={24} color={t.color.primary} /> : null}
        <Text variant="h2" tone={protein.reached ? 'primary' : 'text'} style={styles.flex}>
          {protein.statement}
        </Text>
      </View>
      <MacroBar protein={{ value: protein.value, goal: protein.max }} fat={fat?.amount} carbs={carbs?.amount} />
      {minis.filter((m) => m.note).map((m) => (
        <View key={m.key} style={styles.row}>
          <Icon name="ispejimas" size={16} color={t.state.unclear.text} />
          <Text variant="small" tone="warning" style={styles.flex}>
            {`${m.title}: ${m.note}`}
          </Text>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  center: { alignItems: 'center' },
  flex: { flex: 1, flexShrink: 1 },
});
