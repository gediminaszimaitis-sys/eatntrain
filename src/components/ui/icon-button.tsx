import { Pressable, StyleSheet } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { HEIGHTS, RADII } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

type Props = {
  icon: IconName;
  /** REQUIRED: the name a screen reader says. An icon-only button without it does not compile. */
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** `outlined`: a lineStrong frame; `plain`: just the icon. */
  variant?: 'plain' | 'outlined';
};

export function IconButton({ icon, label, onPress, disabled, variant = 'plain' }: Props) {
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
        disabled && styles.off,
      ]}
    >
      <Icon name={icon} size={22} color={t.color.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { width: HEIGHTS.touch, height: HEIGHTS.touch, borderRadius: RADII.button, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.45 },
});
