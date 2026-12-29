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
        <Text variant="label" tone={primary ? 'onAccent' : 'text'} style={[styles.label, primary ? styles.caps : variant === 'text' ? styles.underlined : null]}>
          {loading ? `${label}…` : label}
        </Text>
      </View>
    </Pressable>
  );
}

type IconButtonProps = {
  icon: IconName;
  /** REQUIRED: the name a screen reader says. An icon-only button without it does not compile. */
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** `outlined` (default): a lineStrong frame; `plain`: just the icon; `filled`: the lime "add" button. */
  variant?: 'plain' | 'outlined' | 'filled';
};

/** Icon-only button, 44 × 44 px. */
export function IconButton({ icon, label, onPress, disabled, variant = 'outlined' }: IconButtonProps) {
  const t = useTokens();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.box,
        variant === 'outlined' && { borderWidth: 1.5, borderColor: t.color.lineStrong, backgroundColor: t.color.surface },
        variant === 'filled' && { backgroundColor: t.color.accent },
        disabled && styles.off,
      ]}
    >
      <Icon name={icon} size={22} color={variant === 'filled' ? t.color.onAccent : t.color.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: RADII.button, paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm, alignItems: 'center', justifyContent: 'center', minWidth: HEIGHTS.touch },
  full: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACE.sm, maxWidth: '100%' },
  // a long label wraps inside the button instead of leaving it
  label: { flexShrink: 1, textAlign: 'center' },
  caps: { textTransform: 'uppercase' },
  underlined: { textDecorationLine: 'underline' },
  off: { opacity: 0.45 },
  box: { width: HEIGHTS.touch, height: HEIGHTS.touch, borderRadius: RADII.button, alignItems: 'center', justifyContent: 'center' },
});
