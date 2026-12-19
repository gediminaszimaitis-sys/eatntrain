import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';

import { MIN_TOUCH, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Text } from './text';

/** A tick box with its words, at least 44 px high. The state is shown by an icon and by the screen reader, not by colour alone. */
export function Checkbox({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  const { colors } = useTheme();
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
      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={26} color={checked ? colors.primary : colors.text} />
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  text: { flex: 1 },
});
