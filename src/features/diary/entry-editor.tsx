import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { DiaryError, type DiaryApi } from '@/data/diary';
import { GRAMS_MAX, parseAmountInput, type DiaryEntry } from '@/domain/diary';
import type { MealId } from '@/domain/meals';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { MealPicker } from '@/features/eat/meal-picker';
import { SPACING } from '@/theme/layout';

type Props = {
  api: DiaryApi;
  entry: DiaryEntry;
  onClose: () => void;
  onChanged: (entry: DiaryEntry) => void;
  onDeleted: (entry: DiaryEntry) => void;
};

/**
 * Corrects one entry: grams by hand (then the portion is not used any more) and/or the meal, or deletes it.
 * While a request is on its way the buttons are locked, so a double tap sends nothing twice.
 */
export function EntryEditor({ api, entry, onClose, onChanged, onDeleted }: Props) {
  const router = useRouter();
  const startText = entry.grams === null ? '' : formatNumber(entry.grams, 1);
  const [gramsText, setGramsText] = useState(startText);
  const [meal, setMeal] = useState<MealId>(entry.meal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [gramsError, setGramsError] = useState<string | undefined>();

  const save = async () => {
    if (busy) return;
    const gramsChanged = gramsText.trim() !== startText;
    const grams = gramsChanged ? parseAmountInput(gramsText, GRAMS_MAX, 1) : null;
    if (gramsChanged && grams === null) {
      setGramsError(lt.live.gramsInvalid);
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
        ...(grams === null ? {} : { amount: { kind: 'grams' as const, grams } }),
        ...(meal === entry.meal ? {} : { meal }),
      });
      onChanged(next);
    } catch (e) {
      setError(e instanceof DiaryError && e.kind === 'offline' ? lt.foods.search.offlineTitle : lt.live.savingFailed);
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
      setError(e instanceof DiaryError && e.kind === 'offline' ? lt.foods.search.offlineTitle : lt.live.savingFailed);
      setBusy(false);
    }
  };

  return (
    <View style={styles.box} testID="entry-editor">
      <Text variant="captionStrong" tone="textMuted">
        {`${lt.live.editEntry}: ${entry.name}`}
      </Text>
      <TextField
        label={lt.live.gramsLabel}
        value={gramsText}
        onChangeText={(t) => {
          setGramsText(t);
          setGramsError(undefined);
        }}
        inputMode="decimal"
        error={gramsError}
      />
      {entry.portionLabel ? (
        <Text variant="caption" tone="textMuted">
          {lt.live.gramsHint}
        </Text>
      ) : null}
      <MealPicker value={meal} onChange={setMeal} />
      {error ? (
        <Text tone="danger" role="alert">
          {'⚠ ' + error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button label={busy ? lt.live.saving : lt.live.save} onPress={() => void save()} disabled={busy} />
        <Button label={lt.live.remove} variant="secondary" icon="trash-outline" onPress={() => void remove()} disabled={busy} />
        {entry.foodId === null && entry.referenceFoodId === null ? (
          <Button label={lt.own.entryFromGuess} variant="secondary" icon="person-add-outline" onPress={() => router.push({ pathname: '/mano-produktas', params: { irasas: entry.id } })} disabled={busy} />
        ) : null}
        <Button label={lt.live.closeEditor} variant="secondary" onPress={onClose} disabled={busy} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: SPACING.sm, paddingVertical: SPACING.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
