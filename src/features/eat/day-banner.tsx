import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { RADIUS, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { dayLabelWithRelative } from './day-label';

type Props = { label: string; day: string; today: string };

/** Shows which day an entry goes to. Rendered only when that day is not today. */
export function DayBanner({ label, day, today }: Props) {
  const { colors } = useTheme();
  if (day === today) return null;
  return (
    <View
      testID="day-banner"
      accessibilityRole="alert"
      style={[styles.box, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}
    >
      <Ionicons name="calendar-outline" size={20} color={colors.primary} />
      <Text variant="captionStrong" style={styles.text}>
        {`${label}: ${dayLabelWithRelative(day, today)}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 2,
    borderRadius: RADIUS,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  text: { flex: 1 },
});
