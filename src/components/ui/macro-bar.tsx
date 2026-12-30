import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { RADII, SPACE, STROKE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import type { MacroKey } from '@/theme/tokens';
import { MACRO_LETTER, MACRO_WORD } from './macro-chip';
import { ringModel } from './ring-math';
import { Text } from '../text';

/** `value` null = not known (never 0): the row says "–" and an empty bar. */
export type MacroAmount = { value: number | null; goal: number | null };

/** "B 80 / 120 g": the numbers are always written, the bar only shows them. */
export const macroText = (a: MacroAmount): string => {
  const v = a.value === null ? lt.dayHeader.unknownValue : formatNumber(a.value);
  return a.goal === null ? (a.value === null ? v : `${v} g`) : `${v} / ${formatNumber(a.goal)} g`;
};

/** "+27 %" for an amount above its goal (same rules as the rings: "+<1 %" under one percent); null when not over. */
export function macroOverText(a: MacroAmount): string | null {
  if (a.value === null) return null;
  const m = ringModel(a.value, a.goal);
  if (!m.hasGoal || !m.isOver) return null;
  return lt.dayHeader.over(m.overUnderOnePercent ? lt.ui.ring.percentUnderOne : lt.ui.ring.percent(m.overPercent ?? 0));
}

function Row({ macro, amount }: { macro: MacroKey; amount: MacroAmount }) {
  const t = useTokens();
  const f = amount.value !== null && amount.goal && amount.goal > 0 ? Math.min(1, Math.max(0, amount.value / amount.goal)) : 0;
  const over = macroOverText(amount);
  const label = amount.value === null ? lt.dayHeader.srUnknown(MACRO_WORD[macro]) : `${MACRO_WORD[macro]} ${macroText(amount)}${over ? `, ${lt.dayHeader.srOverShort(over)}` : ''}`;
  return (
    <View style={styles.rowWrap}>
      <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.row}>
        <Text variant="smallStrong" style={[styles.letter, { color: t.macro[macro].text }]}>
          {MACRO_LETTER[macro]}
        </Text>
        <View style={[styles.track, { backgroundColor: t.color.line }]}>
          <View style={[styles.fill, { width: `${Math.round(f * 100)}%`, backgroundColor: over ? t.color.over : t.macro[macro].fill }]} />
        </View>
        <Text variant="number" style={styles.value}>
          {macroText(amount)}
        </Text>
      </View>
      {over ? (
        <View style={styles.overRow} testID={`macro-over-${macro}`}>
          <Icon name="virsyta" size={14} color={t.color.over} />
          <Text variant="tabStrong" style={{ color: t.color.over }}>
            {over}
          </Text>
        </View>
      ) : null}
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
  rowWrap: { gap: SPACE.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  overRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: SPACE.xs },
  letter: { width: 16, textAlign: 'center' },
  track: { flex: 1, height: STROKE.bar, borderRadius: RADII.tag / 3, overflow: 'hidden' },
  fill: { height: STROKE.bar },
  value: { minWidth: 92, textAlign: 'right', flexShrink: 0 },
});
