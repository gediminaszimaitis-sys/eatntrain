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
import { addDays, localDate, resolveDay } from '@/domain/dates';
import { unverifiedKcal, type DayTotals, type DiaryEntry, type Sum } from '@/domain/diary';
import { MEAL_IDS, type MealId } from '@/domain/meals';
import { formatKcal, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { dateLabel } from '@/features/eat/day-label';
import { StatusTag } from '@/features/eat/status-tag';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { store } from '@/mock/store';
import { MIN_TOUCH, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';
import { DayGoals } from './day-goals';
import { entryAmountText, useToday } from './describe';
import { useAccountApis } from '@/features/profile/account-context';
import { EntryEditor } from './entry-editor';
import { useLoad, useRefreshOnFocus } from './use-load';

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
  const followed = resolveDay(params.diena, today);
  const date = params.diena ? followed : (pinned ?? today);
  const isToday = date === today;
  const setEditing = (id: string | null) => {
    setEditingState(id);
    setPinned(id === null ? null : date);
  };

  const load = useCallback(() => api.day(date), [api, date]);
  const { state, reload } = useLoad(load, date);
  // the target that applies on this day (a target set later does not change earlier days)
  const account = useAccountApis();
  const loadTarget = useCallback(() => (account ? account.targets.forDay(date) : Promise.resolve(null)), [account, date]);
  const { state: target, reload: reloadTarget } = useLoad(loadTarget, date);
  const reloadAll = useCallback(() => {
    reload();
    reloadTarget();
  }, [reload, reloadTarget]);
  useRefreshOnFocus(reloadAll);

  const goDay = (iso: string) => {
    setEditing(null);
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

  const openPhoto = () => router.push({ pathname: '/foto', params: dayParam });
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
      <IconButton icon="chevron-forward" label={lt.day.next} disabled={date >= today} onPress={() => goDay(addDays(date, 1))} />
      </View>
      <Button label={lt.photo.button} icon="camera-outline" onPress={openPhoto} fullWidth />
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
  return (
    <Screen title={lt.day.title}>
      {dateBar}

      <DayGoals target={target} totals={totals} entries={entries} onRetry={reloadTarget} />

      {entries.length === 0 ? (
        <Card>
          <ScreenState kind="empty" title={lt.live.emptyDayTitle} hint={lt.live.emptyDayHint} actionLabel={lt.live.emptyDayAction} onAction={() => openLog()} />
        </Card>
      ) : (
        <>
          <Totals totals={totals} entries={entries} />
          {MEAL_IDS.map((meal) => {
            const items = entries.filter((e) => e.meal === meal);
            const known = items.filter((e) => e.kcal !== null);
            const subtotal = known.reduce((a, e) => a + (e.kcal ?? 0), 0);
            return (
              <Card key={meal}>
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
                  <IconButton icon="add" label={`${lt.live.addToMeal}: ${lt.meals[meal]}`} onPress={() => openLog(meal)} filled />
                </View>
                {items.length === 0 ? <Text tone="textMuted">{lt.live.mealEmpty}</Text> : null}
                {items.map((e) => (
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
                ))}
              </Card>
            );
          })}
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
  entry: { borderTopWidth: StyleSheet.hairlineWidth },
  entryMain: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.xs },
});
