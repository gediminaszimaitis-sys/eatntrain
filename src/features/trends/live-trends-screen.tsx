import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { ChipRow } from '@/components/chip-row';
import { Collapsible } from '@/components/collapsible';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import type { MeasurementsApi } from '@/data/measurements';
import { addDays } from '@/domain/dates';
import { gramsToKg, TREND_WARMUP_DAYS, weightTrend, type Measurement } from '@/domain/measurements';
import { formatKg, formatNumber, formatSigned } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { useToday } from '@/features/diary/describe';
import { useLoad, useRefreshOnFocus } from '@/features/diary/use-load';
import { dateShort } from '@/features/eat/day-label';
import { WeightChart } from '@/features/eat/charts';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { useAccountApis } from '@/features/profile/account-context';
import { SourceTag } from '@/features/profile/source-tag';
import { store } from '@/mock/store';
import { AdvisorCard } from './advisor-card';
import { WeightForm } from './weight-form';
import { WeekReviewCard } from './week-review-card';
import { SPACE } from '@/theme/shapes';

type Range = '7' | '30' | '90';
const RANGES = [
  { value: '7', label: lt.trends.range7 },
  { value: '30', label: lt.trends.range30 },
  { value: '90', label: lt.trends.range90 },
] as const;

/** Pokytis with the person's own weighings: a form, the trend of the last 7 / 30 / 90 days, the records. No fictional numbers. */
export function LiveTrendsScreen({ api }: { api: MeasurementsApi }) {
  const today = useToday();
  const account = useAccountApis();
  const [range, setRange] = useState<Range>('30');
  const days = Number(range);

  // the shown days plus the days before them that only warm up the smoothing
  const from = addDays(today, -(days + TREND_WARMUP_DAYS - 1));
  const load = useCallback(() => api.list('weight', from, today), [api, from, today]);
  const { state, reload } = useLoad(load, `${from}:${today}`, { keepOnReload: true });
  useRefreshOnFocus(reload);

  const [open, setOpen] = useState(false);

  return (
    <Screen title={lt.trends.title}>
      {account?.weekReview ? <WeekReviewCard api={account.weekReview} /> : null}
      {account?.advisor ? <AdvisorCard advisor={account.advisor} targets={account.targets} /> : null}
      <ChipRow options={RANGES} value={range} onChange={setRange} label={lt.trends.title} />
      <Button label={lt.trends.logWeight} icon="svoris" variant={open ? 'secondary' : 'primary'} onPress={() => setOpen((o) => !o)} fullWidth />
      {open ? <WeightForm api={api} today={today} onSaved={() => { setOpen(false); reload(); }} /> : null}

      {state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
      {state.kind === 'error' ? (
        <FoodsFailure
          reason={state.reason === 'conflict' ? 'failed' : state.reason}
          onRetry={reload}
          titles={{ offline: lt.weight.loadOffline, auth: lt.weight.loadAuth, failed: lt.weight.loadFailed }}
          retryLabel={lt.weight.loadRetry}
        />
      ) : null}
      {state.kind === 'ready' ? <WeightSection api={api} records={state.data} today={today} days={days} onChanged={reload} /> : null}

      <Card>
        <Text variant="h2" role="heading" aria-level={2}>
          {lt.weight.kcalNotReadyTitle}
        </Text>
        <Text tone="textMuted">{lt.weight.kcalNotReady}</Text>
      </Card>
    </Screen>
  );
}

function WeightSection({ api, records, today, days, onChanged }: { api: MeasurementsApi; records: Measurement[]; today: string; days: number; onChanged: () => void }) {
  const trend = useMemo(() => weightTrend(records, today, days), [records, today, days]);
  const shownFrom = addDays(today, -(days - 1));
  const shownRecords = records.filter((r) => r.localDate >= shownFrom).sort((a, b) => (a.localDate === b.localDate ? (a.measuredAt < b.measuredAt ? 1 : -1) : a.localDate < b.localDate ? 1 : -1));

  if (records.length === 0) {
    return (
      <Card>
        <ScreenState kind="empty" title={lt.weight.noWeightsTitle} hint={lt.weight.noWeightsHint} />
      </Card>
    );
  }

  const remove = (r: Measurement) => {
    api.setDeleted(r.id, true).then(
      () => {
        onChanged();
        store.showNotice({
          text: lt.weight.removed(formatKg(gramsToKg(r.amount))),
          onUndo: () => {
            api.setDeleted(r.id, false).then(
              () => {
                onChanged();
                store.showNotice({ text: lt.weight.restored });
              },
              () => store.showNotice({ text: lt.weight.undoFailed, warning: true }),
            );
          },
        });
      },
      () => store.showNotice({ text: lt.weight.errFailed, warning: true }),
    );
  };

  const summary = trend.enough && trend.currentKg !== null ? `${lt.weight.current}: ${formatKg(trend.currentKg)}.${trend.changeKg !== null ? ` ${lt.weight.changeOver(days)}: ${formatSigned(trend.changeKg, 1)} kg.` : ''}` : lt.weight.notEnough;

  return (
    <>
      <Card>
        <Text variant="h2" role="heading" aria-level={2}>
          {lt.weight.trendTitle}
        </Text>
        {trend.enough ? (
          <>
            <WeightChart weights={trend.points.map((p) => p.kg)} trend={trend.points.map((p) => p.trendKg)} summary={summary} />
            <Text variant="small" tone="textMuted">
              {lt.trends.legendRaw}
            </Text>
            <Text variant="smallStrong" tone="textMuted">
              {lt.trends.summary}
            </Text>
            <Row label={lt.weight.current} value={trend.currentKg === null ? lt.common.unknown : formatKg(trend.currentKg)} />
            <Row label={lt.weight.changeOver(days)} value={trend.changeKg === null ? lt.common.unknown : `${formatSigned(trend.changeKg, 1)} kg`} />
            <Row label={lt.weight.weighIns} value={formatNumber(trend.weighIns)} />
            <Text variant="small" tone="textMuted">
              {lt.weight.smoothed}
            </Text>
          </>
        ) : (
          <>
            <Text variant="bodyStrong">{lt.weight.notEnough}</Text>
            <Text variant="small" tone="textMuted">
              {lt.weight.notEnoughCount(trend.weighIns, days)}
            </Text>
          </>
        )}
      </Card>

      <Collapsible title={lt.weight.recordsTitle(shownRecords.length)}>
        {shownRecords.length === 0 ? <Text tone="textMuted">{lt.weight.recordsEmpty}</Text> : null}
        {shownRecords.map((r) => (
          <View key={r.id} style={styles.record}>
            <Text style={styles.flex}>{lt.weight.recordLine(dateShort(r.localDate), formatKg(gramsToKg(r.amount)))}</Text>
            <SourceTag source={r.source} />
            <IconButton icon="istrinti" label={lt.weight.removeAria(dateShort(r.localDate), formatKg(gramsToKg(r.amount)))} onPress={() => remove(r)} />
          </View>
        ))}
      </Collapsible>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.flex}>{label}</Text>
      <Text variant="bodyStrong">{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, flexWrap: 'wrap' },
  flex: { flex: 1 },
  record: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
});
