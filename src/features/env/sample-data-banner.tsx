import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { RADIUS, SPACING } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

/** Permanent note on every screen that still shows fictional data (it goes away when the screen uses real data). */
export function SampleDataBanner() {
  const tok = useTokens();
  return (
    <View
      testID="sample-data-banner"
      style={[styles.box, { borderColor: tok.state.unclear.text, backgroundColor: tok.color.surface }]}
    >
      <Icon name="pavyzdys" size={16} color={tok.state.unclear.text} />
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
