// The compact Day header (UI.2, the owner's choice B): one wider kcal tile (number, "/ target", thin bar) and three small rings for B, R, A.
// Pure presentation: numbers in, `onPressMetric` out. The small ring is its own tiny drawing (the big ProgressRing has a 12 px line and
// text rules made for 140-176 px); the over-goal rules (full ring, "over" colour, icon + "+12 %") are the same as the big ring's.
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { Text } from '@/components/text';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { metricView, type DayHeaderData, type MetricKey } from './day-header-math';
import { KnownLine, metricColors, metricLabel, metricMeta, OverLine, ThinBar, TilePress } from './day-header-parts';

type Props = { data: DayHeaderData; onPressMetric: (key: MetricKey) => void; testID?: string };

const RING = 52;
const LINE = 5;
const MACROS = ['protein', 'fat', 'carbs'] as const;

function KcalTile({ data, onPress }: { data: DayHeaderData; onPress: () => void }) {
  const t = useTokens();
  const input = data.kcal;
  const view = metricView(input);
  const c = metricColors(t, 'kcal');
  return (
    <TilePress label={metricLabel('kcal', input, view)} onPress={onPress} testID="tile-kcal" style={styles.kcal}>
      <Text variant="tabStrong" numberOfLines={1} style={{ color: c.text }}>{metricMeta('kcal').short}</Text>
      {view.state === 'unknown' ? (
        <Text variant="numberLarge" numberOfLines={1} aria-label={lt.common.unknown}>{lt.dayHeader.unknownValue}</Text>
      ) : (
        <Text variant="numberLarge" numberOfLines={1}>{formatNumber(input.eaten as number)}</Text>
      )}
      {input.target !== null ? <Text variant="micro" tone="textMuted" numberOfLines={1}>{`/ ${formatNumber(input.target)} ${lt.units.kcal}`}</Text> : null}
      <ThinBar view={view} fill={c.fill} />
      {view.state === 'over' ? <OverLine view={view} testID="over-kcal" /> : null}
    </TilePress>
  );
}

function MacroRing({ metric, data, onPress }: { metric: (typeof MACROS)[number]; data: DayHeaderData; onPress: () => void }) {
  const t = useTokens();
  const input = data[metric];
  const view = metricView(input);
  const c = metricColors(t, metric);
  const r = (RING - LINE) / 2;
  const len = 2 * Math.PI * r;
  const arc = view.fraction > 0 ? (
    <Circle cx={RING / 2} cy={RING / 2} r={r} stroke={view.state === 'over' ? t.color.over : c.fill} strokeWidth={LINE} fill="none" strokeDasharray={`${len * view.fraction} ${len}`} rotation={-90} origin={`${RING / 2}, ${RING / 2}`} />
  ) : null;
  return (
    <TilePress label={metricLabel(metric, input, view)} onPress={onPress} testID={`tile-${metric}`} style={styles.ringCell}>
      <View style={styles.ringBox}>
        <Svg width={RING} height={RING} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
          <Circle cx={RING / 2} cy={RING / 2} r={r} stroke={t.color.line} strokeWidth={LINE} fill="none" />
          {arc}
        </Svg>
        <View style={styles.ringCenter} pointerEvents="none">
          <Text variant="numberStrong" numberOfLines={1} style={styles.ringValue} {...(view.state === 'unknown' ? { 'aria-label': lt.common.unknown } : null)}>
            {view.state === 'unknown' ? lt.dayHeader.unknownValue : formatNumber(input.eaten as number)}
          </Text>
        </View>
      </View>
      <Text variant="micro" numberOfLines={1} style={styles.ringName}>
        <Text variant="tabStrong" style={{ color: c.text }}>{metricMeta(metric).short}</Text>
        {input.target !== null ? <Text variant="micro" tone="textMuted">{` / ${formatNumber(input.target)}`}</Text> : null}
      </Text>
      {view.state === 'over' ? <OverLine view={view} testID={`over-${metric}`} /> : null}
    </TilePress>
  );
}

export function DayHeaderRings({ data, onPressMetric, testID }: Props) {
  return (
    <View style={styles.wrap} testID={testID}>
      <View style={styles.row}>
        <KcalTile data={data} onPress={() => onPressMetric('kcal')} />
        <View style={styles.rings}>
          {MACROS.map((m) => (
            <MacroRing key={m} metric={m} data={data} onPress={() => onPressMetric(m)} />
          ))}
        </View>
      </View>
      <KnownLine percent={data.knownPercent} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACE.sm },
  row: { flexDirection: 'row', gap: SPACE.sm, alignItems: 'stretch' },
  kcal: { flex: 1, minWidth: 0 },
  rings: { flexDirection: 'row', gap: SPACE.xs, alignItems: 'stretch' },
  ringCell: { width: 66, alignItems: 'center' },
  ringBox: { width: RING, height: RING },
  ringCenter: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  ringValue: { fontSize: 14, lineHeight: 18 },
  ringName: { textAlign: 'center' },
});
