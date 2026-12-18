import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Collapsible } from '@/components/collapsible';
import { ProgressBar } from '@/components/progress-bar';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { addDays, resolveDay } from '@/domain/dates';
import { MEAL_IDS, type MealId } from '@/domain/meals';
import { goalStatus, type KnownSum } from '@/domain/nutrition';
import { formatGrams, formatKcal, formatMl, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { dateLabel } from '@/features/eat/day-label';
import { DaySummary } from '@/features/eat/day-summary';
import { kcalStatement, proteinStatement } from '@/features/eat/goal-text';
import { MealSection } from '@/features/eat/meal-section';
import { dayTotals, TARGETS, type MockEntry } from '@/mock/day';
import { store, useStore } from '@/mock/store';
import { useDiaryApi } from '@/features/diary/diary-context';
import { LiveDayScreen } from '@/features/diary/live-day-screen';
import { SketchGate } from '@/sketch/sketch-gate';
import { useSketch } from '@/sketch/use-sketch';
import { MIN_TOUCH, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

function NutrientRow({ label, sum, unit }: { label: string; sum: KnownSum; unit: string }) {
  const value =
    sum.total === 0 ? `${formatNumber(0)} ${unit}` : sum.sum === null ? lt.common.unknown : `${formatNumber(sum.sum, 1)} ${unit}`;
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text variant="strong">{label}</Text>
        <Text variant="caption" tone="textMuted">
          {`${lt.day.known}: ${sum.known} ${lt.day.of} ${sum.total}`}
        </Text>
      </View>
      <Text variant="strong">{value}</Text>
    </View>
  );
}

/** Real diary when signed in to the live app; the fictional sketch in the sketch build. */
export default function DayScreen() {
  const api = useDiaryApi();
  return api ? <LiveDayScreen api={api} /> : <SketchDayScreen />;
}

function SketchDayScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const sketch = useSketch();
  const params = useLocalSearchParams<{ diena?: string }>();

  const today = useStore((s) => s.today);
  const date = resolveDay(params.diena, today);
  const isToday = date === today;
  const previous = addDays(date, -1);

  const stored = useStore((s) => s.entries[date]) ?? [];
  const previousEntries = useStore((s) => s.entries[previous]) ?? [];
  const water = useStore((s) => s.water[date]) ?? 0;
  const entries: MockEntry[] = sketch.state === 'empty' ? [] : stored;
  const totals = dayTotals(entries);

  // Sketch scenario "over": targets just below what was eaten, so the over/reached wording can be reviewed.
  const kcalTarget = sketch.scenario === 'over' ? Math.round(totals.kcal) - 120 : TARGETS.kcal;
  const proteinTarget = sketch.scenario === 'over' ? 60 : TARGETS.protein;
  const kcal = goalStatus(kcalTarget, totals.kcal);
  const protein = goalStatus(proteinTarget, totals.protein);

  const goDay = (iso: string) => router.setParams({ diena: iso === today ? undefined : iso });
  const dayParam = isToday ? {} : { diena: date };
  const openLog = (meal?: MealId) =>
    router.push({ pathname: '/irasyti', params: { ...(meal ? { valgis: meal } : {}), ...dayParam } });
  const openEntry = (e: MockEntry) => router.push({ pathname: `/produktas/${e.foodId}`, params: { irasas: e.id, ...dayParam } });

  const copyLabel = (meal: MealId) =>
    previousEntries.some((e) => e.meal === meal) ? (isToday ? lt.day.copyYesterday : lt.day.copyPrevious) : null;
  const copyMeal = (meal: MealId) => {
    const copies = store.addCopies(date, previousEntries.filter((e) => e.meal === meal));
    store.showNotice({
      text: `${lt.day.copied}: ${lt.meals[meal]}`,
      onUndo: () => store.removeMany(date, copies.map((c) => c.id)),
    });
  };
  const addWater = () => {
    store.addWater(date, 250);
    store.showNotice({ text: lt.day.waterAdded, onUndo: () => store.addWater(date, -250) });
  };

  const waterText = `${formatMl(water)} ${lt.day.of} ${formatMl(TARGETS.waterMl)}`;
  const unverified = totals.unverifiedKcal;

  return (
    <SketchGate title={lt.day.title} state={sketch.state} onRetry={sketch.clear}>
      <Screen title={lt.day.title} sampleData>
        {/* 1. Date, previous / next day, and a small "Today" only when looking at another day */}
        <View style={styles.dateBar}>
          <IconButton icon="chevron-back" label={lt.day.prev} onPress={() => goDay(previous)} />
          <View style={styles.dateMid}>
            <Text variant="strong" style={styles.dateText} accessibilityLiveRegion="polite">
              {dateLabel(date)}
            </Text>
            {isToday ? null : (
              <Button label={lt.day.today} variant="secondary" onPress={() => goDay(today)} />
            )}
          </View>
          <IconButton icon="chevron-forward" label={lt.day.next} disabled={isToday} onPress={() => goDay(addDays(date, 1))} />
        </View>

        {/* 2. kcal and protein side by side, fat and carbs below */}
        <DaySummary
          kcal={{
            title: lt.day.calories,
            statement: kcalStatement(kcal),
            detail: `${lt.day.eaten} ${formatNumber(totals.kcal)} ${lt.day.of} ${formatNumber(kcalTarget)}`,
            value: totals.kcal,
            max: kcalTarget,
            over: kcal.status === 'over',
          }}
          protein={{
            title: lt.day.protein,
            statement: proteinStatement(protein),
            detail: `${lt.day.eaten} ${formatNumber(totals.protein)} ${lt.day.of} ${formatGrams(proteinTarget)}`,
            value: totals.protein,
            max: proteinTarget,
            reached: protein.status !== 'left',
          }}
          minis={[
            {
              key: 'fat',
              title: lt.day.fat,
              text: `${formatNumber(totals.fat)} ${lt.day.of} ${formatGrams(TARGETS.fat)}`,
              value: totals.fat,
              max: TARGETS.fat,
              note: totals.fatKnown.known < totals.fatKnown.total ? `${lt.day.known}: ${totals.fatKnown.known} ${lt.day.of} ${totals.fatKnown.total}` : undefined,
            },
            {
              key: 'carbs',
              title: lt.day.carbs,
              text: `${formatNumber(totals.carbs)} ${lt.day.of} ${formatGrams(TARGETS.carbs)}`,
              value: totals.carbs,
              max: TARGETS.carbs,
              note: totals.carbsKnown.known < totals.carbsKnown.total ? `${lt.day.known}: ${totals.carbsKnown.known} ${lt.day.of} ${totals.carbsKnown.total}` : undefined,
            },
          ]}
        />

        {/* 3. Unverified kcal: one line, only when there are entries */}
        {entries.length > 0 ? (
          <View style={styles.oneLine}>
            <Ionicons
              name={unverified > 0 ? 'alert-circle-outline' : 'checkmark-circle-outline'}
              size={22}
              color={unverified > 0 ? colors.warning : colors.primary}
            />
            <Text variant="strong" tone={unverified > 0 ? 'warning' : 'primary'}>
              {unverified > 0 ? `${lt.day.unverified}: ${formatKcal(unverified)}` : lt.day.allVerified}
            </Text>
          </View>
        ) : null}

        {/* 4. Meals */}
        {entries.length === 0 ? (
          <Card>
            <ScreenState
              kind="empty"
              title={lt.day.emptyTitle}
              hint={lt.day.emptyHint}
              actionLabel={lt.day.emptyAction}
              onAction={() => openLog()}
            />
          </Card>
        ) : null}
        {MEAL_IDS.map((meal) => (
          <MealSection
            key={meal}
            meal={meal}
            entries={entries.filter((e) => e.meal === meal)}
            copyLabel={copyLabel(meal)}
            onAdd={() => openLog(meal)}
            onCopy={() => copyMeal(meal)}
            onOpenEntry={openEntry}
          />
        ))}

        {/* 5. Water */}
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.day.water}
          </Text>
          <View style={styles.row}>
            <Text variant="strong" style={styles.flex}>
              {waterText}
            </Text>
            <Button label="+250 ml" accessibilityLabel={lt.day.addWater} variant="secondary" onPress={addWater} />
          </View>
          <ProgressBar value={water} max={TARGETS.waterMl} label={lt.day.water} text={waterText} />
        </Card>

        {/* 6. Collapsed extra nutrients */}
        <Collapsible title={lt.day.more}>
          <Text variant="caption" tone="textMuted">
            {lt.day.moreHint}
          </Text>
          <NutrientRow label={lt.day.fiber} sum={totals.fiber} unit="g" />
          <NutrientRow label={lt.day.sugar} sum={totals.sugar} unit="g" />
          <NutrientRow label={lt.day.satFat} sum={totals.satFat} unit="g" />
          <NutrientRow label={lt.day.salt} sum={totals.salt} unit="g" />
        </Collapsible>
      </Screen>
    </SketchGate>
  );
}

const styles = StyleSheet.create({
  dateBar: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  dateMid: { flex: 1, alignItems: 'center', gap: SPACING.xs, minHeight: MIN_TOUCH, justifyContent: 'center' },
  dateText: { textAlign: 'center' },
  oneLine: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex: { flex: 1 },
});
