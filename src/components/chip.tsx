import { Pressable, StyleSheet } from 'react-native';

import { Icon } from '@/components/icon';
import { MIN_TOUCH } from '@/theme/layout';
import { RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Text } from './text';

type Props = { label: string; selected: boolean; onPress: () => void };

/** Selectable chip. Selected state = check mark + bold text + thicker dark frame + soft lime fill (not colour alone). */
export function Chip({ label, selected, onPress }: Props) {
  const t = useTokens();
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      aria-selected={selected}
      onPress={onPress}
      style={[
        styles.chip,
        selected
          ? { backgroundColor: t.color.accentSoft, borderColor: t.color.primary, borderWidth: 2.5 }
          : { backgroundColor: t.color.surface, borderColor: t.color.lineStrong, borderWidth: 1.5 },
      ]}
    >
      {selected ? <Icon name="varnele" size={16} color={t.color.primary} /> : null}
      <Text variant={selected ? 'smallStrong' : 'small'} style={styles.label}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.xs,
    paddingHorizontal: SPACE.md,
    borderRadius: RADII.button,
    maxWidth: '100%',
  },
  label: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
});
