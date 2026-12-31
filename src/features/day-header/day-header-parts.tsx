// Pieces of the compact Day header: the metric names, the over-target line, the thin bar,
// the tappable frame and the "žinoma N %" line. Presentational only (numbers in, no data fetching).
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { MACRO_LETTER, MACRO_WORD } from '@/components/ui/macro-chip';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { HEIGHTS, RADII, SPACE, STROKE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import type { Tokens } from '@/theme/tokens';
import { metricView, showKnown, type MetricInput, type MetricKey, type MetricView } from './day-header-math';

type Meta = { key: MetricKey; short: string; word: string; unit: string };
const META: Record<MetricKey, Meta> = {
  kcal: { key: 'kcal', short: lt.units.kcal, word: lt.day.calories, unit: lt.units.kcal },
  protein: { key: 'protein', short: MACRO_LETTER.protein, word: MACRO_WORD.protein, unit: lt.units.g },
  fat: { key: 'fat', short: MACRO_LETTER.fat, word: MACRO_WORD.fat, unit: lt.units.g },
  carbs: { key: 'carbs', short: MACRO_LETTER.carbs, word: MACRO_WORD.carbs, unit: lt.units.g },
};
export const metricMeta = (k: MetricKey): Meta => META[k];

/** The "+12 %" words (or "+<1 %"). */
export const overText = (v: MetricView): string => lt.dayHeader.over(v.overUnderOne ? lt.ui.ring.percentUnderOne : lt.ui.ring.percent(v.overPercent ?? 0));

/** What a screen reader says for the whole tile: "Kalorijos 1 240 iš 2 100 kcal, 59 %" / "..., viršyta +12 %" / "Baltymai nežinoma". */
export function metricLabel(key: MetricKey, input: MetricInput, v: MetricView = metricView(input)): string {
  const { word, unit } = META[key];
  if (v.state === 'unknown') return lt.dayHeader.srUnknown(word);
  const eaten = formatNumber(input.eaten as number);
  if (v.state === 'noGoal') return lt.dayHeader.srNoGoal(word, eaten, unit);
  const target = formatNumber(input.target as number);
  if (v.state === 'over') return lt.dayHeader.srOver(word, eaten, target, unit, overText(v));
  return lt.dayHeader.srOf(word, eaten, target, unit, v.percent ?? 0);
}

/** The colour of the letter / bar of a metric: kcal is the primary colour, B / R / A their macro colours. */
export function metricColors(t: Tokens, key: MetricKey): { fill: string; text: string } {
  return key === 'kcal' ? { fill: t.color.primary, text: t.color.text } : t.macro[key];
}

/** Icon + "+12 %" in the "over" colour: the status is an icon AND words, never the colour alone. */
export function OverLine({ view, testID }: { view: MetricView; testID?: string }) {
  const t = useTokens();
  return (
    <View style={styles.overRow} testID={testID}>
      <Icon name="virsyta" size={14} color={t.color.over} />
      <Text variant="tabStrong" numberOfLines={1} style={{ color: t.color.over }}>
        {overText(view)}
      </Text>
    </View>
  );
}

/** A thin bar; over the goal it is full and in the "over" colour. */
export function ThinBar({ view, fill }: { view: MetricView; fill: string }) {
  const t = useTokens();
  return (
    <View style={[styles.track, { backgroundColor: t.color.line }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <View style={{ height: STROKE.bar / 2, width: `${Math.round(view.fraction * 100)}%`, backgroundColor: view.state === 'over' ? t.color.over : fill }} />
    </View>
  );
}

/** The whole tile is one button (at least 44 px each way) with a spoken summary. */
export function TilePress({ label, onPress, style, testID, hint = lt.dayHeader.detailsHint, expanded, children }: { label: string; onPress: () => void; style?: object; testID?: string; /** what a tap does, said aloud (default: opens the details) */ hint?: string; /** only for a tile that opens its detailed view in place */ expanded?: boolean; children: ReactNode }) {
  const t = useTokens();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      aria-expanded={expanded}
      onPress={onPress}
      testID={testID}
      style={[styles.tile, { backgroundColor: t.color.surface, borderColor: t.color.line }, style]}
    >
      {children}
    </Pressable>
  );
}

/** "žinoma 60 %" with an icon, only when part of the day's data is unknown. */
export function KnownLine({ percent }: { percent: number | null }) {
  const t = useTokens();
  if (!showKnown(percent)) return null;
  return (
    <View style={styles.knownRow} accessible accessibilityLabel={lt.dayHeader.srKnown(percent)} testID="day-header-known">
      <Icon name="neaisku" size={14} color={t.color.textMuted} />
      <Text variant="micro" tone="textMuted">{lt.dayHeader.known(percent)}</Text>
    </View>
  );
}

/** The frame of a tile that is not a button (a loading or failed tile: its retry button sits inside). */
export function TileBox({ style, testID, children }: { style?: object; testID?: string; children: ReactNode }) {
  const t = useTokens();
  return (
    <View testID={testID} style={[styles.tile, { backgroundColor: t.color.surface, borderColor: t.color.line }, style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { minHeight: HEIGHTS.touch, minWidth: HEIGHTS.touch, borderWidth: 1, borderRadius: RADII.card, paddingVertical: SPACE.sm, paddingHorizontal: SPACE.xs, gap: SPACE.xs, overflow: 'hidden' },
  overRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs },
  track: { height: STROKE.bar / 2, borderRadius: RADII.tag / 3, overflow: 'hidden' },
  knownRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs },
});
