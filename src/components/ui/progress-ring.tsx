import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { Icon } from '@/components/icon';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { HAIR, STROKE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { FONT, typeStyle } from '@/theme/typography';
import { useCustomFonts } from '@/theme/use-font-gate';
import { arcDash, haloDash, ringModel, ringTextPlan, type RingLine, type RingModel } from './ring-math';
import { Text } from '../text';

type Props = {
  /** What has been eaten (never a guess: 0 is a real zero). */
  value: number;
  /** The goal; `null` (or 0) = none set. */
  goal: number | null;
  unit: string;
  /** 176 or 140. */
  size?: number;
  /** The colour the ring lies on (the halo around the overshoot arc has that colour): the page (`bg`, default) or a card (`surface`). */
  on?: 'bg' | 'surface';
  testID?: string;
};

const percentText = (m: RingModel): string => (m.overUnderOnePercent ? lt.ui.ring.percentUnderOne : lt.ui.ring.percent(m.overPercent ?? 0));

/** What a screen reader says: "2 135 iš 2 000 kcal, viršyta 135 kcal, 7 procentai". */
export function ringText(value: number, goal: number | null, unit: string): string {
  const m = ringModel(value, goal);
  const v = formatNumber(value);
  if (!m.hasGoal) return lt.ui.ring.srNoGoal(v, unit);
  const g = formatNumber(goal as number);
  if (!m.isOver) return lt.ui.ring.srOf(v, g, unit);
  const pct = m.overUnderOnePercent ? lt.ui.ring.srPercentUnderOne : lt.ui.ring.srPercent(m.overPercent ?? 0);
  return lt.ui.ring.srOver(v, g, unit, formatNumber(m.overAmount), pct);
}

/** The share of the goal that is reached, 0..1 (more than the goal fills the ring). */
export const ringFraction = (value: number, goal: number | null): number => ringModel(value, goal).fraction;

/** The words of the line under the number, the longest first (a shorter one is used when the long one does not fit the circle). */
export function ringLineCandidates(value: number, goal: number | null, unit: string): RingLine[] {
  const m = ringModel(value, goal);
  if (!m.hasGoal) return [{ text: lt.ui.ring.noGoalShort, icon: false }];
  const g = formatNumber(goal as number);
  if (!m.isOver) return [{ text: lt.ui.ring.ofGoalLine(g, unit), icon: false }, { text: lt.ui.ring.ofGoalLineShort(g), icon: false }];
  const pct = percentText(m);
  const full = lt.ui.ring.overLine(formatNumber(m.overAmount), unit, pct);
  const short = lt.ui.ring.overLineShort(pct);
  // the icon is ALWAYS there (the owner: status is never colour only); when icon + the long words do not fit, the words get shorter
  return [{ text: full, icon: true }, { text: short, icon: true }];
}

/**
 * Progress ring: the line is `primary` (dark in the light theme, lime in the dark theme) on a `line` track; the big number sits inside.
 * Above the goal the ring is full and a second, SOLID arc in `over` runs from 12 o'clock for the exceeded share (up to a full second turn).
 * At both ends of the arc a gap of background colour (3 px, butt ends) sets it apart from the full ring, not the colour pair alone (over /
 * primary is only 1.74 : 1 in the dark theme). From +100 % on the WHOLE ring is `over` (no ends, no second circle). The line under the number
 * says it in words with an icon ("+135 kcal · +7 %"), never without it. Everything inside stays in the inner circle (ring-math.ts).
 */
export function ProgressRing({ value, goal, unit, size = 176, on = 'bg', testID }: Props) {
  const t = useTokens();
  const custom = useCustomFonts();
  const m = ringModel(value, goal);
  const r = (size - STROKE.ring) / 2;
  const c = 2 * Math.PI * r;
  const halo = haloDash(c * m.overFraction, c);
  const numberText = formatNumber(value);
  const plan = ringTextPlan(size, numberText, ringLineCandidates(value, goal, unit));
  const lineColor = m.isOver ? t.color.over : t.color.textMuted;
  return (
    <View testID={testID} accessible accessibilityRole="progressbar" accessibilityLabel={ringText(value, goal, unit)} accessibilityValue={m.hasGoal ? { min: 0, max: goal as number, now: Math.min(value, goal as number) } : undefined} style={{ width: size, height: size }}>
      <Svg width={size} height={size} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.color.line} strokeWidth={STROKE.ring} fill="none" />
        {m.fraction > 0 ? (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.color.primary} strokeWidth={STROKE.ring} fill="none" strokeDasharray={`${c * m.fraction} ${c}`} rotation={-90} origin={`${size / 2}, ${size / 2}`} />
        ) : null}
        {m.overFraction > 0 ? (
          <>
            {halo.dash.length > 2 ? (
              <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.color[on]} strokeWidth={STROKE.ring} strokeLinecap="butt" fill="none" strokeDasharray={halo.dash.join(' ')} strokeDashoffset={halo.offset} rotation={-90} origin={`${size / 2}, ${size / 2}`} testID="ring-over-gap" />
            ) : null}
            <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.color.over} strokeWidth={STROKE.ring} strokeLinecap="butt" fill="none" strokeDasharray={arcDash(c * m.overFraction, c).join(' ')} rotation={-90} origin={`${size / 2}, ${size / 2}`} testID="ring-over-arc" />
          </>
        ) : null}
      </Svg>
      <View style={styles.center} pointerEvents="none">
        <Text
          variant="big"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[typeStyle('big', custom), { fontSize: plan.numberSize, lineHeight: plan.numberHeight }]}
          testID="ring-number"
        >
          {numberText}
        </Text>
        <View style={[styles.line, { height: plan.lineHeight, marginTop: HAIR }]} testID="ring-line">
          {plan.withIcon ? <Icon name="virsyta" size={plan.iconSize} color={t.color.over} /> : null}
          {plan.withIcon ? <View style={{ width: plan.iconGap }} /> : null}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            style={[typeStyle('smallStrong', custom), { fontSize: plan.lineSize, lineHeight: plan.lineHeight, color: lineColor }, custom ? { fontFamily: FONT.bodySemi } : null]}
            testID="ring-line-text"
          >
            {plan.lineText}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
