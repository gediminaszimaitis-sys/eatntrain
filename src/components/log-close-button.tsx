import { Pressable, StyleSheet } from 'react-native';

import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { lt } from '@/i18n/lt';
import { MIN_TOUCH } from '@/theme/layout';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { useCloseLog } from '@/navigation/use-close-log';

/** Top of the log screen: closes it and returns to the tab it was opened from (Diena if there is none). */
export function LogCloseButton() {
  const t = useTokens();
  const close = useCloseLog();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={lt.common.close} onPress={close} style={styles.button}>
      <Icon name="uzdaryti" size={24} color={t.color.primary} />
      <Text variant="bodyStrong" tone="primary">
        {lt.common.close}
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
    paddingLeft: SPACE.sm,
    paddingRight: SPACE.md,
  },
});
