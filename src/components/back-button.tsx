import { Pressable, StyleSheet } from 'react-native';

import { Icon } from '@/components/icon';
import { lt } from '@/i18n/lt';
import { MIN_TOUCH } from '@/theme/layout';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Text } from './text';

export function BackButton({ onPress }: { onPress: () => void }) {
  const t = useTokens();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={lt.common.back} onPress={onPress} style={styles.button}>
      <Icon name="atgal" size={24} color={t.color.primary} />
      <Text variant="bodyStrong" tone="primary">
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
    gap: SPACE.xs,
    marginLeft: -SPACE.sm,
    paddingRight: SPACE.md,
  },
});
