import { StyleSheet, View } from 'react-native';

import { SPACING } from '@/theme/layout';
import { Chip } from './chip';

type Option<T extends string> = { value: T; label: string };
type Props<T extends string> = {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
};

/** A group of mutually exclusive chips that wraps onto new lines on narrow screens. */
export function ChipRow<T extends string>({ options, value, onChange, label }: Props<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
      {options.map((o) => (
        <Chip key={o.value} label={o.label} selected={o.value === value} onPress={() => onChange(o.value)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm } });
