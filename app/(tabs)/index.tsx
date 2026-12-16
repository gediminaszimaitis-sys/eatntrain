import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { Collapsible } from '@/components/collapsible';
import { ProgressBar } from '@/components/progress-bar';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Snackbar, type SnackbarMessage } from '@/components/snackbar';
import { Text } from '@/components/text';
import { addDays, dayOfMonth, localDate, monthIndex, weekdayIndex } from '@/domain/dates';
import { MEAL_IDS, type MealId } from '@/domain/meals';
import { goalStatus, type KnownSum } from '@/domain/nutrition';
import { formatGrams, formatKcal, formatMl, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { GoalCard } from '@/features/eat/goal-card';
import { kcalStatement, proteinStatement } from '@/features/eat/goal-text';
import { MealSection } from '@/features/eat/meal-section';
import { dayTotals, newEntryId, TARGETS, todayEntries, yesterdayEntries, type MockEntry } from '@/mock/day';
import { SketchGate } from '@/sketch/sketch-gate';
import { useSketch } from '@/sketch/use-sketch';
import { SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

function dateLabel(iso: string): string {
  const w = lt.weekdays[weekdayIndex(iso)];
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}, ${lt.monthsGenitive[monthIndex(iso)]} ${dayOfMonth(iso)} d.`;
}

function NutrientRow({ label, sum, unit }: { label: string; sum: KnownSum; unit: string }) {
  const value =
    sum.total === 0 ? `${formatNumber(0)} ${unit}` : sum.sum === null ? lt.common.unknown : `${formatNumber(sum.sum, 1)} ${unit}`;
  return (
    <View style={styles.nutrient}>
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

export default function DayScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const sketch = useSketch();

  const today = useMemo(() => localDate(new Date()), []);
  const [offset, setOffset] = useState(0);
  const [todayList, setTodayList] = useState<MockEntry[]>(todayEntries);
  const [water, setWater] = useState(750);
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);
  const dismiss = useCallback(() => setSnack(null), []);
  const yesterday = useMemo(() => yesterdayEntries(), []);

  const date = addDays(today, offset);
  const isToday = offset === 0;
  const forcedEmpty = sketch.state === 'empty';
  const entries: MockEntry[] = forcedEmpty ? [] : isToday ? todayList : offset === -1 ? yesterday : [];
  const totals = dayTotals(entries);

  // Sketch scenario "over": targets just below what was eaten, so the over/reached wording can be reviewed.
  const kcalTarget = sketch.scenario === 'over' ? Math.round(totals.kcal) - 120 : TARGETS.kcal;
  const proteinTarget = sketch.scenario === 'over' ? 60 : TARGETS.protein;
  const kcal = goalStatus(kcalTarget, totals.kcal);
  const protein = goalStatus(proteinTarget, totals.protein);

  const byMeal = (meal: MealId) => entries.filter((e) => e.meal === meal);
  const copyYesterday = (meal: MealId) => {
    const copies = yesterday.filter((e) => e.meal === meal).map((e) => ({ ...e, id: newEntryId() }));
    setTodayList((l) => [...l, ...copies]);
    setSnack({
      text: `${lt.day.copied}: ${lt.meals[meal]}`,
      onUndo: () => setTodayList((l) => l.filter((e) => !copies.some((c) => c.id === e.id))),
    });
  };
  const addWater = () => {
    setWater((w) => w + 250);
    setSnack({ text: lt.day.waterAdded, onUndo: () => setWater((w) => w - 250) });
  };
  const openLog = (meal?: MealId) =>
    router.push(meal ? { pathname: '/irasyti', params: { valgis: meal } } : '/irasyti');

  return (
    <SketchGate title={lt.day.title} state={sketch.state} onRetry={sketch.clear}>
      <Screen title={lt.day.title} overlay={<Snackbar message={snack} onDismiss={dismiss} />}>
        {/* 1. Date with previous / next day and "Today" */}
        <View style={styles.dateBar}>
          <IconButton icon="chevron-back" label={lt.day.prev} onPress={() => setOffset((o) => o - 1)} />
          <Text variant="strong" style={styles.dateText} accessibilityLiveRegion="polite">
            {dateLabel(date)}
          </Text>
          <IconButton icon="chevron-forward" label={lt.day.next} disabled={isToday} onPress={() => setOffset((o) => o + 1)} />
        </View>
        <Button label={lt.day.today} variant="secondary" disabled={isToday} onPress={() => setOffset(0)} fullWidth />

        {/* 2. Remaining kcal and protein */}
        <GoalCard
          title={lt.day.calories}
          statement={kcalStatement(kcal)}
          detail={`${lt.day.eaten} ${formatNumber(totals.kcal)} ${lt.day.of} ${formatKcal(kcalTarget)}`}
          value={totals.kcal}
          max={kcalTarget}
          over={kcal.status === 'over'}
        />
        <GoalCard
          title={lt.day.protein}
          statement={proteinStatement(protein)}
          detail={`${lt.day.eaten} ${formatNumber(totals.protein)} ${lt.day.of} ${formatGrams(proteinTarget)}`}
          value={totals.protein}
          max={proteinTarget}
          reached={protein.status !== 'left'}
        />

        {/* 3. Fat and carbohydrates */}
        <View style={styles.pair}>
          {(
            [
              { key: 'fat', title: lt.day.fat, value: totals.fat, target: TARGETS.fat, known: totals.fatKnown },
              { key: 'carbs', title: lt.day.carbs, value: totals.carbs, target: TARGETS.carbs, known: totals.carbsKnown },
            ] as const
          ).map((m) => (
            <Card key={m.key} style={styles.half}>
              <Text variant="captionStrong" tone="textMuted">
                {m.title}
              </Text>
              <Text variant="h2">{formatGrams(m.value)}</Text>
              <ProgressBar value={m.value} max={m.target} label={m.title} text={`${formatGrams(m.value)} ${lt.day.of} ${formatGrams(m.target)}`} />
              <Text variant="caption" tone="textMuted">{`${lt.day.of} ${formatGrams(m.target)}`}</Text>
              {m.known.known < m.known.total ? (
                <Text variant="caption" tone="warning">
                  {`${lt.day.known}: ${m.known.known} ${lt.day.of} ${m.known.total}`}
                </Text>
              ) : null}
            </Card>
          ))}
        </View>

        {/* 4. Unverified kcal */}
        <Card>
          <View style={styles.row}>
            <Ionicons
              name={totals.unverifiedKcal > 0 ? 'alert-circle-outline' : 'checkmark-circle-outline'}
              size={24}
              color={totals.unverifiedKcal > 0 ? colors.warning : colors.primary}
            />
            <Text variant="strong" tone={totals.unverifiedKcal > 0 ? 'warning' : 'primary'} style={styles.flex}>
              {totals.unverifiedKcal > 0
                ? `${lt.day.unverified}: ${formatKcal(totals.unverifiedKcal)}`
                : lt.day.allVerified}
            </Text>
          </View>
          {totals.unverifiedKcal > 0 ? (
            <Text variant="caption" tone="textMuted">
              {lt.day.unverifiedHint}
            </Text>
          ) : null}
        </Card>

        {/* 5. Meals */}
        <Text variant="h2" role="heading" aria-level={2}>
          {lt.day.meals}
        </Text>
        {entries.length === 0 ? (
          <Card>
            <ScreenState
              kind="empty"
              title={lt.day.emptyTitle}
              hint={lt.day.emptyHint}
              actionLabel={isToday ? lt.day.emptyAction : undefined}
              onAction={isToday ? () => openLog() : undefined}
            />
          </Card>
        ) : null}
        {MEAL_IDS.map((meal) => (
          <MealSection
            key={meal}
            meal={meal}
            entries={byMeal(meal)}
            editable={isToday}
            canCopyYesterday={yesterday.some((e) => e.meal === meal)}
            onAdd={() => openLog(meal)}
            onCopyYesterday={() => copyYesterday(meal)}
          />
        ))}

        {/* 6. Water */}
        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.day.water}
          </Text>
          <View style={styles.row}>
            <Text variant="strong" style={styles.flex}>
              {`${formatMl(water)} ${lt.day.of} ${formatMl(TARGETS.waterMl)}`}
            </Text>
            {isToday ? <Button label="+250 ml" accessibilityLabel={lt.day.addWater} variant="secondary" onPress={addWater} /> : null}
          </View>
          <ProgressBar value={water} max={TARGETS.waterMl} label={lt.day.water} text={`${formatMl(water)} ${lt.day.of} ${formatMl(TARGETS.waterMl)}`} />
        </Card>

        {/* 7. Collapsed extra nutrients */}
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
  dateText: { flex: 1, textAlign: 'center' },
  pair: { flexDirection: 'row', gap: SPACING.sm },
  half: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex: { flex: 1 },
  nutrient: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
});
