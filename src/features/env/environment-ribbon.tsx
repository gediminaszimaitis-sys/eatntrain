import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';

import { HAIR, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

/** Thin strip across the top of the sketch build, so it cannot be mistaken for the real app. */
export function EnvironmentRibbon({ topInset = 0 }: { topInset?: number }) {
  const tok = useTokens();
  return (
    <View
      testID="env-ribbon"
      style={[styles.bar, { backgroundColor: tok.state.unclear.text, paddingTop: topInset + 2 }]}
    >
      <Text variant="smallStrong" style={{ color: tok.color.bg }}>
        {lt.env.ribbon}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { alignItems: 'center', paddingBottom: HAIR, paddingHorizontal: SPACE.sm },
});
