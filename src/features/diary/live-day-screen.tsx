import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Collapsible } from '@/components/collapsible';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import type { DiaryApi } from '@/data/diary';
import { addDays, isIsoDate, localDate } from '@/domain/dates';
import { clampViewDay, entriesWord, isFutureDay, lastPlanDay } from '@/domain/copy';
import { dayItems, type DayDish } from '@/domain/day-dish';
import { unverifiedKcal, type DayTotals, type DiaryEntry, type Sum } from '@/domain/diary';
import { MEAL_IDS, type MealId } from '@/domain/meals';
import { formatKcal, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { dateLabel, dateTiny } from '@/features/eat/day-label';
import { StatusTag } from '@/features/eat/status-tag';
import { Tag } from '@/components/tag';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { store } from '@/mock/store';
import { MIN_TOUCH, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { CopyPanel, type Copied } from './copy-panel';
import { DayGoals } from './day-goals';
import { dayWord, entryAmountText, useToday } from './describe';
import { useAccountApis } from '@/features/profile/account-context';
import { useRecipesApi } from '@/features/recipes/recipes-context';
import { DishRow } from './dish-row';
import { EntryEditor } from './entry-editor';
import { useLoad, useRefreshOnFocus } from './use-load';
import { WaterCard } from './water-card';

const valueText = (sum: Sum, unit: string, decimals: number) =>
  sum.sum === null ? lt.live.unknownSum : `${formatNumber(sum.sum, decimals)} ${unit}`;

function SumRow({ label, sum, unit, decimals = 1 }: { label: string; sum: Sum; unit: string; decimals?: number }) {
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text variant="strong">{label}</Text>
        {sum.known < sum.total ? (
          <Text variant="caption" tone="textMuted">
            {lt.live.knownOf(sum.known, sum.total)}
          </Text>
        ) : null}
      </View>
      <Text variant="strong">{valueText(sum, unit, decimals)}</Text>
    </View>
  );
}

function Totals({ totals, entries }: { totals: DayTotals; entries: DiaryEntry[] }) {
  const { colors } = useTheme();
  const unverified = unverifiedKcal(entries);
  const hasUnverified = unverified.kcal > 0 || unverified.unknown > 0;
  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.live.sumsTitle}
      </Text>
      <SumRow label={lt.day.calories} sum={totals.kcal} unit="kcal" decimals={0} />
      <SumRow label={lt.day.protein} sum={totals.protein} unit="g" />
      <SumRow label={lt.day.fat} sum={totals.fat} unit="g" />
      <SumRow label={lt.day.carbs} sum={totals.carbs} unit="g" />
      <View style={styles.oneLine}>
        <Ionicons name={hasUnverified ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={22} color={hasUnverified ? colors.warning : colors.primary} />
        <Text variant="strong" tone={hasUnverified ? 'warning' : 'primary'}>
          {hasUnverified
            ? [unverified.kcal > 0 ? lt.live.unverifiedLine(formatKcal(unverified.kcal)) : null, unverified.unknown > 0 ? lt.live.unverifiedUnknown(unverified.unknown) : null]
                .filter(Boolean)
                .join(' · ')
            : lt.day.allVerified}
        </Text>
      </View>
    </Card>
  );
}

/** Diena with real data: the entries of one day, sums with how much of the data is known, edit and delete with "Atšaukti". */
export function LiveDayScreen({ api }: { api: DiaryApi }) {
  const { colors } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ diena?: string; taisyti?: string }>();
  // Real today: read every 30 s and when the person comes back to the app.
  const today = useToday();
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
  const account = useAccountApis();
  const recipes = useRecipesApi();
  const loadTarget = useCallback(() => (account ? account.targets.forDay(date) : Promise.resolve(null)), [account, date]);
  const { state: target, reload: reloadTarget } = useLoad(loadTarget, date);
  // the day before: where "Kaip gruod. 19" takes its entries from (a failed load only hides those buttons)
  const prevDate = addDays(date, -1);
  const loadPrev = useCallback(() => api.day(prevDate), [api, prevDate]);
  const { state: prev, reload: reloadPrev } = useLoad(loadPrev, prevDate, { keepOnReload: true });
  const prevEntries = prev.kind === 'ready' ? prev.data.entries : [];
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
  const dateBar = (
    <>
      <View style={styles.dateBar}>
      <IconButton icon="chevron-back" label={lt.day.prev} onPress={() => goDay(addDays(date, -1))} />
      <View style={styles.dateMid}>
        <Text variant="strong" style={styles.dateText} accessibilityLiveRegion="polite">
          {dateLabel(date)}
        </Text>
        {isToday ? null : (
          <Button
            label={lt.day.today}
            variant="secondary"
            onPress={() => goDay(localDate(new Date()))}
          />
        )}
      </View>
      <IconButton icon="chevron-forward" label={lt.day.next} disabled={date >= lastPlanDay(today)} onPress={() => goDay(addDays(date, 1))} />
      </View>
      {future ? (
        <Card>
          <Tag label={lt.copy.futureBanner} icon="calendar-outline" tone="warning" />
          <Text variant="caption" tone="textMuted">
            {lt.copy.futureBannerHint}
          </Text>
        </Card>
      ) : (
        <>
          <Button label={lt.photo.button} icon="camera-outline" onPress={openPhoto} fullWidth />
          <Button label={lt.text.button} icon="create-outline" variant="secondary" onPress={openText} fullWidth />
        </>
      )}
    </>
  );

  if (state.kind !== 'ready') {
    return (
      <Screen title={lt.day.title}>
        {dateBar}
        {state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
        {state.kind === 'error' ? (
          <FoodsFailure
            reason={state.reason === 'conflict' ? 'failed' : state.reason}
            onRetry={reload}
            titles={{ offline: lt.foods.search.offlineTitle, auth: lt.foods.search.authTitle, failed: lt.live.loadFailedDay }}
          />
        ) : null}
      </Screen>
    );
  }

  const { entries, totals } = state.data;
  // the day's water goal: unknown while the target loads (no line yet), null when there is none (or it could not be read)
  const waterTarget = target.kind === 'loading' ? undefined : target.kind === 'ready' ? (target.data?.waterMl ?? null) : null;

  const renderEntry = (e: DiaryEntry) => (
    <View key={e.id} style={[styles.entry, { borderTopColor: colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: editing === e.id }}
        accessibilityLabel={`${lt.live.editEntry}: ${e.name}`}
        onPress={() => setEditing(editing === e.id ? null : e.id)}
        style={styles.entryMain}
      >
        <View style={styles.flex}>
          <Text variant="strong">{e.name}</Text>
          <Text variant="caption" tone="textMuted">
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
    const known = items.filter((e) => e.kcal !== null);
    const subtotal = known.reduce((a, e) => a + (e.kcal ?? 0), 0);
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
            {items.length > 0 ? (
              <Text variant="caption" tone="textMuted">
                {known.length === 0 ? lt.live.unknownSum : formatKcal(subtotal)}
                {known.length < items.length && known.length > 0 ? ` · ${lt.live.knownOf(known.length, items.length)}` : ''}
              </Text>
            ) : null}
          </View>
          {future ? null : <IconButton icon="add" label={`${lt.live.addToMeal}: ${lt.meals[meal]}`} onPress={() => openLog(meal)} filled />}
        </View>
        {!mealCopy && (prevMeal.length > 0 || items.length > 0) ? (
          <View style={styles.copyRow}>
            {prevMeal.length > 0 ? (
              <Button
                label={lt.copy.asDay(dateTiny(prevDate))}
                accessibilityLabel={lt.copy.asDayAria(dateTiny(prevDate), lt.meals[meal].toLowerCase())}
                variant="secondary"
                icon="copy-outline"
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

  return (
    <Screen title={lt.day.title}>
      {dateBar}

      <DayGoals target={target} totals={totals} entries={entries} onRetry={reloadTarget} />

      <WaterCard date={date} today={today} targetMl={waterTarget} />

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
                icon="copy-outline"
                onPress={() => setCopy({ kind: 'day', dir: 'from' })}
                fullWidth
              />
            ) : null}
          </Card>
          {copy?.kind === 'day' && copy.dir === 'from' ? copyPanel(prevEntries, 'day', 'from', null) : null}
          {/* the meals the day before had: each has its own "Kaip gruod. 15" */}
          {MEAL_IDS.filter((m) => prevEntries.some((e) => e.meal === m)).map(renderMeal)}
        </>
      ) : (
        <>
          <Totals totals={totals} entries={entries} />
          {copy?.kind === 'day' ? (
            copyPanel(copy.dir === 'from' ? prevEntries : entries, 'day', copy.dir, null)
          ) : (
            <View style={styles.copyRow}>
              <Button label={lt.copy.copyDay} accessibilityLabel={lt.copy.copyDay} variant="secondary" icon="copy-outline" onPress={() => setCopy({ kind: 'day', dir: 'to' })} fullWidth />
              {prevEntries.length > 0 ? (
                <Button label={lt.copy.wholeDayAsDay(dateTiny(prevDate))} accessibilityLabel={lt.copy.wholeDayAsDay(dateTiny(prevDate))} variant="secondary" icon="copy-outline" onPress={() => setCopy({ kind: 'day', dir: 'from' })} fullWidth />
              ) : null}
            </View>
          )}
          {MEAL_IDS.map(renderMeal)}
          <Collapsible title={lt.day.more}>
            <Text variant="caption" tone="textMuted">
              {lt.day.moreHint}
            </Text>
            <SumRow label={lt.day.fiber} sum={totals.fiber} unit="g" />
            <SumRow label={lt.day.sugar} sum={totals.sugar} unit="g" />
            <SumRow label={lt.day.satFat} sum={totals.satFat} unit="g" />
            <SumRow label={lt.day.salt} sum={totals.salt} unit="g" decimals={2} />
          </Collapsible>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  dateBar: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  dateMid: { flex: 1, alignItems: 'center', gap: SPACING.xs, minHeight: MIN_TOUCH, justifyContent: 'center' },
  dateText: { textAlign: 'center' },
  oneLine: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex: { flex: 1 },
  copyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  mealBlock: { gap: SPACING.sm },
  entry: { borderTopWidth: StyleSheet.hairlineWidth },
  entryMain: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.xs },
});
