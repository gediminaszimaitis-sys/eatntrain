import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Text, type TextTone } from './text';

type Props = { label: string; icon: keyof typeof Ionicons.glyphMap; tone?: TextTone };

/** Small label with icon + text, so meaning never depends on colour alone. */
export function Tag({ label, icon, tone = 'textMuted' }: Props) {
  const { colors } = useTheme();
  return (
    <View style={[styles.tag, { borderColor: colors.border }]}>
      <Ionicons name={icon} size={14} color={colors[tone]} />
      <Text variant="caption" tone={tone}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
});
