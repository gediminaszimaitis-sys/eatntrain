import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { RADIUS, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

/** Permanent note on every screen that still shows fictional data (it goes away when the screen uses real data). */
export function SampleDataBanner() {
  const { colors } = useTheme();
  return (
    <View
      testID="sample-data-banner"
      style={[styles.box, { borderColor: colors.warning, backgroundColor: colors.surface }]}
    >
      <Ionicons name="flask-outline" size={16} color={colors.warning} />
      <Text variant="captionStrong" tone="warning" style={styles.text}>
        {lt.env.sampleData}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: RADIUS,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  text: { flex: 1 },
});
