import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Collapsible } from '@/components/collapsible';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import type { DayApi } from '@/data/diary';
import type { MeasurementsApi } from '@/data/measurements';
import type { TargetsApi } from '@/data/targets';
import { addDays, isIsoDate, localDate } from '@/domain/dates';
import { clampViewDay, entriesWord, isFutureDay, lastPlanDay } from '@/domain/copy';
import { dayItems, type DayDish } from '@/domain/day-dish';
import type { DiaryEntry } from '@/domain/diary';
import { MEAL_IDS, type MealId } from '@/domain/meals';
import { formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { dateLabel, dateLabelShort, dateTiny } from '@/features/eat/day-label';
import { StatusTag } from '@/features/eat/status-tag';
import { Tag } from '@/components/tag';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { store } from '@/mock/store';
import { SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';
import { DayHeaderRings } from '@/features/day-header/day-header-rings';
import { dayHeaderData } from '@/features/day-header/day-header-data';
import { CopyPanel, type Copied } from './copy-panel';
import { DayDetails } from './day-details';
import { DayTargetNotice } from './day-goals';
import { SumRow } from './day-sums';
import { SwipeSurface } from './swipe-surface';
import { dayWord, entryAmountText } from './describe';
import { useRecipesApi } from '@/features/recipes/recipes-context';
import { DishRow } from './dish-row';
import { EntryEditor } from './entry-editor';
import { useLoad, useRefreshOnFocus } from './use-load';
import { DayTiles } from './day-tiles';
import { DayCardsSheet } from './day-cards-sheet';
import { useDayCards } from './day-cards-store';
import { isCardHidden } from '@/domain/day-cards';
import { MealSums } from './meal-sums';

type Props = {
  api: DayApi;
  /** Today: the real one (read every 30 s) in the app, the sketch memory's in the sketch build. */
  today: string;
  /** The day's goal, or null when there is no source for goals. */
  targets: TargetsApi | null;
  /** Water and weight records, or null when there is no source (then the two tiles are not shown). */
  measurements: MeasurementsApi | null;
};

/**
 * THE Day screen. The app feeds it real data from the database; the sketch build ("BANDYMŲ APLINKA") feeds the very same screen
 * with example data (src/mock/sketch-sources.ts). Entries of one day in meals with sums and how much of the data is known,
 * edit and delete with "Atšaukti", the compact header, the water and weight tiles.
 */
export function DayView({ api, today, targets, measurements }: Props) {
  const tok = useTokens();
  const router = useRouter();
  const params = useLocalSearchParams<{ diena?: string; taisyti?: string }>();
  const [editing, setEditingState] = useState<string | null>(typeof params.taisyti === 'string' ? params.taisyti : null);
  // The person is looking at "today" without a chosen day: after midnight the new day is shown, unless an entry is being
  // corrected: then the day stays where it was (so the correction goes to the entry in front of them) and "Šiandien" appears.
  const [pinned, setPinned] = useState<string | null>(null);
  // a day up to a year ahead may be looked at (a plan made by copying); anything else falls back to today
  const followed = isIsoDate(params.diena) ? clampViewDay(params.diena, today) : today;
  const date = params.diena ? followed : (pinned ?? today);
  const isToday = date === today;
  const future = isFutureDay(date, today);
  const setEditing = (id: string | null) => {
    setEditingState(id);
    setPinned(id === null ? null : date);
  };

  const load = useCallback(() => api.day(date), [api, date]);
  const { state, reload } = useLoad(load, date);
  // the target that applies on this day (a target set later does not change earlier days)
  const recipes = useRecipesApi();
  const loadTarget = useCallback(() => (targets ? targets.forDay(date) : Promise.resolve(null)), [targets, date]);
  const { state: target, reload: reloadTarget } = useLoad(loadTarget, date);
  // the day before: where "Kaip gruod. 19" takes its entries from (a failed load only hides those buttons)
  const prevDate = addDays(date, -1);
  const loadPrev = useCallback(() => api.day(prevDate), [api, prevDate]);
  const { state: prev, reload: reloadPrev } = useLoad(loadPrev, prevDate, { keepOnReload: true });
  const prevEntries = prev.kind === 'ready' ? prev.data.entries : [];
  const [details, setDetails] = useState(false);
  // which optional cards are shown and in what order: kept on this device ("Tvarkyti korteles")
  const dayCards = useDayCards();
  const [managing, setManaging] = useState(false);
  const [copy, setCopy] = useState<{ kind: 'meal' | 'day'; dir: 'from' | 'to'; meal?: MealId } | null>(null);
  const reloadAll = useCallback(() => {
    reload();
    reloadTarget();
    reloadPrev();
  }, [reload, reloadTarget, reloadPrev]);
  useRefreshOnFocus(reloadAll);

  const goDay = (iso: string) => {
    setEditing(null);
    setCopy(null);
    router.setParams({ diena: iso === today ? undefined : iso, taisyti: undefined });
  };
  const dayParam = isToday ? {} : { diena: date };
  const openLog = (meal?: MealId) => router.push({ pathname: '/irasyti', params: { ...(meal ? { valgis: meal } : {}), ...dayParam } });

  const removed = (entry: DiaryEntry) => {
    setEditing(null);
    reload();
    store.showNotice({
      text: lt.live.removed(entry.name),
      onUndo: () => {
        api.setDeleted(entry.id, false).then(
          () => {
            reload();
            store.showNotice({ text: lt.live.restored(entry.name) });
          },
          () => store.showNotice({ text: lt.live.undoFailed }),
        );
      },
    });
  };

  // a whole dish was deleted with one request: one "Atšaukti" brings back exactly those parts
  const removedDish = (item: DayDish, result: { count: number; deletedAt: string }) => {
    setEditing(null);
    reload();
    store.showNotice({
      text: lt.dish.dayRemoved(item.name, result.count),
      onUndo: () => {
        api.restoreDish({ dishId: item.dishId, localDate: item.localDate, meal: item.meal }, result.deletedAt).then(
          () => {
            reload();
            store.showNotice({ text: lt.dish.dayRestored(item.name) });
          },
          () => store.showNotice({ text: lt.live.undoFailed }),
        );
      },
    });
  };

  const copied = ({ batchId, count, target }: Copied) => {
    setCopy(null);
    reloadAll();
    const where = `${dayWord(target.date, today)}${target.meal ? `, ${lt.meals[target.meal].toLowerCase()}` : ''}`;
    store.showNotice({
      text: lt.copy.done(count, entriesWord(count), where),
      onUndo: () => {
        api.deleteBatch(batchId).then(
          () => {
            reloadAll();
            store.showNotice({ text: lt.copy.undone });
          },
          () => store.showNotice({ text: lt.copy.undoFailed, warning: true }),
        );
      },
    });
  };
  const copyPanel = (sources: DiaryEntry[], kind: 'meal' | 'day', dir: 'from' | 'to', meal: MealId | null) => {
    const title =
      kind === 'meal'
        ? dir === 'from'
          ? lt.copy.titleMealFrom(dateTiny(prevDate), lt.meals[meal as MealId].toLowerCase())
          : lt.copy.titleMealTo(lt.meals[meal as MealId].toLowerCase())
        : dir === 'from'
        ? lt.copy.titleDayFrom(dateTiny(prevDate))
        : lt.copy.titleDayTo;
    const to = date < today ? today : addDays(date, 1);
    return (
      <CopyPanel
        key={`${kind}-${dir}-${meal ?? 'all'}-${date}`}
        api={api}
        today={today}
        sources={sources}
        title={title}
        initial={dir === 'from' ? { date, meal } : { date: to, meal }}
        choose={dir === 'to'}
        onClose={() => setCopy(null)}
        onStale={reloadAll}
        onCopied={copied}
      />
    );
  };

  const openPhoto = () => router.push({ pathname: '/foto', params: dayParam });
  const openText = () => router.push({ pathname: '/tekstas', params: dayParam });
  const dateRow = (
    <View style={styles.dateWrap}>
      <View style={styles.dateBar}>
        <IconButton icon="atgal" label={lt.day.prev} onPress={() => goDay(addDays(date, -1))} />
        <View style={styles.dateMid}>
          <Text variant="bodyStrong" numberOfLines={1} style={styles.dateText} accessibilityLiveRegion="polite" accessibilityLabel={dateLabel(date)}>
            {isToday ? dateLabel(date) : dateLabelShort(date)}
          </Text>
        </View>
        <IconButton icon="pirmyn" label={lt.day.next} disabled={date >= lastPlanDay(today)} onPress={() => goDay(addDays(date, 1))} />
      </View>
      {isToday ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel={lt.day.today} onPress={() => goDay(localDate(new Date()))} style={styles.todayHit} testID="day-today">
          <View style={[styles.todayPill, { borderColor: tok.color.lineStrong, backgroundColor: tok.color.surface }]}>
            <Text variant="smallStrong">{lt.day.today}</Text>
          </View>
        </Pressable>
      )}
    </View>
  );
  const actions = future ? (
    <Card>
      <Tag label={lt.copy.futureBanner} icon="diena" />
      <Text variant="small" tone="textMuted">
        {lt.copy.futureBannerHint}
      </Text>
    </Card>
  ) : (
    <>
      <Button label={lt.photo.button} icon="nuotrauka" onPress={openPhoto} fullWidth />
      <Button label={lt.text.button} icon="taisyti" variant="secondary" onPress={openText} fullWidth />
    </>
  );
  // Swiping sideways changes the day: right = the day before, left = the day after, never beyond today. Not while something is open.
  const swipeable = !details && editing === null && copy === null;
  const onSwipe = (dir: 'prev' | 'next') => {
    if (dir === 'prev') goDay(addDays(date, -1));
    else if (date < today) goDay(addDays(date, 1));
  };
  const swipe = (content: ReactNode) => (
    <SwipeSurface enabled={swipeable} onSwipe={onSwipe}>
      {content}
    </SwipeSurface>
  );

  if (state.kind !== 'ready') {
    return swipe(
      <Screen title={lt.day.title}>
        {dateRow}
        {actions}
        {state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
        {state.kind === 'error' ? (
          <FoodsFailure
            reason={state.reason === 'conflict' ? 'failed' : state.reason}
            onRetry={reload}
            titles={{ offline: lt.foods.search.offlineTitle, auth: lt.foods.search.authTitle, failed: lt.live.loadFailedDay }}
          />
        ) : null}
      </Screen>,
    );
  }

  const { entries, totals } = state.data;
  // the day's water goal: unknown while the target loads (no line yet), null when there is none (or it could not be read)
  const waterTarget = target.kind === 'loading' ? undefined : target.kind === 'ready' ? (target.data?.waterMl ?? null) : null;

  /**
   * The optional cards under the meals, in the person's order (default: water and weight, more nutrients, day copy). Water and weight that follow
   * each other share one row of tiles; one alone is a full-width tile. Hidden cards are not drawn. `copyDay` / `more` are null where the Day has none.
   */
  const optionalCards = (nodes: { copyDay: ReactNode; more: ReactNode }) => {
    const out: ReactNode[] = [];
    let run: ('water' | 'weight')[] = [];
    const flush = () => {
      if (run.length > 0 && measurements) out.push(<DayTiles key={`tiles-${run.join('-')}`} measurements={measurements} date={date} today={today} targetMl={waterTarget} parts={run} />);
      run = [];
    };
    for (const id of dayCards.cards.order) {
      if (isCardHidden(dayCards.cards, id)) continue;
      if (id === 'water' || id === 'weight') {
        run.push(id);
        continue;
      }
      const node = nodes[id];
      if (node === null) continue;
      flush();
      out.push(<View key={id}>{node}</View>);
    }
    flush();
    return out;
  };

  const renderEntry = (e: DiaryEntry) => (
    <View key={e.id} style={[styles.entry, { borderTopColor: tok.color.line }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: editing === e.id }}
        accessibilityLabel={`${lt.live.editEntry}: ${e.name}`}
        onPress={() => setEditing(editing === e.id ? null : e.id)}
        style={styles.entryMain}
      >
        <View style={styles.flex}>
          <Text variant="bodyStrong" lines={2}>{e.name}</Text>
          <Text variant="small" tone="textMuted">
            {`${entryAmountText(e)} · ${e.kcal === null ? `${lt.day.calories}: ${lt.live.unknownSum}` : formatKcal(e.kcal)}`}
          </Text>
        </View>
        <StatusTag status={e.confidence} />
      </Pressable>
      {editing === e.id ? (
        <EntryEditor
          api={api}
          entry={e}
          onClose={() => setEditing(null)}
          onChanged={() => {
            setEditing(null);
            reload();
            store.showNotice({ text: lt.live.saved });
          }}
          onDeleted={removed}
        />
      ) : null}
    </View>
  );

  const renderMeal = (meal: MealId) => {
    const items = entries.filter((e) => e.meal === meal);
    const prevMeal = prevEntries.filter((e) => e.meal === meal);
    const mealCopy = copy?.kind === 'meal' && copy.meal === meal ? copy : null;
    return (
      <View key={meal} style={styles.mealBlock}>
      <Card>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text variant="h2" role="heading" aria-level={2}>
              {lt.meals[meal]}
            </Text>
            <MealSums items={items} />
          </View>
          {future ? null : <IconButton icon="irasyti" label={`${lt.live.addToMeal}: ${lt.meals[meal]}`} onPress={() => openLog(meal)} variant="filled" />}
        </View>
        {!mealCopy && (prevMeal.length > 0 || items.length > 0) ? (
          <View style={styles.copyRow}>
            {prevMeal.length > 0 ? (
              <Button
                label={lt.copy.asDay(dateTiny(prevDate))}
                accessibilityLabel={lt.copy.asDayAria(dateTiny(prevDate), lt.meals[meal].toLowerCase())}
                variant="secondary"
                icon="kopijuoti"
                onPress={() => setCopy({ kind: 'meal', dir: 'from', meal })}
              />
            ) : null}
            {items.length > 0 ? (
              <Button
                label={lt.copy.copyTo}
                accessibilityLabel={lt.copy.copyToAria(lt.meals[meal].toLowerCase())}
                variant="secondary"
                onPress={() => setCopy({ kind: 'meal', dir: 'to', meal })}
              />
            ) : null}
          </View>
        ) : null}
        {items.length === 0 ? <Text tone="textMuted">{lt.live.mealEmpty}</Text> : null}
        {dayItems(items).map((it) =>
          it.kind === 'entry' ? (
            renderEntry(it.entry)
          ) : (
            <DishRow key={it.key} item={it} api={api} recipes={recipes} onDeleted={removedDish}>
              {it.entries.map(renderEntry)}
            </DishRow>
          ),
        )}
      </Card>
      {mealCopy ? copyPanel(mealCopy.dir === 'from' ? prevMeal : items, 'meal', mealCopy.dir, meal) : null}
      </View>
    );
  };

  const activeTarget = target.kind === 'ready' ? target.data : null;

  return swipe(
    <Screen title={lt.day.title}>
      {dateRow}

      {target.kind === 'loading' ? (
        <ScreenState kind="loading" />
      ) : (
        <>
          <DayHeaderRings data={dayHeaderData(totals, activeTarget)} onPressMetric={() => setDetails(true)} testID="day-header" />
          <DayTargetNotice target={target} onRetry={reloadTarget} />
        </>
      )}

      {actions}

      {/* the meals come right after the header and the log buttons: the entries are the point of the screen (the copy buttons and the water and weight tiles follow) */}
      {entries.length === 0 ? (
        <>
          <Card>
            {future ? (
              <ScreenState kind="empty" title={lt.copy.emptyFutureTitle} hint={lt.copy.emptyFutureHint} />
            ) : (
              <ScreenState kind="empty" title={lt.live.emptyDayTitle} hint={lt.live.emptyDayHint} actionLabel={lt.live.emptyDayAction} onAction={() => openLog()} />
            )}
            {prevEntries.length > 0 && !(copy?.kind === 'day' && copy.dir === 'from') ? (
              <Button
                label={lt.copy.wholeDayAsDay(dateTiny(prevDate))}
                accessibilityLabel={lt.copy.wholeDayAsDay(dateTiny(prevDate))}
                variant="secondary"
                icon="kopijuoti"
                onPress={() => setCopy({ kind: 'day', dir: 'from' })}
                fullWidth
              />
            ) : null}
          </Card>
          {copy?.kind === 'day' && copy.dir === 'from' ? copyPanel(prevEntries, 'day', 'from', null) : null}
          {/* the meals the day before had: each has its own "Kaip gruod. 15" */}
          {MEAL_IDS.filter((m) => prevEntries.some((e) => e.meal === m)).map(renderMeal)}
          {optionalCards({ copyDay: null, more: null })}
        </>
      ) : (
        <>
          {MEAL_IDS.map(renderMeal)}
          {optionalCards({
            copyDay:
              copy?.kind === 'day' ? (
                copyPanel(copy.dir === 'from' ? prevEntries : entries, 'day', copy.dir, null)
              ) : (
                <View style={styles.copyRow}>
                  <Button label={lt.copy.copyDay} accessibilityLabel={lt.copy.copyDay} variant="secondary" icon="kopijuoti" onPress={() => setCopy({ kind: 'day', dir: 'to' })} fullWidth />
                  {prevEntries.length > 0 ? (
                    <Button label={lt.copy.wholeDayAsDay(dateTiny(prevDate))} accessibilityLabel={lt.copy.wholeDayAsDay(dateTiny(prevDate))} variant="secondary" icon="kopijuoti" onPress={() => setCopy({ kind: 'day', dir: 'from' })} fullWidth />
                  ) : null}
                </View>
              ),
            more: (
              <Collapsible title={lt.day.more}>
                <Text variant="small" tone="textMuted">
                  {lt.day.moreHint}
                </Text>
                <SumRow label={lt.day.fiber} sum={totals.fiber} unit="g" />
                <SumRow label={lt.day.sugar} sum={totals.sugar} unit="g" />
                <SumRow label={lt.day.satFat} sum={totals.satFat} unit="g" />
                <SumRow label={lt.day.salt} sum={totals.salt} unit="g" decimals={2} />
              </Collapsible>
            ),
          })}
        </>
      )}
      <Button label={lt.dayCards.manage} icon="tvarkyti" variant="secondary" onPress={() => setManaging(true)} fullWidth />
      <DayCardsSheet visible={managing} onClose={() => setManaging(false)} cards={dayCards.cards} onMove={dayCards.move} onToggle={dayCards.toggle} onReset={dayCards.reset} />
      <DayDetails visible={details} onClose={() => setDetails(false)} target={activeTarget} totals={totals} entries={entries} />
    </Screen>,
  );
}

const styles = StyleSheet.create({
  dateWrap: { alignItems: 'center', gap: SPACE.xs },
  dateBar: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, alignSelf: 'stretch' },
  todayHit: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  todayPill: { minHeight: 28, paddingHorizontal: SPACE.md, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dateMid: { flex: 1, alignItems: 'center', minHeight: MIN_TOUCH, justifyContent: 'center' },
  dateText: { textAlign: 'center' },
  oneLine: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  flex: { flex: 1 },
  copyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  mealBlock: { gap: SPACE.sm },
  entry: { borderTopWidth: StyleSheet.hairlineWidth },
  entryMain: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingVertical: SPACE.xs },
});
