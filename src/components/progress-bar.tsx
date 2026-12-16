import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/use-theme';

type Props = { value: number; max: number; label: string; text: string };

/** Progress bar. The same information must also be shown as text next to it (`text` is read aloud). */
export function ProgressBar({ value, max, label, text }: Props) {
  const { colors } = useTheme();
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: Math.round(max), now: Math.round(Math.min(value, max)), text }}
      style={[styles.track, { backgroundColor: colors.track }]}
    >
      <View style={[styles.fill, { backgroundColor: colors.primary, width: `${ratio * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 10, borderRadius: 5, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5 },
});
