import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { MIN_TOUCH, RADIUS, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Text } from './text';

type IconName = keyof typeof Ionicons.glyphMap;

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  icon?: IconName;
  disabled?: boolean;
  accessibilityLabel?: string;
  fullWidth?: boolean;
};

export function Button({ label, onPress, variant = 'primary', icon, disabled, accessibilityLabel, fullWidth }: ButtonProps) {
  const { colors } = useTheme();
  const primary = variant === 'primary';
  const fg = primary ? colors.onPrimary : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        fullWidth && styles.full,
        primary
          ? { backgroundColor: colors.primary }
          : { backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 2 },
        disabled && { opacity: 0.45, borderStyle: 'dashed' },
      ]}
    >
      <View style={styles.row}>
        {icon ? <Ionicons name={icon} size={20} color={fg} /> : null}
        <Text variant="strong" style={{ color: fg }}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

type IconButtonProps = {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  filled?: boolean;
};

/** Icon-only button, 44 × 44 px. `label` is required for screen readers. */
export function IconButton({ icon, label, onPress, disabled, filled }: IconButtonProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.icon,
        filled
          ? { backgroundColor: colors.primary }
          : { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
        disabled && { opacity: 0.4 },
      ]}
    >
      <Ionicons name={icon} size={22} color={filled ? colors.onPrimary : colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS,
  },
  full: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  icon: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
