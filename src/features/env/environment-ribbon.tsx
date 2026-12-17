import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

/** Thin strip across the top of the sketch build, so it cannot be mistaken for the real app. */
export function EnvironmentRibbon({ topInset = 0 }: { topInset?: number }) {
  const { colors } = useTheme();
  return (
    <View
      testID="env-ribbon"
      style={[styles.bar, { backgroundColor: colors.warning, paddingTop: topInset + 2 }]}
    >
      <Text variant="captionStrong" style={{ color: colors.background }}>
        {lt.env.ribbon}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { alignItems: 'center', paddingBottom: 2, paddingHorizontal: SPACING.sm },
});
