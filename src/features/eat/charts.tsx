import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { Text } from '@/components/text';
import { formatKg, formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

const H = 150;

type WeightProps = {
  weights: readonly (number | null)[];
  trend: readonly (number | null)[];
  summary: string;
};

/** Weight chart drawn with plain views: dots = weigh-ins, line = trend. */
export function WeightChart({ weights, trend, summary }: WeightProps) {
  const tok = useTokens();
  const [w, setW] = useState(0);
  const known = [...weights, ...trend].filter((v): v is number => v !== null);
  const lo = Math.floor(Math.min(...known) * 2) / 2;
  const hi = Math.ceil(Math.max(...known) * 2) / 2;
  const n = weights.length;
  const x = (i: number) => (n <= 1 ? w / 2 : (i / (n - 1)) * w);
  const y = (v: number) => H - ((v - lo) / (hi - lo || 1)) * H;

  const segments: { left: number; top: number; len: number; angle: number }[] = [];
  for (let i = 1; i < n; i++) {
    const a = trend[i - 1];
    const b = trend[i];
    if (a === null || b === null) continue;
    const dx = x(i) - x(i - 1);
    const dy = y(b) - y(a);
    segments.push({ left: x(i - 1), top: y(a), len: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) });
  }

  return (
    <View accessible accessibilityLabel={`${lt.trends.chartWeightAria}. ${summary}`} style={styles.chartRow}>
      <View style={styles.axis}>
        <Text variant="caption" tone="textMuted">{formatKg(hi)}</Text>
        <Text variant="caption" tone="textMuted">{formatKg(lo)}</Text>
      </View>
      <View
        style={[styles.plot, { height: H, borderColor: tok.color.line }]}
        onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      >
        {w > 0 &&
          weights.map((v, i) =>
            v === null ? null : (
              <View
                key={`d${i}`}
                style={[styles.dot, { left: x(i) - 2, top: y(v) - 2, backgroundColor: tok.color.textMuted }]}
              />
            ),
          )}
        {w > 0 &&
          segments.map((s, i) => (
            <View
              key={`s${i}`}
              style={[
                styles.segment,
                {
                  left: s.left,
                  top: s.top - 1,
                  width: s.len + 0.5,
                  backgroundColor: tok.color.primary,
                  transform: [{ rotate: `${s.angle}rad` }],
                },
              ]}
            />
          ))}
      </View>
    </View>
  );
}

type KcalProps = { days: readonly { kcal: number; full: boolean }[]; target: number; summary: string };

/** Daily kcal bars: filled = full day, hollow with outline = incomplete day. */
export function KcalChart({ days, target, summary }: KcalProps) {
  const tok = useTokens();
  const max = Math.max(target * 1.25, ...days.map((d) => d.kcal));
  const pct = (v: number) => `${(v / max) * 100}%` as `${number}%`;
  return (
    <View accessible accessibilityLabel={`${lt.trends.chartKcalAria}. ${summary}`} style={styles.chartRow}>
      <View style={styles.axis}>
        <Text variant="caption" tone="textMuted">{formatKcal(Math.round(max / 100) * 100)}</Text>
        <Text variant="caption" tone="textMuted">{formatKcal(0)}</Text>
      </View>
      <View style={[styles.plot, styles.bars, { height: H, borderColor: tok.color.line }]}>
        {days.map((d, i) => (
          <View key={i} style={styles.barSlot}>
            <View
              style={[
                styles.bar,
                { height: pct(d.kcal) },
                d.full
                  ? { backgroundColor: tok.color.primary }
                  : { borderColor: tok.color.primary, borderWidth: 1.5, backgroundColor: 'transparent' },
              ]}
            />
          </View>
        ))}
        <View style={[styles.targetLine, { bottom: pct(target), borderColor: tok.color.text }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chartRow: { flexDirection: 'row', gap: SPACING.sm },
  axis: { width: 72, height: H, justifyContent: 'space-between' },
  plot: { flex: 1, borderLeftWidth: 1, borderBottomWidth: 1, position: 'relative' },
  dot: { position: 'absolute', width: 4, height: 4, borderRadius: 2 },
  segment: { position: 'absolute', height: 2, transformOrigin: '0% 50%' },
  bars: { flexDirection: 'row', alignItems: 'flex-end' },
  barSlot: { flex: 1, height: '100%', justifyContent: 'flex-end', paddingHorizontal: 0.5 },
  bar: { width: '100%', minHeight: 1 },
  targetLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1.5, borderStyle: 'dashed' },
});
