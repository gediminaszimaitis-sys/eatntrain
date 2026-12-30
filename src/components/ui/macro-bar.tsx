import { StyleSheet, View } from 'react-native';

import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { RADII, SPACE, STROKE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import type { MacroKey } from '@/theme/tokens';
import { MACRO_LETTER, MACRO_WORD } from './macro-chip';
import { Text } from '../text';

/** `value` null = not known (never 0): the row says "–" and an empty bar. */
export type MacroAmount = { value: number | null; goal: number | null };

/** "B 80 / 120 g": the numbers are always written, the bar only shows them. */
export const macroText = (a: MacroAmount): string => {
  const v = a.value === null ? lt.dayHeader.unknownValue : formatNumber(a.value);
  return a.goal === null ? (a.value === null ? v : `${v} g`) : `${v} / ${formatNumber(a.goal)} g`;
};

function Row({ macro, amount }: { macro: MacroKey; amount: MacroAmount }) {
  const t = useTokens();
  const f = amount.value !== null && amount.goal && amount.goal > 0 ? Math.min(1, Math.max(0, amount.value / amount.goal)) : 0;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={amount.value === null ? lt.dayHeader.srUnknown(MACRO_WORD[macro]) : `${MACRO_WORD[macro]} ${macroText(amount)}`} style={styles.row}>
      <Text variant="smallStrong" style={[styles.letter, { color: t.macro[macro].text }]}>
        {MACRO_LETTER[macro]}
      </Text>
      <View style={[styles.track, { backgroundColor: t.color.line }]}>
        <View style={[styles.fill, { width: `${Math.round(f * 100)}%`, backgroundColor: t.macro[macro].fill }]} />
      </View>
      <Text variant="number" style={styles.value}>
        {macroText(amount)}
      </Text>
    </View>
  );
}

/** Three bars: Baltymai (B), Riebalai (R), Angliavandeniai (A). A macro that is left out (no data to show) gets no row. */
export function MacroBar({ protein, fat, carbs }: { protein?: MacroAmount; fat?: MacroAmount; carbs?: MacroAmount }) {
  return (
    <View style={styles.wrap} accessibilityLabel={lt.ui.macroBars}>
      {protein ? <Row macro="protein" amount={protein} /> : null}
      {fat ? <Row macro="fat" amount={fat} /> : null}
      {carbs ? <Row macro="carbs" amount={carbs} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACE.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  letter: { width: 16, textAlign: 'center' },
  track: { flex: 1, height: STROKE.bar, borderRadius: RADII.tag / 3, overflow: 'hidden' },
  fill: { height: STROKE.bar },
  value: { minWidth: 92, textAlign: 'right', flexShrink: 0 },
});
