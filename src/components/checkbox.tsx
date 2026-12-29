import { Pressable, StyleSheet } from 'react-native';

import { Icon } from '@/components/icon';
import { MIN_TOUCH } from '@/theme/layout';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Text } from './text';

/** A tick box with its words, at least 44 px high. The state is shown by the shape of the icon and by the screen reader, not by colour alone. */
export function Checkbox({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  const t = useTokens();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled: !!disabled }}
      // the web build needs the aria attributes too, or a screen reader cannot tell whether the box is ticked
      aria-checked={checked}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={[styles.row, disabled && { opacity: 0.5 }]}
    >
      <Icon name={checked ? 'pazymeta' : 'nepazymeta'} size={26} color={checked ? t.color.primary : t.color.text} />
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  text: { flex: 1 },
});
