import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';

import { lt } from '@/i18n/lt';
import { MIN_TOUCH, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Text } from './text';

export function BackButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={lt.common.back} onPress={onPress} style={styles.button}>
      <Ionicons name="chevron-back" size={24} color={colors.primary} />
      <Text variant="strong" tone="primary">
        {lt.common.back}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACING.xs,
    marginLeft: -SPACING.sm,
    paddingRight: SPACING.md,
  },
});
