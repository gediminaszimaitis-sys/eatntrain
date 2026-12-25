import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ChipRow } from '@/components/chip-row';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Snackbar, type SnackbarMessage } from '@/components/snackbar';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { smoothTrend, trendChange, trendSeries } from '@/domain/trend';
import { formatKcal, formatNumber, formatSigned, parseDecimal, withUnit } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { KcalChart, WeightChart } from '@/features/eat/charts';
import { useAccountApis } from '@/features/profile/account-context';
import { LiveTrendsScreen } from '@/features/trends/live-trends-screen';
import { KCAL_TARGET, kcalDays, weights } from '@/mock/series';
import { SketchGate } from '@/sketch/sketch-gate';
import { useSketch } from '@/sketch/use-sketch';
import { SPACING } from '@/theme/layout';

type Range = '7' | '30' | '90';
const RANGES = [
  { value: '7', label: lt.trends.range7 },
  { value: '30', label: lt.trends.range30 },
  { value: '90', label: lt.trends.range90 },
] as const;

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.flex}>{label}</Text>
      <Text variant="strong">{value}</Text>
    </View>
  );
}

/** The person's own weighings when signed in to the live app; the fictional sketch in the sketch build. */
export default function TrendsScreen() {
  const account = useAccountApis();
  return account ? <LiveTrendsScreen api={account.measurements} /> : <SketchTrendsScreen />;
}

function SketchTrendsScreen() {
  const sketch = useSketch();
  const [range, setRange] = useState<Range>('30');
  const [open, setOpen] = useState(false);
  const [weightText, setWeightText] = useState('');
  const [weightError, setWeightError] = useState<string | undefined>();
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);
  const dismiss = useCallback(() => setSnack(null), []);

  const n = Number(range);
  const full = useMemo(() => trendSeries(weights), []);
  const empty = sketch.state === 'empty';

  const w = weights.slice(-n);
  const t = full.slice(-n);
  const knownW = w.filter((v): v is number => v !== null);
  const start = knownW[0];
  const now = knownW[knownW.length - 1];
  const weekly = trendChange(smoothTrend(weights.filter((v): v is number => v !== null)), 7);
  const weeklyPct = (Math.abs(weekly) / now) * 100;

  const days = kcalDays.slice(-n);
  const fullDays = days.filter((d) => d.full);
  const avg = fullDays.reduce((a, d) => a + d.kcal, 0) / (fullDays.length || 1);

  const weightSummary = `${lt.trends.start} ${withUnit(start, 'kg', 1)}, ${lt.trends.now.toLowerCase()} ${withUnit(now, 'kg', 1)}, ${lt.trends.change.toLowerCase()} ${formatSigned(now - start, 1)} kg.`;
  const kcalSummary = `${lt.trends.average} ${formatKcal(Math.round(avg))}, ${lt.trends.target} ${formatKcal(KCAL_TARGET)}. ${lt.trends.fullDays}: ${fullDays.length} ${lt.day.of} ${days.length}.`;

  const saveWeight = () => {
    const v = parseDecimal(weightText);
    if (v === null || v < 20 || v > 400) {
      setWeightError(lt.trends.weightInvalid);
      return;
    }
    setWeightError(undefined);
    setOpen(false);
    setWeightText('');
    setSnack({ text: `${lt.trends.weightSaved}: ${withUnit(v, 'kg', 1)}`, onUndo: () => undefined });
  };

  return (
    <SketchGate title={lt.trends.title} state={sketch.state} onRetry={sketch.clear}>
      <Screen title={lt.trends.title} sampleData overlay={<Snackbar message={snack} onDismiss={dismiss} />}>
        <ChipRow options={RANGES} value={range} onChange={setRange} label={lt.trends.title} />

        <Button
          label={lt.trends.logWeight}
          icon="scale-outline"
          variant={open ? 'secondary' : 'primary'}
          onPress={() => setOpen((o) => !o)}
          fullWidth
        />
        {open ? (
          <Card>
            <TextField
              label={lt.trends.weightLabel}
              value={weightText}
              onChangeText={setWeightText}
              placeholder={lt.trends.weightPlaceholder}
              inputMode="decimal"
              error={weightError}
            />
            <Button label={lt.common.save} onPress={saveWeight} />
          </Card>
        ) : null}

        {empty ? (
          <Card>
            <ScreenState kind="empty" title={lt.trends.emptyTitle} hint={lt.trends.emptyHint} />
          </Card>
        ) : (
          <>
            <Card>
              <Text variant="h2" role="heading" aria-level={2}>
                {lt.trends.weight}
              </Text>
              <WeightChart weights={w} trend={t} summary={weightSummary} />
              <Text variant="caption" tone="textMuted">
                {lt.trends.legendRaw}
              </Text>
              <Text variant="captionStrong" tone="textMuted">
                {lt.trends.summary}
              </Text>
              <Row label={lt.trends.start} value={withUnit(start, 'kg', 1)} />
              <Row label={lt.trends.now} value={withUnit(now, 'kg', 1)} />
              <Row label={lt.trends.change} value={`${formatSigned(now - start, 1)} kg`} />
              <Row
                label={lt.trends.weeklyTrend}
                value={`${formatSigned(weekly, 1)} kg (${formatNumber(weeklyPct, 1)} %)`}
              />
            </Card>

            <Card>
              <Text variant="h2" role="heading" aria-level={2}>
                {lt.trends.calories}
              </Text>
              <KcalChart days={days} target={KCAL_TARGET} summary={kcalSummary} />
              <Text variant="caption" tone="textMuted">{lt.trends.legendFull}</Text>
              <Text variant="caption" tone="textMuted">{lt.trends.legendPartial}</Text>
              <Text variant="captionStrong" tone="textMuted">
                {lt.trends.summary}
              </Text>
              <Row label={lt.trends.average} value={formatKcal(Math.round(avg))} />
              <Row label={lt.trends.target[0].toUpperCase() + lt.trends.target.slice(1)} value={formatKcal(KCAL_TARGET)} />
              <Row label={lt.trends.fullDays} value={`${fullDays.length} ${lt.day.of} ${days.length}`} />
            </Card>
          </>
        )}
      </Screen>
    </SketchGate>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 28 },
  flex: { flex: 1 },
});
