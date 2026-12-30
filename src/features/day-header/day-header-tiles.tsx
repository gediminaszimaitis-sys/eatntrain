// Variant A of the compact Day header: one row of 4 small tiles (kcal, B, R, A). Each: the name and "/ target", the eaten number, a thin bar,
// and (over the goal) an icon + "+12 %". Pure presentation: numbers in, `onPressMetric` out.
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { METRIC_ORDER, metricView, type DayHeaderData, type MetricKey } from './day-header-math';
import { KnownLine, metricColors, metricLabel, metricMeta, OverLine, ThinBar, TilePress } from './day-header-parts';

type Props = { data: DayHeaderData; onPressMetric: (key: MetricKey) => void; testID?: string };

function Tile({ metric, data, onPress }: { metric: MetricKey; data: DayHeaderData; onPress: () => void }) {
  const t = useTokens();
  const input = data[metric];
  const view = metricView(input);
  const meta = metricMeta(metric);
  const c = metricColors(t, metric);
  const target = input.target === null ? null : `/ ${formatNumber(input.target)}`;
  return (
    <TilePress label={metricLabel(metric, input, view)} onPress={onPress} testID={`tile-${metric}`} style={{ flex: metric === 'kcal' ? 1.3 : 1, minWidth: 0 }}>
      <View style={styles.head}>
        <Text variant="tabStrong" numberOfLines={1} style={[styles.letter, { color: c.text }]}>{meta.short}</Text>
        {target ? <Text variant="micro" tone="textMuted" numberOfLines={1} style={styles.target}>{target}</Text> : null}
      </View>
      {view.state === 'unknown' ? (
        <Text variant="numberStrong" numberOfLines={1} style={styles.value} aria-label={lt.common.unknown}>{lt.dayHeader.unknownValue}</Text>
      ) : (
        <Text variant="numberStrong" numberOfLines={1} style={styles.value}>{formatNumber(input.eaten as number)}</Text>
      )}
      <ThinBar view={view} fill={c.fill} />
      {view.state === 'over' ? <OverLine view={view} testID={`over-${metric}`} /> : null}
    </TilePress>
  );
}

export function DayHeaderTiles({ data, onPressMetric, testID }: Props) {
  return (
    <View style={styles.wrap} testID={testID}>
      <View style={styles.row}>
        {METRIC_ORDER.map((m) => (
          <Tile key={m} metric={m} data={data} onPress={() => onPressMetric(m)} />
        ))}
      </View>
      <KnownLine percent={data.knownPercent} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACE.sm },
  row: { flexDirection: 'row', gap: SPACE.sm, alignItems: 'stretch' },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: SPACE.xs },
  letter: { flexShrink: 0 },
  target: { flexShrink: 1 },
  value: { fontSize: 16, lineHeight: 22 },
});
