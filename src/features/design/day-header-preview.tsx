// /dizainas: the compact Day header (UI.2) with four made-up states, drawn by the same component the real Diena uses.
// Tapping a tile here only shows a note: the real Diena opens the details sheet.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Notice } from '@/components/notice';
import { Text } from '@/components/text';
import { DayHeaderRings } from '@/features/day-header/day-header-rings';
import type { DayHeaderData } from '@/features/day-header/day-header-math';
import { lt } from '@/i18n/lt';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';

const kcalOf = (eaten: number | null): DayHeaderData['kcal'] => ({ eaten, target: 2100 });

/** Made-up examples (not anyone's real data). */
export const DAY_HEADER_EXAMPLES: readonly DayHeaderData[] = [
  // Normalu
  { kcal: kcalOf(1240), protein: { eaten: 70, target: 120 }, fat: { eaten: 38, target: 65 }, carbs: { eaten: 140, target: 240 }, knownPercent: 100 },
  // Arti tikslo
  { kcal: kcalOf(1985), protein: { eaten: 114, target: 120 }, fat: { eaten: 60, target: 65 }, carbs: { eaten: 226, target: 240 }, knownPercent: 100 },
  // Viršyta +12 %: kcal 2 350 / 2 100, fat 12 % over (73 / 65)
  { kcal: kcalOf(2350), protein: { eaten: 118, target: 120 }, fat: { eaten: 73, target: 65 }, carbs: { eaten: 232, target: 240 }, knownPercent: 100 },
  // Nežinoma dalis: 3 of 5 entries known; kcal is known, protein and fat are not
  { kcal: kcalOf(980), protein: { eaten: null, target: 120 }, fat: { eaten: null, target: 65 }, carbs: { eaten: 96, target: 240 }, knownPercent: 60 },
];

export function DayHeaderPreview() {
  const t = useTokens();
  const [tapped, setTapped] = useState<number | null>(null);
  return (
    <View style={styles.wrap} testID="day-header-preview">
      {DAY_HEADER_EXAMPLES.map((d, i) => (
        <View key={lt.dayHeader.states[i]} style={styles.state} testID={`day-header-preview-${i}`}>
          <Text variant="micro" tone="textMuted">{lt.dayHeader.states[i]}</Text>
          <View style={[styles.sample, { borderBottomColor: t.color.lineStrong }]}>
            <Text variant="h2">{lt.dayHeader.today}</Text>
            <DayHeaderRings data={d} onPressMetric={() => setTapped(i)} />
            {tapped === i ? <Notice variant="small" icon="pavyzdys" role="status">{lt.dayHeader.detailsNote}</Notice> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACE.md },
  state: { gap: SPACE.xs },
  // like the real Day: the header lies straight on the page (full 328 px), a line only separates the examples
  sample: { gap: SPACE.sm, paddingBottom: SPACE.md, borderBottomWidth: 1 },
});
