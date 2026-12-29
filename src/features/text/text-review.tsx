import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import { DiaryError, type DiaryApi, type DiaryErrorKind } from '@/data/diary';
import type { PhotoErrorKind } from '@/data/photo';
import type { FoodsApi } from '@/data/foods';
import { addDays, weekdayIndex } from '@/domain/dates';
import { blocks, dishNamesOk, dishTotals, renameDish } from '@/domain/dish';
import type { MealId } from '@/domain/meals';
import { activeLines, canLogFast, chooseFood, type Line, fastBlockers, isLocked, manualLine, mealSums, pendingChoices, previousItems, settleChoices, type PreviousPayload } from '@/domain/photo';
import { DAYS_AHEAD, DAYS_BACK, choiceOf, estimateOnly, groupLines, lineGroupKey, mergeRefinedText, planLogs, textPlace, type Choice, type Group, type TextLine, type TextResponse } from '@/domain/text-log';
import { lt } from '@/i18n/lt';
import { dayWord, newId } from '@/features/diary/describe';
import { dateTiny } from '@/features/eat/day-label';
import { MealPicker } from '@/features/eat/meal-picker';
import { failText } from '@/features/diary/entry-editor';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { useFoodSearch } from '@/features/foods/use-food-search';
import { rowValues } from '@/features/foods/reference-food-row';
import { DishCard } from '@/features/photo/dish-card';
import { DishRecipe } from '@/features/photo/dish-recipe';
import { diaryItems, LineCard, lineTag, refinePrefix, SumRow } from '@/features/photo/photo-review';
import { RefineCard } from '@/features/photo/refine-card';
import { ProductSearch } from '@/features/photo/product-search';
import { useFoodValues } from '@/features/photo/use-food-values';
import { store } from '@/mock/store';
import { RADII, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';
import type { TextSession } from './text-draft';

export const newTextSession = (requestId: string, lines: TextLine[]): TextSession => ({ requestId, lines, overrides: {}, batchIds: {}, logged: [], loggedCount: 0, touched: false });

/** "Pirmadienis, gruod. 21" */
export const dayHeading = (iso: string): string => {
  const w = lt.weekdays[weekdayIndex(iso)];
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}, ${dateTiny(iso)}`;
};

type Props = {
  response: TextResponse;
  session: TextSession;
  onSession: (s: TextSession) => void;
  foods: FoodsApi;
  diary: DiaryApi;
  /** The day and meal used when the text does not say. */
  defaults: Choice;
  today: string;
  onBack: () => void;
  /** Everything is logged and the person is leaving: the draft is thrown away. */
  onDone?: () => void;
  /** "Nufotografuoti etiketę" on a line: the screen keeps everything and opens the label photo. */
  onLabel: (lineKey: string) => void;
  /** Patikslinti: sends the correction with the same text and gives the new answer back. Throws PhotoError. */
  onRefine?: (correction: string, previous: PreviousPayload[], signal: AbortSignal) => Promise<TextResponse>;
  describeProblem?: (kind: PhotoErrorKind) => { title: string; hint: string };
};

/** The review of a described meal: lines under a heading per day and meal, each heading with its own day and meal to change. */
export function TextReview({ response, session, onSession, foods, diary, defaults, today, onBack, onDone, onLabel, onRefine, describeProblem }: Props) {
  const router = useRouter();
  const tok = useTokens();
  const [lines, setLines] = useState<TextLine[]>(session.lines);
  const [overrides, setOverrides] = useState(session.overrides);
  const [logged, setLogged] = useState<string[]>(session.logged);
  const [searching, setSearching] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<DiaryErrorKind | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const batchIds = useRef(session.batchIds);
  const loggedCount = useRef(session.loggedCount);
  const loggedRef = useRef(session.logged);
  const sending = useRef(false);
  const done = useRef(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // everything is logged and the draft was thrown away: do not write it back
    if (done.current) return;
    onSession({ requestId: session.requestId, lines, overrides, batchIds: batchIds.current, logged: loggedRef.current, loggedCount: loggedCount.current, touched: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, overrides, logged]);

  const loggedSet = new Set(logged);
  const open = lines.filter((l) => !loggedSet.has(l.clientId));
  const ids = open.flatMap((l) => (l.foodId ? [l.foodId] : []));
  const values = useFoodValues(foods, ids);
  const groups = groupLines(open);
  const active = activeLines(open);
  const sums = mealSums(open, values.foods);
  const block = fastBlockers(open);
  const pending = pendingChoices(open);
  const ready = canLogFast(open) && dishNamesOk(open) && !values.loading && values.error === null;

  const update = (key: string, change: (l: TextLine) => TextLine) => setLines((all) => all.map((l) => (l.key === key ? { ...change(l), locked: true } : l)));
  const setChoice = (g: Group, part: Partial<Choice>) => setOverrides((o) => ({ ...o, [g.key]: { ...o[g.key], ...part } }));

  const log = async () => {
    if (sending.current || done.current || !ready) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    setRefused(null);
    const plans = planLogs(lines, overrides, defaults, new Set(loggedRef.current));
    let written = 0;
    try {
      for (const p of plans) {
        // one batch per day + meal, made once: a retry after a failure writes the same entries (same client ids), never a second set
        const batchId = (batchIds.current[p.key] ??= newId());
        const entries = await diary.logMeal({ batchId, localDate: p.day, meal: p.meal, method: 'claude', aiModel: response.model || null, items: diaryItems(settleChoices(p.lines), 1) });
        written++;
        loggedCount.current += entries.length;
        loggedRef.current = [...loggedRef.current, ...p.lines.map((l) => l.clientId)];
        setLogged(loggedRef.current);
      }
      const batches = Object.values(batchIds.current);
      const only = plans.length === 1 && Object.keys(batchIds.current).length === 1 ? plans[0] : null;
      store.showNotice({
        text: only ? lt.photo.logged(loggedCount.current, lt.meals[only.meal], dayWord(only.day, today)) : lt.text.logged(loggedCount.current, batches.length),
        // one tap takes back everything that was logged from this text
        onUndo: () => {
          Promise.all(batches.map((b) => diary.deleteBatch(b))).then(
            () => store.showNotice({ text: lt.text.undone }),
            () => store.showNotice({ text: lt.text.undoFailed }),
          );
        },
      });
      done.current = true;
      onDone?.();
      const landing = plans.map((p) => p.day).filter((d) => d <= today).sort()[0] ?? today;
      router.replace({ pathname: '/', params: landing === today ? {} : { diena: landing } });
    } catch (e) {
      if (e instanceof DiaryError && e.reason) setRefused(failText(e));
      setProblem(e instanceof DiaryError ? e.kind : 'failed');
      // some groups may already be written: say how many, and that a retry does not repeat them
      if (written > 0) setRefused((r) => r ?? lt.text.partialTitle(written, plans.length));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const footer = (
    <View style={styles.footer}>
      {!ready && active.length > 0 && !values.loading ? (
        <Text variant="small" tone="unclear" role="alert">
          {[block.grams > 0 ? lt.photo.blockedGrams(block.grams) : null, block.ml > 0 ? lt.photo.blockedMl(block.ml) : null].filter(Boolean).join(' · ') || lt.text.blocked}
        </Text>
      ) : null}
      {ready && pending.suggested > 0 ? <Text variant="small" tone="textMuted">{lt.photo.fastSuggested(pending.suggested)}</Text> : null}
      {ready && pending.unclear > 0 ? <Text variant="small" tone="textMuted">{lt.photo.fastUnclear(pending.unclear)}</Text> : null}
      <Button label={busy ? lt.text.logging : lt.text.log} onPress={() => void log()} disabled={!ready || busy} fullWidth />
    </View>
  );

  return (
    <Screen title={lt.text.reviewTitle} top={<BackButton onPress={onBack} />} footer={footer} bottomSafeArea>
      <Text tone="textMuted">{lt.text.reviewHint}</Text>
      {response.dropped > 0 ? <Text variant="small" tone="textMuted">{lt.photo.droppedHint(response.dropped)}</Text> : null}
      {logged.length > 0 ? <Text variant="small" tone="textMuted">{lt.text.loggedCount(logged.length)}</Text> : null}
      {values.error ? <FoodsFailure reason={values.error} onRetry={values.retry} titles={{ offline: lt.photo.foodsFailedTitle, auth: lt.photo.foodsFailedTitle, failed: lt.photo.foodsFailedTitle }} /> : null}
      {refused ? <Notice tone="error" role="alert">{refused}</Notice> : null}
      {problem ? (
        <ScreenState
          kind="empty"
          icon="klaida"
          title={problem === 'offline' ? lt.photo.offlineTitle : problem === 'conflict' ? lt.photo.conflictTitle : lt.photo.logFailedTitle}
          hint={problem === 'conflict' ? lt.photo.conflictHint : problem === 'offline' ? lt.photo.logOfflineHint : logged.length > 0 ? lt.text.partialHint : lt.photo.logFailedHint}
          actionLabel={problem === 'conflict' ? lt.photo.openDay : lt.states.retry}
          onAction={problem === 'conflict' ? () => router.replace('/') : () => void log()}
        />
      ) : null}

      {active.length === 0 ? (
        <Card>
          <Text tone="textMuted">{lt.photo.totalEmpty}</Text>
        </Card>
      ) : null}

      {groups.map((g) => {
        const choice = choiceOf(g, overrides, defaults);
        const changed = overrides[g.key] !== undefined;
        return (
          <View key={g.key} style={styles.group} accessibilityLabel={lt.text.groupTitle(dayHeading(choice.day), lt.meals[choice.meal])}>
            <Card>
              <Text variant="h2" role="heading" aria-level={2}>
                {lt.text.groupTitle(dayHeading(choice.day), lt.meals[choice.meal])}
              </Text>
              <Text variant="small" tone="textMuted">
                {changed ? lt.text.groupChanged : g.day === null && g.meal === null ? lt.text.groupNotSaid : lt.text.groupFromText}
              </Text>
              {choice.day > today ? <Tag label={lt.text.futureDay} icon="diena" /> : null}
              <View style={styles.dayRow}>
                <IconButton icon="atgal" label={lt.text.dayPrev} disabled={choice.day <= addDays(today, -DAYS_BACK)} onPress={() => setChoice(g, { day: addDays(choice.day, -1) })} />
                <Text variant="bodyStrong" style={styles.dayText}>{lt.text.pickDay(dayWord(choice.day, today))}</Text>
                <IconButton icon="pirmyn" label={lt.text.dayNext} disabled={choice.day >= addDays(today, DAYS_AHEAD)} onPress={() => setChoice(g, { day: addDays(choice.day, 1) })} />
              </View>
              <MealPicker value={choice.meal} onChange={(m: MealId) => setChoice(g, { meal: m })} />
            </Card>
            {blocks(g.lines).map((b) => {
              const card = (line: TextLine) => (
                <LineCard
                  key={line.key}
                  line={line}
                  food={line.foodId ? (values.foods[line.foodId] ?? null) : null}
                  foods={foods}
                  searching={searching === line.key}
                  checking={checking === line.key}
                  onSearch={(o) => setSearching(o ? line.key : null)}
                  onCheck={(o) => setChecking(o ? line.key : null)}
                  fraction={1}
                  onChange={(change) => update(line.key, (l) => ({ ...change(l), day: l.day, meal: l.meal }))}
                  onRemove={() => update(line.key, (l) => ({ ...l, removed: true }))}
                  extra={
                    line.foodId === null && line.match === 'none' ? (
                      <>
                        <Suggestions foods={foods} line={line} onPick={(f) => update(line.key, (l) => ({ ...chooseFood(l, { id: f.id, name: f.name, source: f.source, basis: f.basis }), day: l.day, meal: l.meal }))} />
                        {estimateOnly(line) ? (
                          <View style={[styles.labelBox, { borderColor: tok.color.line }]}>
                            <Text variant="small" tone="textMuted">{lt.text.estimateOnly}</Text>
                            <Text variant="small" tone="textMuted">{lt.text.labelHint}</Text>
                            <Button label={lt.text.labelButton} icon="nuotrauka" variant="secondary" onPress={() => onLabel(line.key)} fullWidth />
                          </View>
                        ) : null}
                      </>
                    ) : null
                  }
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
                  extra={<DishRecipe name={b.name} lines={b.lines} foods={foods} onLabel={onLabel} onChoose={(key, f) => update(key, (l) => ({ ...chooseFood(l, { id: f.id, name: f.name, source: f.source, basis: f.basis }), day: l.day, meal: l.meal }))} />}
                >
                  {b.lines.map(card)}
                </DishCard>
              );
            })}
          </View>
        );
      })}

      {searching === 'add' ? (
        <ProductSearch
          foods={foods}
          title={lt.photo.addFoodTitle}
          onClose={() => setSearching(null)}
          onPick={(f) => {
            // a product added by hand goes into the first group still shown (its day and meal can be changed there)
            const into = groups[0];
            setLines((all) => [...all, { ...manualLine(f, `m${all.length + 1}`, newId()), day: into?.day ?? null, meal: into?.meal ?? null }]);
            setSearching(null);
          }}
        />
      ) : (
        <Button label={lt.photo.addFood} variant="secondary" icon="irasyti" onPress={() => setSearching('add')} fullWidth />
      )}

      {onRefine && describeProblem ? (
        <RefineCard
          keptCount={open.filter((l) => !l.removed && l.origin === 'ai' && isLocked(l, overrides[lineGroupKey(l)] !== undefined)).length}
          describe={describeProblem}
          onRefine={async (correction, signal) => {
            const forced = (l: Line) => overrides[lineGroupKey(l as TextLine)] !== undefined;
            const answer = await onRefine(correction, previousItems(open, { forced, place: textPlace(overrides) }), signal);
            // lines already logged, lines the person changed and groups the person moved stay; the others are replaced
            setLines((all) => {
              const done = new Set(loggedRef.current);
              const kept = all.filter((l) => done.has(l.clientId));
              const rest = all.filter((l) => !done.has(l.clientId));
              return [...kept, ...mergeRefinedText(rest, overrides, answer, newId, refinePrefix(all))];
            });
          }}
        />
      ) : null}

      <Card>
        <Text variant="h2" role="heading" aria-level={2}>
          {lt.photo.totalTitle}
        </Text>
        <SumRow label={lt.day.calories} sum={sums.kcal} unit="kcal" decimals={0} />
        <SumRow label={lt.day.protein} sum={sums.protein} unit="g" decimals={1} />
        <SumRow label={lt.day.fat} sum={sums.fat} unit="g" decimals={1} />
        <SumRow label={lt.day.carbs} sum={sums.carbs} unit="g" decimals={1} />
      </Card>
    </Screen>
  );
}

/** Products found by the line's name (own products and the product table). Never picked for the person. */
function Suggestions({ foods, line, onPick }: { foods: FoodsApi; line: TextLine; onPick: (f: import('@/domain/reference-food').ReferenceFood) => void }) {
  const tok = useTokens();
  const search = useFoodSearch(foods, line.name);
  if (search.state.kind !== 'results') return null;
  return (
    <View style={styles.suggest} accessibilityRole="radiogroup" accessibilityLabel={lt.text.suggestTitle(line.name)}>
      <Text variant="bodyStrong">{lt.text.suggestTitle(line.name)}</Text>
      <Text variant="small" tone="textMuted">{lt.text.suggestHint}</Text>
      {search.state.foods.slice(0, 3).map((f) => (
        <Pressable
          key={f.id}
          accessibilityRole="radio"
          accessibilityState={{ checked: false }}
          accessibilityLabel={f.name}
          onPress={() => onPick(f)}
          style={[styles.option, { borderColor: tok.color.lineStrong, backgroundColor: tok.color.surface }]}
        >
          <Text style={styles.flex}>{f.name}</Text>
          {f.source === 'own' ? <Tag label={lt.own.tag} icon="profilis" /> : null}
          <Text variant="small" tone="textMuted">{rowValues(f)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  footer: { gap: SPACE.xs },
  group: { gap: SPACE.sm },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  dayText: { flex: 1, textAlign: 'center' },
  labelBox: { gap: SPACE.xs, borderWidth: 1, borderRadius: RADII.card, padding: SPACE.sm },
  suggest: { gap: SPACE.xs },
  option: { minHeight: MIN_TOUCH, borderWidth: 1, borderRadius: RADII.card, paddingHorizontal: SPACE.lg, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: SPACE.xs },
});
