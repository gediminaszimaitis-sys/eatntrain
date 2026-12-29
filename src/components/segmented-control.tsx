import { Pressable, StyleSheet, View } from 'react-native';

import { HEIGHTS, RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Text } from './text';

type Option<T extends string> = { value: T; label: string };
type Props<T extends string> = {
  options: readonly Option<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  /** `tab` (default): switches a view (tablist / tab). `radio`: picks one value, e.g. "150 g" (radiogroup / radio). */
  semantics?: 'tab' | 'radio';
};

/**
 * One choice of a few (e.g. Viską ¾ ½ ¼). The chosen one has a soft lime fill, a thick dark frame and bold text:
 * shape and weight, not colour alone.
 */
export function SegmentedControl<T extends string>({ options, value, onChange, label, semantics = 'tab' }: Props<T>) {
  const t = useTokens();
  const radio = semantics === 'radio';
  return (
    <View accessibilityRole={radio ? 'radiogroup' : 'tablist'} accessibilityLabel={label} style={styles.row}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole={radio ? 'radio' : 'tab'}
            accessibilityState={radio ? { checked: on } : undefined}
            aria-checked={radio ? on : undefined}
            aria-selected={radio ? undefined : on}
            onPress={() => onChange(o.value)}
            style={[
              styles.item,
              on
                ? { backgroundColor: t.color.accentSoft, borderColor: t.color.primary, borderWidth: 2.5 }
                : { backgroundColor: t.color.surface, borderColor: t.color.lineStrong, borderWidth: 1.5 },
            ]}
          >
            <Text variant={on ? 'bodyStrong' : 'body'} lines={1} style={styles.label}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACE.sm },
  item: { flex: 1, minHeight: HEIGHTS.touch, borderRadius: RADII.button, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACE.xs },
  label: { fontSize: 14, lineHeight: 20 },
});
