import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Text } from './text';

/** A small note with an icon in front (instead of a text sign like "ℹ" or "↻"): the icon is decoration, the words carry the meaning. */
export function NoteLine({ icon, text }: { icon: IconName; text: string }) {
  const t = useTokens();
  return (
    <View style={styles.row}>
      <Icon name={icon} size={16} color={t.color.textMuted} />
      <Text variant="small" style={styles.text}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.sm },
  text: { flex: 1 },
});
