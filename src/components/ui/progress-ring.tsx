import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { STROKE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { typeStyle } from '@/theme/typography';
import { useCustomFonts } from '@/theme/use-font-gate';
import { Text } from './text';

type Props = {
  /** What has been eaten (never a guess: 0 is a real zero). */
  value: number;
  /** The goal; `null` = none set. */
  goal: number | null;
  unit: string;
  size?: number;
};

/** The words for the ring (also what a screen reader says): "1 450 iš 2 000 kcal", "135 kcal virš tikslo". */
export function ringText(value: number, goal: number | null, unit: string): string {
  if (goal === null) return `${formatNumber(value)} ${unit}, ${lt.ui.noGoal}`;
  if (value > goal) return `${formatNumber(value)} iš ${formatNumber(goal)} ${unit}, ${formatNumber(value - goal)} ${unit} ${lt.ui.overGoal}`;
  return `${formatNumber(value)} iš ${formatNumber(goal)} ${unit}`;
}

/** The share of the goal that is reached, 0..1 (more than the goal fills the ring). */
export const ringFraction = (value: number, goal: number | null): number => (goal && goal > 0 ? Math.min(1, Math.max(0, value / goal)) : 0);

/** Progress ring: the line is `primary` (dark in the light theme, lime in the dark theme) on a `line` track; the big number sits inside. */
export function ProgressRing({ value, goal, unit, size = 176 }: Props) {
  const t = useTokens();
  const custom = useCustomFonts();
  const r = (size - STROKE.ring) / 2;
  const c = 2 * Math.PI * r;
  const f = ringFraction(value, goal);
  const over = goal !== null && value > goal;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={ringText(value, goal, unit)} accessibilityValue={goal ? { min: 0, max: goal, now: Math.min(value, goal) } : undefined} style={{ width: size, height: size }}>
      <Svg width={size} height={size} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.color.line} strokeWidth={STROKE.ring} fill="none" />
        {f > 0 ? (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.color.primary} strokeWidth={STROKE.ring} fill="none" strokeDasharray={`${c * f} ${c}`} rotation={-90} origin={`${size / 2}, ${size / 2}`} />
        ) : null}
      </Svg>
      <View style={styles.center} pointerEvents="none">
        <Text variant="big" style={[typeStyle('big', custom), { fontSize: 40, lineHeight: 46 }]} testID="ring-number">
          {formatNumber(value)}
        </Text>
        <Text variant="small" tone="textMuted">
          {goal === null ? lt.ui.noGoal : over ? `${formatNumber(value - goal)} ${unit} ${lt.ui.overGoal}` : `${lt.ui.of} ${formatNumber(goal)} ${unit}`}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
