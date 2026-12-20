import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Card } from '@/components/card';
import { Chip } from '@/components/chip';
import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { DiaryError, type DiaryApi, type DiaryErrorKind } from '@/data/diary';
import { localDate, localHour } from '@/domain/dates';
import {
  amountGrams,
  COUNT_MAX,
  defaultPortion,
  GRAMS_MAX,
  parseAmountInput,
  type Amount,
  type DiaryEntry,
  type Portion,
} from '@/domain/diary';
import { defaultMealForHour, isMealId, type MealId } from '@/domain/meals';
import { trustCap } from '@/domain/own-food';
import type { ReferenceFood } from '@/domain/reference-food';
import { formatGrams, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { DayBanner } from '@/features/eat/day-banner';
import { MealPicker } from '@/features/eat/meal-picker';
import { StatusTag } from '@/features/eat/status-tag';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { store } from '@/mock/store';
import { SPACING } from '@/theme/layout';
import { ConflictCard } from './conflict-card';
import { amountText, dayWord, newId, useOpenDay, useToday } from './describe';
import { useLoad } from './use-load';

type Choice = { kind: 'grams'; text: string } | { kind: 'portion'; portionId: string; countText: string };

/**
 * "Įrašyti į dienoraštį" for one product: grams or a portion and count, a meal and a day.
 * One submit id (client_id) is made when the form opens and kept until the entry is saved, so pressing the button
 * again after a bad connection can never make a second entry; the button is locked while a request is on its way.
 * What the summary line says is exactly what is sent.
 */
export function LogForm({ api, food }: { api: DiaryApi; food: ReferenceFood }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ valgis?: string; diena?: string; budas?: string }>();
  // the product was found by scanning its code (Skenuoti): the entry is marked method = 'barcode'
  const method = params.budas === 'kodas' ? 'barcode' : 'manual';
  const { day, setDay } = useOpenDay(params.diena);
  const today = useToday();
  const [meal, setMeal] = useState<MealId>(() => (isMealId(params.valgis) ? params.valgis : defaultMealForHour(localHour(new Date()))));
  const submit = useRef({ clientId: newId(), batchId: newId() });

  const isOwn = food.source === 'own';
  const isOff = food.source === 'off';
  // an own product and an Open Food Facts product have no shared portions: grams only
  const loadPortions = useCallback(() => (isOwn || isOff ? Promise.resolve([] as Portion[]) : api.portions(food.id)), [api, food.id, isOwn, isOff]);
  const portionsLoad = useLoad(loadPortions, food.id);
  const portions: Portion[] = portionsLoad.state.kind === 'ready' ? portionsLoad.state.data : [];

  // The person's own choice; until there is one, the first portion (when the product has any) or empty grams.
  const [picked, setPicked] = useState<Choice | null>(null);
  const usual = defaultPortion(portions);
  const choice: Choice = picked ?? (usual ? { kind: 'portion', portionId: usual.id, countText: '1' } : { kind: 'grams', text: '' });

  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DiaryErrorKind | null>(null);
  const [conflict, setConflict] = useState<{ existing: DiaryEntry | null } | null>(null);
  const [deletedEntry, setDeletedEntry] = useState<DiaryEntry | null>(null);
  const [needAmount, setNeedAmount] = useState(false);

  const portion = choice.kind === 'portion' ? portions.find((p) => p.id === choice.portionId) : undefined;
  const count = choice.kind === 'portion' ? parseAmountInput(choice.countText, COUNT_MAX, 2) : null;
  const gramsValue = choice.kind === 'grams' ? parseAmountInput(choice.text, GRAMS_MAX, 1) : null;
  const amount: Amount | null =
    choice.kind === 'portion' ? (portion && count !== null ? { kind: 'portion', portion, count } : null) : gramsValue !== null ? { kind: 'grams', grams: gramsValue } : null;
  const shownGrams = amount ? amountGrams(amount) : null;

  const typeGrams = (text: string) => {
    // grams typed by hand: the portion is not used any more
    setPicked({ kind: 'grams', text });
    setNeedAmount(false);
  };
  const pickPortion = (p: Portion) => {
    setPicked({ kind: 'portion', portionId: p.id, countText: choice.kind === 'portion' ? choice.countText : '1' });
    setNeedAmount(false);
  };

  // After "Įrašyta" the form gets new ids: if the person comes back to it ("Atgal") and presses again, that is a new entry.
  // After a failure or a lost answer the ids stay, so a retry can never make a second one.
  const send = async (fresh = false) => {
    if (busy) return;
    if (fresh) {
      submit.current = { clientId: newId(), batchId: newId() };
      setDeletedEntry(null);
    }
    if (!amount) {
      setNeedAmount(true);
      return;
    }
    setBusy(true);
    setFailure(null);
    setConflict(null);
    try {
      const [entry] = await api.logMeal({
        batchId: submit.current.batchId,
        localDate: day,
        meal,
        method,
        // an own product goes by food_id (grams only), never as a reference product
        // an Open Food Facts product goes by off_food_id (grams only; the server copies the values and caps the status at "Įvertinta")
        items: [
          isOff && amount.kind === 'grams'
            ? { clientId: submit.current.clientId, offFoodId: food.id, grams: amount.grams, confidence: trustCap(food) }
            : isOwn && amount.kind === 'grams'
              ? { clientId: submit.current.clientId, foodId: food.id, grams: amount.grams, confidence: trustCap(food) }
              : { clientId: submit.current.clientId, referenceFoodId: food.id, amount },
        ],
      });
      if (!entry) throw new DiaryError('failed');
      if (entry.deleted) {
        // The same submit was saved and then deleted: it is not brought back and nothing is "Įrašyta".
        setDeletedEntry(entry);
        return;
      }
      submit.current = { clientId: newId(), batchId: newId() };
      store.showNotice({
        text: lt.live.logged(entry.name, amountText(entry.grams, entry.portionLabel, entry.portionCount), lt.meals[entry.meal], dayWord(entry.localDate, today)),
        onUndo: () => {
          api.setDeleted(entry.id, true).then(
            () => store.showNotice({ text: lt.live.undone }),
            () => store.showNotice({ text: lt.live.undoFailed }),
          );
        },
      });
      router.navigate({ pathname: '/', params: entry.localDate === localDate(new Date()) ? {} : { diena: entry.localDate } });
    } catch (e) {
      if (e instanceof DiaryError && e.kind === 'conflict') setConflict({ existing: e.existing });
      else setFailure(e instanceof DiaryError ? e.kind : 'failed');
    } finally {
      setBusy(false);
    }
  };

  const summary =
    amount && shownGrams !== null
      ? lt.live.formSummary(amountText(shownGrams, choice.kind === 'portion' && portion ? portion.label : null, choice.kind === 'portion' ? count : null), lt.meals[meal], dayWord(day, today))
      : null;

  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.live.formTitle}
      </Text>
      <DayBanner label={lt.live.formDayLabel} day={day} today={today} onToday={() => setDay(today)} />

      {portions.length > 0 ? (
        <View style={styles.block}>
          <Text variant="captionStrong" tone="textMuted">
            {lt.live.formPortions}
          </Text>
          <View style={styles.chips}>
            {portions.map((p) => (
              <Chip key={p.id} label={`${p.label} · ${formatGrams(p.grams, 1)}`} selected={choice.kind === 'portion' && choice.portionId === p.id} onPress={() => pickPortion(p)} />
            ))}
            <Chip label={lt.live.formGramsOption} selected={choice.kind === 'grams'} onPress={() => typeGrams(shownGrams === null ? '' : formatNumber(shownGrams, 1))} />
          </View>
        </View>
      ) : null}
      {portionsLoad.state.kind === 'error' ? <Text tone="textMuted">{lt.live.portionsFailed}</Text> : null}

      {choice.kind === 'portion' ? (
        <TextField
          label={lt.live.formCount}
          value={choice.countText}
          onChangeText={(t) => {
            setPicked({ kind: 'portion', portionId: choice.portionId, countText: t });
            setNeedAmount(false);
          }}
          inputMode="decimal"
          error={choice.countText.trim() !== '' && count === null ? lt.live.countInvalid : undefined}
        />
      ) : null}
      <TextField
        label={lt.live.formGramsLabel}
        value={choice.kind === 'grams' ? choice.text : shownGrams === null ? '' : formatNumber(shownGrams, 1)}
        onChangeText={typeGrams}
        inputMode="decimal"
        placeholder="100"
        error={needAmount ? lt.live.formNeedAmount : choice.kind === 'grams' && choice.text.trim() !== '' && gramsValue === null ? lt.live.gramsInvalid : undefined}
      />

      <MealPicker value={meal} onChange={setMeal} />

      <View style={styles.block}>
        <Text variant="captionStrong" tone="textMuted">
          {lt.live.formConfidence}
        </Text>
        <View style={styles.chips}>
          <StatusTag status={trustCap(food)} />
        </View>
      </View>

      {summary ? (
        <Text variant="strong" role="status">
          {summary}
        </Text>
      ) : null}

      {deletedEntry ? (
        <View style={styles.block}>
          <Text tone="warning" role="alert">
            {'⚠ ' + lt.live.wasDeleted(deletedEntry.name)}
          </Text>
          <Button label={lt.live.logAgain} variant="secondary" onPress={() => void send(true)} disabled={busy} fullWidth />
        </View>
      ) : null}
      {failure ? <FoodsFailure reason={failure === 'conflict' ? 'failed' : failure} onRetry={() => void send(false)} /> : null}
      {conflict ? (
        <ConflictCard
          existing={conflict.existing}
          today={today}
          onKeep={() => setConflict(null)}
          onFix={() => conflict.existing && router.navigate({ pathname: '/', params: { diena: conflict.existing.localDate, taisyti: conflict.existing.id } })}
        />
      ) : null}

      <Button label={busy ? lt.live.formSending : lt.live.formSubmit} onPress={() => void send(false)} disabled={busy} fullWidth />
    </Card>
  );
}

const styles = StyleSheet.create({
  block: { gap: SPACING.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
