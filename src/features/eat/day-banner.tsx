import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { RADIUS, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { dayLabelWithRelative } from './day-label';

type Props = { label: string; day: string; today: string; onToday?: () => void };

/** Shows which day an entry goes to. Rendered only when that day is not today. */
export function DayBanner({ label, day, today, onToday }: Props) {
  const { colors } = useTheme();
  if (day === today) return null;
  return (
    <View
      testID="day-banner"
      accessibilityRole="alert"
      style={[styles.box, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}
    >
      <View style={styles.row}>
        <Ionicons name="calendar-outline" size={20} color={colors.primary} />
        <Text variant="captionStrong" style={styles.text}>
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
    gap: SPACING.sm,
    borderWidth: 2,
    borderRadius: RADIUS,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  text: { flex: 1 },
  action: { alignItems: 'flex-start' },
});
