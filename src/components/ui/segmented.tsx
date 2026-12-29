import { Pressable, StyleSheet, View } from 'react-native';

import { HEIGHTS, RADII, SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { Text } from './text';

type Option<T extends string> = { value: T; label: string };
type Props<T extends string> = { options: readonly Option<T>[]; value: T; onChange: (v: T) => void; label: string };

/**
 * One choice of a few (e.g. Viską ¾ ½ ¼). The chosen one has a soft lime fill, a thick dark frame and bold text:
 * shape and weight, not colour alone.
 */
export function Segmented<T extends string>({ options, value, onChange, label }: Props<T>) {
  const t = useTokens();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} role="radiogroup" style={styles.row}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            onPress={() => onChange(o.value)}
            style={[
              styles.item,
              on
                ? { backgroundColor: t.color.accentSoft, borderColor: t.color.primary, borderWidth: 2.5 }
                : { backgroundColor: t.color.surface, borderColor: t.color.lineStrong, borderWidth: 1.5 },
            ]}
          >
            <Text variant={on ? 'bodyStrong' : 'body'} numberOfLines={1} style={styles.label}>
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
  label: { fontSize: 15 },
});
