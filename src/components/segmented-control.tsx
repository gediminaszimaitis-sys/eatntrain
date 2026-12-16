import { Pressable, StyleSheet, View } from 'react-native';

import { MIN_TOUCH, RADIUS } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { Text } from './text';

type Option<T extends string> = { value: T; label: string };
type Props<T extends string> = { options: readonly Option<T>[]; value: T; onChange: (v: T) => void; label: string };

/**
 * Equal-width segments in one line. Selected = bold text + filled background + thick bottom bar
 * (shape and weight, not colour alone).
 */
export function SegmentedControl<T extends string>({ options, value, onChange, label }: Props<T>) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.row, { borderColor: colors.border }]}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            aria-selected={selected}
            onPress={() => onChange(o.value)}
            style={[
              styles.segment,
              { backgroundColor: selected ? colors.primarySoft : colors.surface },
              selected && { borderBottomColor: colors.primary, borderBottomWidth: 4 },
            ]}
          >
            <Text variant={selected ? 'captionStrong' : 'caption'} style={styles.label} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderWidth: 1, borderRadius: RADIUS, overflow: 'hidden' },
  segment: { flex: 1, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  label: { fontSize: 14, lineHeight: 20 },
});
