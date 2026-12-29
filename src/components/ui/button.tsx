import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { RADII, HEIGHTS, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Text } from './text';

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'text';

type Props = {
  label: string;
  onPress: () => void;
  /** primary: lime background, dark text, CAPITALS (only through the style; the words stay as written). */
  variant?: ButtonVariant;
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string;
};

export function Button({ label, onPress, variant = 'primary', icon, disabled, loading, fullWidth, accessibilityLabel }: Props) {
  const t = useTokens();
  const off = !!disabled || !!loading;
  const primary = variant === 'primary';
  const fg = primary ? t.color.onAccent : t.color.text;
  const box =
    variant === 'primary'
      ? { backgroundColor: t.color.accent, borderColor: t.color.accent, borderWidth: 0 }
      : variant === 'secondary'
        ? { backgroundColor: t.color.surface, borderColor: t.color.lineStrong, borderWidth: 1.5 }
        : variant === 'soft'
          ? { backgroundColor: t.color.accentSoft, borderColor: t.color.accentSoft, borderWidth: 0 }
          : { backgroundColor: 'transparent', borderColor: 'transparent', borderWidth: 0 };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: off, busy: !!loading }}
      aria-busy={loading ? true : undefined}
      disabled={off}
      onPress={onPress}
      style={[styles.base, { minHeight: primary ? HEIGHTS.primary : HEIGHTS.button }, fullWidth && styles.full, box, off && styles.off]}
    >
      <View style={styles.row}>
        {icon ? <Icon name={icon} size={20} color={fg} /> : null}
        <Text variant="label" tone={primary ? 'onAccent' : 'text'} style={primary ? styles.caps : variant === 'text' ? styles.underlined : undefined}>
          {loading ? `${label}…` : label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: RADII.button, paddingHorizontal: SPACE.lg, alignItems: 'center', justifyContent: 'center', minWidth: HEIGHTS.touch },
  full: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACE.sm },
  caps: { textTransform: 'uppercase' },
  underlined: { textDecorationLine: 'underline' },
  off: { opacity: 0.45 },
});
