import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { dayLabelWithRelative } from './day-label';

type Props = { label: string; day: string; today: string; onToday?: () => void };

/** Shows which day an entry goes to. Rendered only when that day is not today. */
export function DayBanner({ label, day, today, onToday }: Props) {
  const tok = useTokens();
  if (day === today) return null;
  return (
    <View
      testID="day-banner"
      accessibilityRole="alert"
      style={[styles.box, { backgroundColor: tok.color.accentSoft, borderColor: tok.color.primary }]}
    >
      <View style={styles.row}>
        <Icon name="diena" size={20} color={tok.color.primary} />
        <Text variant="smallStrong" style={styles.text}>
          {`${label}: ${dayLabelWithRelative(day, today)}`}
        </Text>
      </View>
      {onToday ? (
        <View style={styles.action}>
          <Button label={lt.log.switchToToday} variant="secondary" onPress={onToday} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: SPACE.sm,
    borderWidth: 2,
    borderRadius: RADII.card,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.sm,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  text: { flex: 1 },
  action: { alignItems: 'flex-start' },
});
