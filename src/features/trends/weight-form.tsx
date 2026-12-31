import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { MeasurementsError, type MeasurementsApi } from '@/data/measurements';
import { addDays } from '@/domain/dates';
import { canLogWeightOn, gramsToKg, parseKg, WEIGHT_DAYS_BACK } from '@/domain/measurements';
import { formatKg } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { newId } from '@/features/diary/describe';
import { dateLabel, dateLabelShort, dateShort } from '@/features/eat/day-label';
import { store } from '@/mock/store';
import { SPACE } from '@/theme/shapes';

type Attempt = { clientId: string; grams: number; date: string };
type Failure = { attempt: Attempt; kind: 'offline' | 'auth' | 'failed'; reason: 'date_out_of_range' | 'amount_out_of_range' | null };

/** "Naujas svėrimas": kg, the day and "Įrašyti", with a retry that can never make two records. Used on Pokytis and on the Day's weight tile. */
export function WeightForm({ api, today, onSaved }: { api: MeasurementsApi; today: string; onSaved: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const send = async (attempt: Attempt) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const record = await api.log({ clientId: attempt.clientId, kind: 'weight', amount: attempt.grams, localDate: attempt.date });
      setFailure(null);
      onSaved();
      store.showNotice({
        text: lt.weight.saved(formatKg(gramsToKg(attempt.grams)), dateShort(attempt.date)),
        onUndo: () => {
          api.setDeleted(record.id, true).then(
            () => {
              onSaved();
              store.showNotice({ text: lt.weight.undone });
            },
            () => store.showNotice({ text: lt.weight.undoFailed, warning: true }),
          );
        },
      });
    } catch (e) {
      const err = e instanceof MeasurementsError ? e : new MeasurementsError('failed');
      setFailure({ attempt, kind: err.kind, reason: err.reason });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const save = () => {
    const kg = parseKg(text);
    if (!kg.ok) {
      setError(lt.trends.weightInvalid);
      return;
    }
    if (!canLogWeightOn(date, today)) {
      setError(lt.weight.errDate);
      return;
    }
    setError(undefined);
    void send({ clientId: newId(), grams: kg.grams, date });
  };

  const failureText = (f: Failure) =>
    f.reason === 'date_out_of_range' ? lt.weight.errDate : f.reason === 'amount_out_of_range' ? lt.weight.errAmount : f.kind === 'offline' ? lt.weight.errOffline : f.kind === 'auth' ? lt.weight.errAuth : lt.weight.errFailed;

  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.weight.logTitle}
      </Text>
      <TextField label={lt.trends.weightLabel} value={text} onChangeText={(v) => { setText(v); setError(undefined); }} placeholder={lt.trends.weightPlaceholder} inputMode="decimal" error={error} />
      <View accessibilityRole="toolbar" accessibilityLabel={lt.weight.dayLabel} style={styles.dayBar}>
        <IconButton icon="atgal" label={lt.weight.prevDay} disabled={date <= addDays(today, -WEIGHT_DAYS_BACK)} onPress={() => setDate(addDays(date, -1))} />
        {/* the short one-line form (as in the Day's header); the full date is the accessible name */}
        <Text variant="bodyStrong" numberOfLines={1} style={styles.dayText} accessibilityLiveRegion="polite" accessibilityLabel={dateLabel(date)}>
          {dateLabelShort(date)}
        </Text>
        <IconButton icon="pirmyn" label={lt.weight.nextDay} disabled={date >= today} onPress={() => setDate(addDays(date, 1))} />
      </View>
      <Text variant="small" tone="textMuted">
        {lt.weight.weightHint}
      </Text>
      <Button label={busy ? lt.weight.saving : lt.common.save} onPress={save} disabled={busy} />
      {failure ? (
        <View style={styles.failure} accessibilityLiveRegion="polite">
          <Text tone="unclear" variant="bodyStrong">
            {failureText(failure)}
          </Text>
          <View style={styles.row}>
            {failure.reason === null ? <Button label={lt.weight.retry} variant="secondary" onPress={() => void send(failure.attempt)} disabled={busy} /> : null}
            <Button label={lt.weight.dismiss} variant="secondary" onPress={() => setFailure(null)} />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, flexWrap: 'wrap' },
  dayBar: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  dayText: { flex: 1, textAlign: 'center' },
  failure: { gap: SPACE.sm },
});
