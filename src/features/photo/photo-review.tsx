import { useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Checkbox } from '@/components/checkbox';
import { Screen } from '@/components/screen';
import { BackButton } from '@/components/back-button';
import { ScreenState } from '@/components/screen-state';
import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Icon } from '@/components/icon';
import { Notice } from '@/components/notice';
import { failText } from '@/features/diary/entry-editor';
import { DiaryError, type DiaryApi, type DiaryErrorKind, type LogItem } from '@/data/diary';
import type { PhotoErrorKind } from '@/data/photo';
import type { FoodsApi } from '@/data/foods';
import {
  FRACTIONS, activeLines, applyFraction, canLogFast, chooseFood, fastBlockers, isLocked, mergeRefined, pendingChoices, previousItems, settleChoices, hasBothStates, hiddenFatLines, lineStatus, lineValues, linesFromResponse, logItems, manualLine, mealSums, orderedCandidates, parseGrams, readiness, typeGrams, withFraction,
  type Line, type PhotoResponse, type PreviousPayload,
} from '@/domain/photo';
import { blocks, dishMarks, dishNamesOk, dishTotals, renameDish } from '@/domain/dish';
import type { MealId } from '@/domain/meals';
import type { ReferenceFood } from '@/domain/reference-food';
import type { KnownSum } from '@/domain/nutrition';
import { formatGrams, formatKcal, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { dayWord, newId } from '@/features/diary/describe';
import { MealPicker } from '@/features/eat/meal-picker';
import { trustCap } from '@/domain/own-food';
import { StatusTag } from '@/features/eat/status-tag';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { store } from '@/mock/store';
import { HAIR, RADII, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';
import { DishCard } from './dish-card';
import { DishRecipe } from './dish-recipe';
import { ProductSearch } from './product-search';
import { RefineCard } from './refine-card';
import { useFoodValues } from './use-food-values';

/** A key prefix for the lines of a refined answer that no line has yet. */
export const refinePrefix = (lines: { key: string }[]): string => {
  let n = 1;
  while (lines.some((l) => l.key.startsWith(`r${n}_`))) n++;
  return `r${n}_`;
};

const sumText = (s: KnownSum, unit: string, decimals: number) => (s.sum === null ? lt.common.unknown : `${formatNumber(s.sum, decimals)} ${unit}`);

/** What the review keeps while the person goes "Atgal" and back: the lines (with all corrections) and the meal's batch id. */
export type ReviewSession = { requestId: string; lines: Line[]; batchId: string; touched: boolean; fraction: number };
export const newSession = (requestId: string, response: PhotoResponse): ReviewSession => ({ requestId, lines: linesFromResponse(response, newId), batchId: newId(), touched: false, fraction: 1 });

/** The lines in the shape log_meal takes (the values never go: the server reads them from the product table). */
export function diaryItems(lines: Line[], fraction: number): LogItem[] {
  // the parts of a dish carry the same dish id and name (a dish needs two parts in this very log)
  const marks = dishMarks(lines);
  return logItems(lines, fraction).map((i) => ({ ...diaryItem(i), ...(marks.get(i.clientId) ?? {}) }));
}

function diaryItem(i: ReturnType<typeof logItems>[number]): LogItem {
  return (
    'foodId' in i && 'ml' in i
      ? { clientId: i.clientId, foodId: i.foodId, ml: i.ml, confidence: i.confidence }
      : 'foodId' in i
      ? { clientId: i.clientId, foodId: i.foodId, grams: i.grams, confidence: i.confidence, aiGramsEstimate: i.aiGramsEstimate, eatenFraction: i.eatenFraction }
      : i.referenceFoodId === null
      ? { clientId: i.clientId, referenceFoodId: null, name: i.name, grams: i.grams, aiGramsEstimate: i.aiGramsEstimate, eatenFraction: i.eatenFraction, guess: i.estimate }
      : { clientId: i.clientId, referenceFoodId: i.referenceFoodId, amount: { kind: 'grams', grams: i.grams }, confidence: i.confidence, aiGramsEstimate: i.aiGramsEstimate, eatenFraction: i.eatenFraction }
  );
}

type Props = {
  response: PhotoResponse;
  /** The kept state of this very photo (same request); changes are handed back through `onSession`. */
  session: ReviewSession;
  onSession: (s: ReviewSession) => void;
  foods: FoodsApi;
  diary: DiaryApi;
  day: string;
  today: string;
  meal: MealId;
  onMealChange: (m: MealId) => void;
  onBack: () => void;
  /** Patikslinti: sends the correction (the photo stays in the screen's memory) and gives the new answer back. Throws PhotoError. */
  onRefine?: (correction: string, previous: PreviousPayload[], signal: AbortSignal) => Promise<PhotoResponse>;
  /** The words for a failed refinement. */
  describeProblem?: (kind: PhotoErrorKind) => { title: string; hint: string };
};

/**
 * The review of what the photo showed: every line has grams, kcal and a tag; the sums, meal and day are at the bottom;
 * one button logs the whole meal in a single log_meal call with a single batch id.
 */
export function PhotoReview({ response, session, onSession, foods, diary, day, today, meal, onMealChange, onBack, onRefine, describeProblem }: Props) {
  const router = useRouter();
  const tok = useTokens();
  const [lines, setLines] = useState<Line[]>(session.lines);
  const [fraction, setFraction] = useState<number>(session.fraction);
  const [searching, setSearching] = useState<string | null>(null); // a line key, or 'add'
  const [checking, setChecking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<DiaryErrorKind | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const batchId = useRef(session.batchId);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    onSession({ requestId: session.requestId, lines, batchId: batchId.current, touched: true, fraction });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, fraction]);
  const sending = useRef(false);
  const done = useRef(false); // once logged, the screen is on its way out: no second entry

  const ids = lines.flatMap((l) => (l.foodId ? [l.foodId] : []));
  const values = useFoodValues(foods, ids);
  // a line that stops being "weighed" follows the chosen share again
  const update = (key: string, change: (l: Line) => Line) =>
    setLines((all) =>
      all.map((l) => {
        if (l.key !== key) return l;
        const next = { ...change(l), locked: true };
        return l.weighed && !next.weighed ? withFraction(next, fraction) : next;
      }),
    );
  const chooseFraction = (f: number) => {
    setFraction(f);
    setLines((all) => applyFraction(all, f));
  };
  const active = activeLines(lines);
  const hidden = hiddenFatLines(lines);
  const sums = mealSums(lines, values.foods);
  const block = fastBlockers(lines);
  const pending = pendingChoices(lines);
  // drink lines without an amount: never dropped quietly, they are named here until filled in or removed
  const waiting = active.filter((l) => readiness(l) === 'needs_ml');
  // Pridėti holds back only what truly cannot be logged (no amount, nothing to log); an unchosen line goes in as Įvertinta or Neaišku
  const ready = canLogFast(lines) && dishNamesOk(lines) && !values.loading && values.error === null;

  const log = async () => {
    if (sending.current || done.current || !ready) return; // a second tap while the first is on its way sends nothing
    sending.current = true;
    setBusy(true);
    setProblem(null);
    setRefused(null);
    try {
      const items = diaryItems(settleChoices(lines), fraction);
      const entries = await diary.logMeal({ batchId: batchId.current, localDate: day, meal, method: 'photo', aiModel: response.model || null, items });
      store.showNotice({
        text: lt.photo.logged(entries.length, lt.meals[meal], dayWord(day, today)),
        // one tap takes back the whole meal
        onUndo: () => {
          diary.deleteBatch(batchId.current).then(
            () => store.showNotice({ text: lt.photo.undone }),
            () => store.showNotice({ text: lt.photo.undoFailed }),
          );
        },
      });
      done.current = true;
      router.replace({ pathname: '/', params: day === today ? {} : { diena: day } });
    } catch (e) {
      if (e instanceof DiaryError && e.reason) setRefused(failText(e));
      setProblem(e instanceof DiaryError ? e.kind : 'failed');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const footer = (
    <View style={styles.footer}>
      {!ready && active.length > 0 && !values.loading ? (
        <Text variant="small" tone="unclear" role="alert">
          {[block.grams > 0 ? lt.photo.blockedGrams(block.grams) : null, block.ml > 0 ? lt.photo.blockedMl(block.ml) : null].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      {ready && pending.suggested > 0 ? <Text variant="small" tone="textMuted">{lt.photo.fastSuggested(pending.suggested)}</Text> : null}
      {ready && pending.unclear > 0 ? <Text variant="small" tone="textMuted">{lt.photo.fastUnclear(pending.unclear)}</Text> : null}
      {waiting.length > 0 && !values.loading ? (
        <View accessibilityRole="alert">
          <Text variant="smallStrong" tone="unclear">{lt.photo.waitingTitle}</Text>
          {waiting.map((l) => (
            <Text key={l.key} variant="small" tone="unclear">{lt.photo.waitingLine(l.foodName ?? l.name)}</Text>
          ))}
        </View>
      ) : null}
      <Button label={busy ? lt.photo.logging : lt.photo.log} onPress={() => void log()} disabled={!ready || busy} fullWidth />
    </View>
  );

  return (
    <Screen title={lt.photo.reviewTitle} top={<BackButton onPress={onBack} />} footer={footer} bottomSafeArea>
      <Text tone="textMuted">{lt.photo.reviewHint}</Text>
      {response.dropped > 0 ? <Text variant="small" tone="textMuted">{lt.photo.droppedHint(response.dropped)}</Text> : null}
      {values.error ? <FoodsFailure reason={values.error} onRetry={values.retry} titles={{ offline: lt.photo.foodsFailedTitle, auth: lt.photo.foodsFailedTitle, failed: lt.photo.foodsFailedTitle }} /> : null}
      {refused ? <Notice tone="error" role="alert">{refused}</Notice> : null}
      {problem ? (
        <ScreenState
          kind="empty"
          title={problem === 'offline' ? lt.photo.offlineTitle : problem === 'conflict' ? lt.photo.conflictTitle : lt.photo.logFailedTitle}
          hint={problem === 'conflict' ? lt.photo.conflictHint : problem === 'offline' ? lt.photo.logOfflineHint : lt.photo.logFailedHint}
          actionLabel={problem === 'conflict' ? lt.photo.openDay : lt.states.retry}
          onAction={problem === 'conflict' ? () => router.replace({ pathname: '/', params: day === today ? {} : { diena: day } }) : () => void log()}
        />
      ) : null}

      <Card>
        <View accessibilityRole="radiogroup" accessibilityLabel={lt.photo.fractionTitle} style={styles.gap}>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.photo.fractionTitle}
          </Text>
          <View style={styles.fractionRow}>
            {FRACTIONS.map((f) => (
              <Pressable
                key={f}
                accessibilityRole="radio"
                accessibilityState={{ checked: fraction === f }}
                aria-checked={fraction === f}
                accessibilityLabel={lt.photo.fractionLabel[f]}
                onPress={() => chooseFraction(f)}
                style={[styles.fraction, { borderColor: fraction === f ? tok.color.primary : tok.color.lineStrong, backgroundColor: fraction === f ? tok.color.accentSoft : tok.color.surface }]}
              >
                {fraction === f ? <Icon name="varnele" size={16} color={tok.color.primary} /> : null}
                <Text variant="bodyStrong" tone={fraction === f ? 'primary' : 'text'}>
                  {lt.photo.fractionLabel[f]}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text variant="small" tone="textMuted">
            {lt.photo.fractionHint}
          </Text>
        </View>
      </Card>

      {active.length === 0 ? (
        <Card>
          <Text tone="textMuted">{lt.photo.totalEmpty}</Text>
        </Card>
      ) : null}
      {blocks(active).map((b) => {
        const card = (line: Line) => (
          <LineCard
            key={line.key}
            line={line}
            food={line.foodId ? (values.foods[line.foodId] ?? null) : null}
            foods={foods}
            searching={searching === line.key}
            checking={checking === line.key}
            onSearch={(open) => setSearching(open ? line.key : null)}
            onCheck={(open) => setChecking(open ? line.key : null)}
            fraction={fraction}
            onChange={(change) => update(line.key, change)}
            onRemove={() => setLines((all) => all.map((l) => (l.key === line.key ? { ...l, removed: true, locked: true } : l)))}
          />
        );
        if (b.kind === 'line') return card(b.line);
        return (
          <DishCard
            key={b.key}
            name={b.name}
            totals={dishTotals(b.lines, values.foods, (l) => lineTag(l, values.foods))}
            needsAttention={b.lines.some((l) => !canLogFast([l]))}
            onRename={(name) => setLines((all) => renameDish(all, b.key, name))}
            extra={<DishRecipe name={b.name} lines={b.lines} foods={foods} onChoose={(key, f) => update(key, (l) => chooseFood(l, { id: f.id, name: f.name, source: f.source, basis: f.basis }))} />}
          >
            {b.lines.map(card)}
          </DishCard>
        );
      })}

      {searching === 'add' ? (
        <ProductSearch
          foods={foods}
          title={lt.photo.addFoodTitle}
          onClose={() => setSearching(null)}
          onPick={(f) => {
            setLines((all) => [...all, manualLine(f, `m${all.length + 1}`, newId())]);
            setSearching(null);
          }}
        />
      ) : (
        <Button label={lt.photo.addFood} variant="secondary" icon="irasyti" onPress={() => setSearching('add')} fullWidth />
      )}

      {onRefine && describeProblem ? (
        <RefineCard
          keptCount={lines.filter((l) => isLocked(l) && !l.removed && l.origin === 'ai').length}
          describe={describeProblem}
          onRefine={async (correction, signal) => {
            const answer = await onRefine(correction, previousItems(lines), signal);
            // the lines the person changed (also while waiting) stay; the others are replaced by the new answer
            setLines((all) => {
              const merged = mergeRefined(all, answer, newId, refinePrefix(all));
              const keptKeys = new Set(all.filter((l) => isLocked(l)).map((l) => l.key));
              return merged.map((l) => (keptKeys.has(l.key) ? l : withFraction(l, fraction)));
            });
          }}
        />
      ) : null}

      {hidden.length > 0 ? (
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.photo.hiddenTitle}
          </Text>
          <Text variant="small" tone="textMuted">
            {lt.photo.hiddenHint}
          </Text>
          {hidden.map((l) => (
            <View key={l.key} style={[styles.hiddenRow, { borderBottomColor: tok.color.line }]}>
              <View style={styles.flex}>
                <Text variant="bodyStrong" lines={2}>{l.name}</Text>
                <Text variant="small" tone="textMuted">{`${l.grams} g · ${lt.photo.aiGrams(l.aiGrams === null ? '' : formatGrams(l.aiGrams, 1))}`}</Text>
              </View>
              <Button label={lt.photo.add} accessibilityLabel={lt.photo.addAria(l.name)} variant="secondary" onPress={() => update(l.key, (x) => ({ ...x, included: true }))} />
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <Text variant="h2" role="heading" aria-level={2}>
          {lt.photo.totalTitle}
        </Text>
        <SumRow label={lt.day.calories} sum={sums.kcal} unit="kcal" decimals={0} />
        <SumRow label={lt.day.protein} sum={sums.protein} unit="g" decimals={1} />
        <SumRow label={lt.day.fat} sum={sums.fat} unit="g" decimals={1} />
        <SumRow label={lt.day.carbs} sum={sums.carbs} unit="g" decimals={1} />
        <Text variant="bodyStrong">{`${lt.photo.mealRow}: ${lt.meals[meal]}`}</Text>
        <MealPicker value={meal} onChange={onMealChange} />
        <Text variant="bodyStrong">{`${lt.photo.dayRow}: ${dayWord(day, today)}`}</Text>
      </Card>
    </Screen>
  );
}

export function SumRow({ label, sum, unit, decimals }: { label: string; sum: KnownSum; unit: string; decimals: number }) {
  return (
    <View style={styles.sumRow}>
      <View style={styles.flex}>
        <Text variant="bodyStrong">{label}</Text>
        {sum.known < sum.total ? (
          <Text variant="small" tone="textMuted">
            {lt.photo.totalKnown(sum.known, sum.total)}
          </Text>
        ) : null}
      </View>
      <Text variant="bodyStrong">{sumText(sum, unit, decimals)}</Text>
    </View>
  );
}

export const RANK = { unclear: 0, estimated: 1, verified: 2 } as const;
/** An own product that is not checked against its label never shows "Patikrinta" (the server caps the saved status the same way). */
export const capStatus = (status: keyof typeof RANK, cap: keyof typeof RANK | null) => (cap && RANK[cap] < RANK[status] ? cap : status);

/** The tag of a line as the review shows it (an own product that is not checked against its label is never "Patikrinta"). */
export function lineTag(line: Line, foods: Record<string, ReferenceFood | undefined>): keyof typeof RANK {
  const food = line.foodId ? (foods[line.foodId] ?? null) : null;
  return capStatus(lineStatus(line), line.foodSource === 'own' && food ? trustCap(food) : null);
}

type LineProps = {
  /** More content for the card (the text review adds suggestions and the label button). */
  extra?: ReactNode;
  line: Line;
  food: ReferenceFood | null;
  foods: FoodsApi;
  searching: boolean;
  checking: boolean;
  onSearch: (open: boolean) => void;
  onCheck: (open: boolean) => void;
  fraction: number;
  onChange: (change: (l: Line) => Line) => void;
  onRemove: () => void;
};

export function LineCard({ extra, line, food, foods, searching, checking, fraction, onSearch, onCheck, onChange, onRemove }: LineProps) {
  const tok = useTokens();
  const status = capStatus(lineStatus(line), line.foodSource === 'own' && food ? trustCap(food) : null);
  const need = readiness(line);
  const v = lineValues(line, food);
  const kcalText = v.kcal === null ? lt.photo.lineKcalUnknown : v.fromGuess ? lt.photo.lineKcalGuess(formatKcal(Math.round(v.kcal))) : lt.photo.lineKcal(formatKcal(Math.round(v.kcal)));
  const gramsBad = need === 'needs_grams';
  const isMl = line.foodUnit === 'ml';
  const mlBad = need === 'needs_ml';
  const choosing = line.foodId === null && line.match === 'choose';
  const first = line.candidates[0];

  return (
    <Card>
      <View style={styles.titleRow}>
        <Text variant="h2" style={styles.flex} role="heading" aria-level={3}>
          {line.name}
        </Text>
        {choosing ? <Tag label={lt.photo.chooseTag} icon="paieska" /> : <StatusTag status={status} />}
      </View>

      {line.warning && choosing ? (
        <View style={[styles.warn, { borderColor: tok.state.unclear.text }]} accessibilityRole="alert">
          <Text variant="smallStrong">
            {line.warning === 'state_mismatch' ? lt.photo.warnMismatch(line.name, lt.photo.prepared[line.prepared], first?.state || lt.photo.prepared.unknown) : lt.photo.warnUnclear(line.name)}
          </Text>
        </View>
      ) : null}

      {choosing ? (
        <View style={styles.gap} accessibilityRole="radiogroup" accessibilityLabel={lt.photo.chooseQuestion(line.name)}>
          <Text variant="bodyStrong">{lt.photo.chooseQuestion(line.name)}</Text>
          {hasBothStates(line.candidates) ? (
            <Text variant="bodyStrong" tone="unclear" role="alert">
              {lt.photo.checkStates}
            </Text>
          ) : null}
          {orderedCandidates(line).map((c) => (
            <Pressable
              key={c.food_id}
              accessibilityRole="radio"
              accessibilityState={{ checked: false }}
              accessibilityLabel={lt.photo.candidateLabel(c.name, c.state) + (c.food_id === line.suggestedFoodId ? `, ${lt.photo.suggested}` : '')}
              onPress={() => onChange((l) => chooseFood(l, { id: c.food_id, name: c.name, source: c.source, unit: c.unit }))}
              style={[styles.option, { borderColor: tok.color.lineStrong, backgroundColor: tok.color.surface }]}
            >
              <Text style={styles.flex}>{lt.photo.candidateLabel(c.name, c.state)}</Text>
              {c.source === 'own' ? <Tag label={lt.own.tag} icon="profilis" /> : null}
              {c.unit === 'ml' ? <Tag label={lt.photo.drinkTag} icon="vanduo" /> : null}
              {c.food_id === line.suggestedFoodId ? <Tag label={lt.photo.suggested} icon="pasiulymas" /> : null}
            </Pressable>
          ))}
          <Text variant="small" tone="textMuted">
            {lt.photo.chooseNeeded}
          </Text>
        </View>
      ) : (
        <View style={styles.nameRow}>
          <Text tone="textMuted">{line.foodName ?? lt.photo.lineNoFood}</Text>
          {line.foodSource === 'own' && line.foodId ? <Tag label={lt.own.tag} icon="profilis" /> : null}
        </View>
      )}

      {line.foodId === null && line.match === 'none' ? (
        <Text variant="small" tone="textMuted">
          {lt.photo.noMatchHint}
        </Text>
      ) : null}

      {!choosing ? (
        <>
          {isMl ? (
            // a drink: the amount is typed in ml and starts EMPTY. The AI's grams are only a hint, never ml.
            <TextField
              label={`${lt.photo.lineMl}: ${line.name}`}
              value={line.ml}
              onChangeText={(t) => onChange((l) => ({ ...l, ml: t }))}
              inputMode="decimal"
              maxLength={8}
              placeholder="330"
              error={mlBad ? lt.photo.lineMlError : undefined}
            />
          ) : (
            <TextField
              label={`${lt.photo.lineGrams}: ${line.name}`}
              value={line.grams}
              onChangeText={(t) => onChange((l) => typeGrams(l, t, fraction))}
              inputMode="decimal"
              maxLength={8}
              error={gramsBad ? lt.photo.lineGramsError : undefined}
            />
          )}
          <View style={styles.valueRow}>
            <Text variant="bodyStrong">{kcalText}</Text>
            {line.aiGrams !== null ? (
              <Text variant="small" tone="textMuted">{isMl ? lt.photo.aiGuessMl(formatGrams(line.aiGrams, 1)) : lt.photo.aiGrams(formatGrams(line.aiGrams, 1))}</Text>
            ) : null}
          </View>
          {line.weighed && line.origin === 'ai' && fraction < 1 ? (
            <Text variant="small" tone="textMuted">
              {lt.photo.fractionWeighed}
            </Text>
          ) : null}
        </>
      ) : null}

      {checking && !choosing && !isMl ? (
        <View style={[styles.check, { borderColor: tok.color.line }]}>
          {line.foodId ? <Checkbox label={lt.photo.checkProduct} checked={line.confirmed} onChange={(c) => onChange((l) => ({ ...l, confirmed: c }))} /> : null}
          <Checkbox label={lt.photo.checkWeighed} checked={line.weighed} disabled={!line.foodId} onChange={(c) => onChange((l) => ({ ...l, weighed: c }))} />
          {line.weighed ? (
            <TextField
              label={`${lt.photo.checkGrams}: ${line.name}`}
              value={line.weighedGrams}
              onChangeText={(t) => onChange((l) => ({ ...l, weighedGrams: t }))}
              inputMode="decimal"
              maxLength={8}
              error={parseGrams(line.weighedGrams) === null ? lt.photo.lineGramsError : undefined}
            />
          ) : null}
          <Text variant="small" tone="textMuted">
            {lt.photo.checkHint}
          </Text>
        </View>
      ) : null}

      {searching ? (
        <ProductSearch
          foods={foods}
          title={lt.photo.changeFood}
          onClose={() => onSearch(false)}
          onPick={(f) => {
            onChange((l) => chooseFood(l, { id: f.id, name: f.name, source: f.source, basis: f.basis }));
            onSearch(false);
          }}
        />
      ) : null}

      {extra}

      <View style={styles.actions}>
        {!searching ? <Button label={choosing || line.foodId === null ? lt.photo.searchOther : lt.photo.changeFood} variant="secondary" onPress={() => onSearch(true)} /> : null}
        {!choosing && !isMl ? <Button label={checking ? lt.photo.checkClose : lt.photo.check} variant="secondary" onPress={() => onCheck(!checking)} /> : null}
        <Button label={lt.photo.remove} accessibilityLabel={lt.photo.removeAria(line.name)} variant="secondary" onPress={onRemove} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACE.xs },
  footer: { gap: SPACE.xs },
  gap: { gap: SPACE.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  sumRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  valueRow: { gap: HAIR },
  hiddenRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingVertical: SPACE.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  warn: { borderWidth: 2, borderRadius: RADII.card, padding: SPACE.sm },
  fractionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  fraction: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, borderWidth: 1, borderRadius: RADII.card, paddingHorizontal: SPACE.lg, justifyContent: 'center', alignItems: 'center' },
  option: { minHeight: MIN_TOUCH, borderWidth: 1, borderRadius: RADII.card, paddingHorizontal: SPACE.lg, justifyContent: 'center', flexDirection: 'row', alignItems: 'center' },
  check: { gap: SPACE.xs, borderWidth: 1, borderRadius: RADII.card, padding: SPACE.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
});
