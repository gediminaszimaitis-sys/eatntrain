import { StyleSheet, View } from 'react-native';

import { RADII, STROKE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

type Props = { value: number; max: number; label: string; text: string };

/** A thin straight progress bar (water, small amounts). The same information must also be shown as text next to it (`text` is read aloud). */
export function ProgressBar({ value, max, label, text }: Props) {
  const t = useTokens();
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: Math.round(max), now: Math.round(Math.min(value, max)), text }}
      style={[styles.track, { backgroundColor: t.color.line }]}
    >
      <View style={[styles.fill, { backgroundColor: t.color.primary, width: `${ratio * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: STROKE.bar, borderRadius: RADII.tag / 3, overflow: 'hidden' },
  fill: { height: STROKE.bar },
});
