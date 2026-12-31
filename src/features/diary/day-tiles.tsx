// Diena, under the meals: two tiles side by side. Vanduo (drunk / goal, a thin bar; a tap opens the detailed WaterCard in place) and
// Svoris (the latest weighing; a tap opens the weight form in a sheet). Both read through the measurements API (never a made-up 0).
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import type { MeasurementsApi } from '@/data/measurements';
import { addDays } from '@/domain/dates';
import { dayWeights, gramsToKg, waterTotal, WEIGHT_DAYS_BACK, type Measurement } from '@/domain/measurements';
import { formatKg, formatMl, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { metricView, type MetricView } from '@/features/day-header/day-header-math';
import { OverLine, ThinBar, TileBox, TilePress, overText } from '@/features/day-header/day-header-parts';
import { dateTiny } from '@/features/eat/day-label';
import { WeightForm } from '@/features/trends/weight-form';
import { SPACE } from '@/theme/shapes';
import { useTokens } from '@/theme/theme-override';
import { useLoad, useRefreshOnFocus, type Load } from './use-load';
import { WaterCard } from './water-card';

type Props = {
  measurements: MeasurementsApi;
  date: string;
  today: string;
  /** the day's water goal; null: none; undefined: still loading */
  targetMl: number | null | undefined;
  /** Which tiles this row shows, in this order ("Tvarkyti korteles" can hide or move either): both by default. */
  parts?: readonly ('water' | 'weight')[];
};

/** The tile's name line: icon + word (the word, not the colour, says what the tile is). */
function TileTitle({ icon, label }: { icon: 'vanduo' | 'svoris'; label: string }) {
  const t = useTokens();
  return (
    <View style={styles.titleRow}>
      <Icon name={icon} size={16} color={t.color.textMuted} />
      <Text variant="tabStrong" numberOfLines={1}>{label}</Text>
    </View>
  );
}

/** What a loading or failed tile shows instead of a number: "…" or a short message and a retry (the whole tile is not a button then). */
function TileState({ icon, label, state, reload, testID }: { icon: 'vanduo' | 'svoris'; label: string; state: Load<unknown>; reload: () => void; testID: string }) {
  return (
    <TileBox testID={testID} style={styles.tile}>
      <TileTitle icon={icon} label={label} />
      {state.kind === 'error' ? (
        <>
          <Text variant="small" tone="unclear" role="alert">{state.reason === 'offline' ? lt.dayTiles.offline : state.reason === 'auth' ? lt.dayTiles.auth : lt.dayTiles.failed}</Text>
          <Button label={lt.dayTiles.retry} variant="secondary" onPress={reload} />
        </>
      ) : (
        <Text variant="numberLarge" accessibilityLabel={lt.dayTiles.loadingAria}>{lt.dayTiles.loading}</Text>
      )}
    </TileBox>
  );
}

/** What a screen reader says for the water tile: the same wording as the header tiles ("Vanduo 750 iš 2 000 ml, 38 %", "…, viršyta +12 %"). */
function waterLabel(total: number | null, target: number | null, view: MetricView): string {
  const word = lt.water.title;
  if (total === null || view.state === 'unknown') return `${word}: ${lt.water.none}`;
  const eaten = formatNumber(total);
  if (target === null || view.state === 'noGoal') return lt.dayHeader.srNoGoal(word, eaten, lt.units.ml);
  const goal = formatNumber(target);
  return view.state === 'over' ? lt.dayHeader.srOver(word, eaten, goal, lt.units.ml, overText(view)) : lt.dayHeader.srOf(word, eaten, goal, lt.units.ml, view.percent ?? 0);
}

function WaterTile({ state, reload, targetMl, open, onToggle }: { state: Load<Measurement[]>; reload: () => void; targetMl: number | null | undefined; open: boolean; onToggle: () => void }) {
  const t = useTokens();
  if (state.kind !== 'ready') return <TileState icon="vanduo" label={lt.water.title} state={state} reload={reload} testID="tile-water" />;
  const total = waterTotal(state.data);
  const target = typeof targetMl === 'number' && targetMl > 0 ? targetMl : null;
  const view = metricView({ eaten: total, target });
  return (
    <TilePress label={waterLabel(total, target, view)} hint={lt.dayTiles.waterHint} expanded={open} onPress={onToggle} testID="tile-water" style={styles.tile}>
      <TileTitle icon="vanduo" label={lt.water.title} />
      {view.state === 'unknown' ? (
        <Text variant="numberLarge" numberOfLines={1} aria-label={lt.water.none}>{lt.dayHeader.unknownValue}</Text>
      ) : (
        <Text variant="numberLarge" numberOfLines={1}>{formatNumber(total as number)}</Text>
      )}
      <Text variant="micro" tone="textMuted" numberOfLines={1}>{target !== null ? `/ ${formatMl(target)}` : lt.units.ml}</Text>
      {target !== null ? <ThinBar view={view} fill={t.color.primary} /> : null}
      {view.state === 'over' ? <OverLine view={view} testID="over-water" /> : null}
    </TilePress>
  );
}

function WeightTile({ api, today }: { api: MeasurementsApi; today: string }) {
  const load = useCallback(() => api.list('weight', addDays(today, -WEIGHT_DAYS_BACK), today), [api, today]);
  const { state, reload } = useLoad(load, today, { keepOnReload: true });
  useRefreshOnFocus(reload);
  const [open, setOpen] = useState(false);
  if (state.kind !== 'ready') return <TileState icon="svoris" label={lt.dayTiles.weightTitle} state={state} reload={reload} testID="tile-weight" />;
  const latest = dayWeights(state.data).at(-1) ?? null;
  const kg = latest === null ? null : gramsToKg(latest.grams);
  return (
    <>
      <TilePress
        label={latest === null || kg === null ? lt.dayTiles.weightNoneAria : lt.dayTiles.weightAria(formatKg(kg), dateTiny(latest.date))}
        hint={lt.dayTiles.weightHint}
        onPress={() => setOpen(true)}
        testID="tile-weight"
        style={styles.tile}
      >
        <TileTitle icon="svoris" label={lt.dayTiles.weightTitle} />
        {latest === null || kg === null ? (
          <>
            <Text variant="bodyStrong">{lt.dayTiles.noWeight}</Text>
            <Text variant="smallStrong">{lt.trends.logWeight}</Text>
          </>
        ) : (
          <>
            <Text variant="numberLarge" numberOfLines={1}>{formatNumber(kg, 1)}</Text>
            <Text variant="micro" tone="textMuted" numberOfLines={1}>{lt.dayTiles.weightUnit(dateTiny(latest.date))}</Text>
          </>
        )}
      </TilePress>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={lt.dayTiles.weightTitle}>
        <WeightForm api={api} today={today} onSaved={() => { setOpen(false); reload(); }} />
      </BottomSheet>
    </>
  );
}

export function DayTiles({ measurements, date, today, targetMl, parts = ['water', 'weight'] }: Props) {
  const loadWater = useCallback(() => measurements.list('water', date, date), [measurements, date]);
  const { state: water, reload: reloadWater } = useLoad(loadWater, date, { keepOnReload: true });
  useRefreshOnFocus(reloadWater);
  // the day the detailed water view is open for: going to another day closes it
  const [openFor, setOpenFor] = useState<string | null>(null);
  const waterOpen = openFor === date;
  return (
    <>
      <View style={styles.row} testID="day-tiles">
        {parts.map((part) =>
          part === 'water' ? (
            <WaterTile key="water" state={water} reload={reloadWater} targetMl={targetMl} open={waterOpen} onToggle={() => setOpenFor(waterOpen ? null : date)} />
          ) : (
            <WeightTile key="weight" api={measurements} today={today} />
          ),
        )}
      </View>
      {parts.includes('water') && waterOpen && water.kind === 'ready' ? <WaterCard api={measurements} date={date} today={today} targetMl={targetMl} records={water.data} reload={reloadWater} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACE.sm, alignItems: 'stretch' },
  tile: { flex: 1, paddingHorizontal: SPACE.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs },
});
