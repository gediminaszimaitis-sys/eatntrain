import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import { DiaryError, type DiaryApi } from '@/data/diary';
import { GRAMS_MAX, ML_MAX, parseAmountInput, type DiaryEntry } from '@/domain/diary';
import type { MealId } from '@/domain/meals';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { MealPicker } from '@/features/eat/meal-picker';
import { SPACE } from '@/theme/shapes';

type Props = {
  api: DiaryApi;
  entry: DiaryEntry;
  onClose: () => void;
  onChanged: (entry: DiaryEntry) => void;
  onDeleted: (entry: DiaryEntry) => void;
};

/** The text for a failed save: offline, a refused unit (own words), or the general one. */
export function failText(e: unknown): string {
  if (e instanceof DiaryError) {
    if (e.kind === 'offline') return lt.foods.search.offlineTitle;
    if (e.reason === 'unit_mismatch') return lt.live.unitMismatch;
    if (e.reason === 'unit_cannot_change') return lt.live.unitCannotChange;
  }
  return lt.live.savingFailed;
}

/**
 * Corrects one entry: grams by hand (then the portion is not used any more) and/or the meal, or deletes it.
 * While a request is on its way the buttons are locked, so a double tap sends nothing twice.
 */
export function EntryEditor({ api, entry, onClose, onChanged, onDeleted }: Props) {
  const router = useRouter();
  const isMl = entry.basis === 'ml'; // the unit of an entry never changes: a drink is corrected in ml, food in grams
  const startValue = isMl ? entry.ml : entry.grams;
  const startText = startValue === null ? '' : formatNumber(startValue, 1);
  const [gramsText, setGramsText] = useState(startText);
  const [meal, setMeal] = useState<MealId>(entry.meal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [gramsError, setGramsError] = useState<string | undefined>();

  const save = async () => {
    if (busy) return;
    const gramsChanged = gramsText.trim() !== startText;
    const grams = gramsChanged ? parseAmountInput(gramsText, isMl ? ML_MAX : GRAMS_MAX, 1) : null;
    if (gramsChanged && grams === null) {
      setGramsError(isMl ? lt.live.mlInvalid : lt.live.gramsInvalid);
      return;
    }
    setGramsError(undefined);
    if (!gramsChanged && meal === entry.meal) {
      onClose();
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const next = await api.updateEntry(entry.id, {
        ...(grams === null ? {} : { amount: isMl ? { kind: 'ml' as const, ml: grams } : { kind: 'grams' as const, grams } }),
        ...(meal === entry.meal ? {} : { meal }),
      });
      onChanged(next);
    } catch (e) {
      setError(failText(e));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      onDeleted(await api.setDeleted(entry.id, true));
    } catch (e) {
      setError(failText(e));
      setBusy(false);
    }
  };

  return (
    <View style={styles.box} testID="entry-editor">
      <Text variant="smallStrong" tone="textMuted">
        {`${lt.live.editEntry}: ${entry.name}`}
      </Text>
      <TextField
        label={isMl ? lt.live.mlLabel : lt.live.gramsLabel}
        value={gramsText}
        onChangeText={(t) => {
          setGramsText(t);
          setGramsError(undefined);
        }}
        inputMode="decimal"
        error={gramsError}
      />
      {entry.portionLabel ? (
        <Text variant="small" tone="textMuted">
          {lt.live.gramsHint}
        </Text>
      ) : null}
      <MealPicker value={meal} onChange={setMeal} />
      {error ? (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      ) : null}
      <View style={styles.actions}>
        <View style={styles.pair}>
          <View style={styles.half}>
            <Button label={busy ? lt.live.saving : lt.live.save} onPress={() => void save()} disabled={busy} fullWidth />
          </View>
          <View style={styles.half}>
            <Button label={lt.live.remove} variant="secondary" icon="istrinti" onPress={() => void remove()} disabled={busy} fullWidth />
          </View>
        </View>
        {entry.foodId === null && entry.referenceFoodId === null ? (
          <Button label={lt.own.entryFromGuess} variant="secondary" icon="naujasZmogus" onPress={() => router.push({ pathname: '/mano-produktas', params: { irasas: entry.id } })} disabled={busy} fullWidth />
        ) : null}
        <Button label={lt.live.closeEditor} variant="secondary" onPress={onClose} disabled={busy} fullWidth />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: SPACE.sm, paddingVertical: SPACE.sm },
  actions: { gap: SPACE.sm },
  pair: { flexDirection: 'row', gap: SPACE.sm },
  half: { flex: 1, minWidth: 0 },
});
