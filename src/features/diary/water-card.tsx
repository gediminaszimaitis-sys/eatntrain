import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { Collapsible } from '@/components/collapsible';
import { ProgressBar } from '@/components/progress-bar';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { MeasurementsError, type MeasurementsApi } from '@/data/measurements';
import { canLogWater, newestFirst, timeOfDay, waterTotal, WATER_PORTIONS } from '@/domain/measurements';
import { formatMl } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { useAccountApis } from '@/features/profile/account-context';
import { SourceTag } from '@/features/profile/source-tag';
import { store } from '@/mock/store';
import { SPACING } from '@/theme/layout';
import { newId } from './describe';
import { useLoad, useRefreshOnFocus } from './use-load';
import { getWaterPortion, setWaterPortion } from './water-portion';

/** One tap = one record. A failed tap keeps its client id, so "Bandyti dar kartą" can never make two records. */
type Attempt = { clientId: string; ml: number; date: string };
type Failure = { attempt: Attempt; kind: 'offline' | 'auth' | 'failed'; reason: 'date_out_of_range' | 'amount_out_of_range' | null };

/** Diena: the day's water. Nothing in the sketch build (it has its own sketch water row). */
export function WaterCard({ date, today, targetMl }: { date: string; today: string; /** the day's goal; null: none; undefined: still loading */ targetMl: number | null | undefined }) {
  const apis = useAccountApis();
  if (!apis) return null;
  return <WaterCardLive api={apis.measurements} date={date} today={today} targetMl={targetMl} />;
}

function WaterCardLive({ api, date, today, targetMl }: { api: MeasurementsApi; date: string; today: string; targetMl: number | null | undefined }) {
  const [portion, setPortionState] = useState(getWaterPortion);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const load = useCallback(() => api.list('water', date, date), [api, date]);
  const { state, reload } = useLoad(load, date, { keepOnReload: true });
  useRefreshOnFocus(reload);

  const canLog = canLogWater(date, today);

  const choose = (ml: number) => {
    setPortionState(ml);
    setWaterPortion(ml);
  };

  const undoAdd = (id: string) => {
    api.setDeleted(id, true).then(
      () => {
        reload();
        store.showNotice({ text: lt.water.undone });
      },
      () => store.showNotice({ text: lt.water.undoFailed, warning: true }),
    );
  };

  /** Sends one tap. The same attempt (same client id) again gives the same record, never a second one. */
  const send = async (attempt: Attempt) => {
    if (inFlight.current) return; // a tap is still on its way: this one is the same press, not a new glass
    inFlight.current = true;
    setBusy(true);
    try {
      const record = await api.log({ clientId: attempt.clientId, kind: 'water', amount: attempt.ml, localDate: attempt.date });
      setFailure(null);
      reload();
      store.showNotice({ text: lt.water.added(attempt.ml), onUndo: () => undoAdd(record.id) });
    } catch (e) {
      const err = e instanceof MeasurementsError ? e : new MeasurementsError('failed');
      setFailure({ attempt, kind: err.kind, reason: err.reason });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const tap = () => {
    if (!canLog || inFlight.current) return;
    void send({ clientId: newId(), ml: portion, date });
  };

  const removeRecord = (id: string, ml: number) => {
    api.setDeleted(id, true).then(
      () => {
        reload();
        store.showNotice({
          text: lt.water.removed(ml),
          onUndo: () => {
            api.setDeleted(id, false).then(
              () => {
                reload();
                store.showNotice({ text: lt.water.restored });
              },
              () => store.showNotice({ text: lt.water.undoFailed, warning: true }),
            );
          },
        });
      },
      () => store.showNotice({ text: lt.water.errFailed, warning: true }),
    );
  };

  const failureText = (f: Failure) =>
    f.reason === 'date_out_of_range' ? lt.water.errDate : f.reason === 'amount_out_of_range' ? lt.water.errAmount : f.kind === 'offline' ? lt.water.errOffline : f.kind === 'auth' ? lt.water.errAuth : lt.water.errFailed;

  return (
    <>
      <Card>
        <Text variant="h2" role="heading" aria-level={2}>
          {lt.water.title}
        </Text>
        {state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
        {state.kind === 'error' ? (
          <FoodsFailure
            reason={state.reason === 'conflict' ? 'failed' : state.reason}
            onRetry={reload}
            titles={{ offline: lt.water.loadOffline, auth: lt.water.loadAuth, failed: lt.water.loadFailed }}
            retryLabel={lt.water.loadRetry}
          />
        ) : null}
        {state.kind === 'ready' ? <WaterTotal total={waterTotal(state.data)} targetMl={targetMl} /> : null}

        {canLog ? (
          <>
            <View accessibilityRole="radiogroup" accessibilityLabel={lt.water.portionLabel} style={styles.chips}>
              {WATER_PORTIONS.map((ml) => (
                <Chip key={ml} label={lt.water.portion(ml)} selected={ml === portion} onPress={() => choose(ml)} />
              ))}
            </View>
            <Button label={busy ? lt.water.adding : lt.water.add(portion)} accessibilityLabel={lt.water.addAria(portion)} icon="water-outline" onPress={tap} disabled={busy} fullWidth />
          </>
        ) : (
          <Text variant="caption" tone="textMuted">
            {date > today ? lt.water.futureDay : lt.water.tooOld}
          </Text>
        )}

        {failure ? (
          <View style={styles.failure} accessibilityLiveRegion="polite">
            <Text tone="warning" variant="strong">
              {failureText(failure)}
            </Text>
            <View style={styles.failureButtons}>
              {failure.reason === null ? <Button label={lt.water.retry} variant="secondary" onPress={() => void send(failure.attempt)} disabled={busy} /> : null}
              <Button label={lt.water.dismiss} variant="secondary" onPress={() => setFailure(null)} />
            </View>
          </View>
        ) : null}
      </Card>

      {state.kind === 'ready' && state.data.length > 0 ? (
        <Collapsible title={lt.water.records(state.data.length)}>
          {newestFirst(state.data).map((r) => {
            const time = timeOfDay(r.measuredAt);
            return (
              <View key={r.id} style={styles.record}>
                <Text style={styles.flex}>{lt.water.recordLine(time, formatMl(r.amount))}</Text>
                <SourceTag source={r.source} />
                <IconButton icon="trash-outline" label={lt.water.removeAria(time, formatMl(r.amount))} onPress={() => removeRecord(r.id, r.amount)} />
              </View>
            );
          })}
        </Collapsible>
      ) : null}
    </>
  );
}

/** The day's total in words and a bar (the bar only with a known goal). No record: "Vandens dar neįrašyta", never a measured 0. */
function WaterTotal({ total, targetMl }: { total: number | null; targetMl: number | null | undefined }) {
  if (total === null) {
    return (
      <>
        <Text variant="strong">{lt.water.none}</Text>
        {typeof targetMl === 'number' && targetMl > 0 ? <Text variant="caption" tone="textMuted">{lt.water.targetLine(formatMl(targetMl))}</Text> : null}
      </>
    );
  }
  if (typeof targetMl === 'number' && targetMl > 0) {
    const text = lt.water.targetOf(formatMl(total), formatMl(targetMl));
    return (
      <>
        <Text variant="strong">{text}</Text>
        <ProgressBar value={total} max={targetMl} label={lt.water.title} text={text} />
      </>
    );
  }
  return (
    <>
      <Text variant="strong">{lt.water.totalOnly(formatMl(total))}</Text>
      {targetMl === null ? <Text variant="caption" tone="textMuted">{lt.water.noTarget}</Text> : null}
    </>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  failure: { gap: SPACING.sm },
  failureButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  record: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex: { flex: 1 },
});
