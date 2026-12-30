import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { LogCloseButton } from '@/components/log-close-button';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { SegmentedControl } from '@/components/segmented-control';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { localHour, resolveDay } from '@/domain/dates';
import { defaultMealForHour, isMealId, type MealId } from '@/domain/meals';
import { scalePer100g } from '@/domain/nutrition';
import { matchesQuery } from '@/domain/search';
import { formatGrams, formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { DayBanner } from '@/features/eat/day-banner';
import { SampleDataBanner } from '@/features/env/sample-data-banner';
import { FoodRow } from '@/features/eat/food-row';
import { MealPicker } from '@/features/eat/meal-picker';
import { FOODS, FREQUENT_IDS, getFood, RECENT_IDS, type MockFood } from '@/mock/foods';
import { store, useStore } from '@/mock/store';
import { useDiaryApi } from '@/features/diary/diary-context';
import { LiveLogScreen } from '@/features/diary/live-log-screen';
import { useFoodsApi } from '@/features/foods/foods-context';
import { SketchGate } from '@/sketch/sketch-gate';
import { useSketch } from '@/sketch/use-sketch';
import { RADII, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

type Mode = 'frequent' | 'recent' | 'code' | 'paste';
const MODES = [
  { value: 'frequent', label: lt.log.tabs.frequent },
  { value: 'recent', label: lt.log.tabs.recent },
  { value: 'code', label: lt.log.tabs.code },
  { value: 'paste', label: lt.log.tabs.paste },
] as const;

const usualKcal = (f: MockFood) => Math.round(scalePer100g(f.per100.kcal, f.usualGrams) ?? 0);
const byIds = (ids: string[]) => ids.map((id) => getFood(id)!);

/** Real search and foods when signed in to the live app; the fictional sketch in the sketch build. */
export default function LogScreen() {
  const diary = useDiaryApi();
  const foods = useFoodsApi();
  return diary && foods ? <LiveLogScreen foods={foods} diary={diary} /> : <SketchLogScreen />;
}

function SketchLogScreen() {
  const tok = useTokens();
  const router = useRouter();
  const sketch = useSketch();
  const { valgis, diena } = useLocalSearchParams<{ valgis?: string; diena?: string }>();

  const today = useStore((s) => s.today);
  const day = resolveDay(diena, today);

  // Meal from the link (e.g. the "+" on Diena), else by time of day; a manual choice wins until the link changes.
  const visit = useStore((s) => s.logVisit);
  const [picked, setPicked] = useState<{ forParam: string | undefined; visit: number; meal: MealId } | null>(null);
  const meal: MealId =
    picked && picked.forParam === valgis && picked.visit === visit
      ? picked.meal
      : isMealId(valgis)
        ? valgis
        : defaultMealForHour(localHour(new Date()));
  const [mealOpen, setMealOpen] = useState(false);

  const [mode, setMode] = useState<Mode>('frequent');
  const [query, setQuery] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | undefined>();
  const [codeResult, setCodeResult] = useState<MockFood | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [pasteReviewed, setPasteReviewed] = useState(false);

  const list = useMemo(() => {
    const base = query.trim() ? FOODS : byIds(mode === 'recent' ? RECENT_IDS : FREQUENT_IDS);
    return query.trim() ? base.filter((f) => matchesQuery(f.name, query)) : base;
  }, [mode, query]);
  const shown = sketch.state === 'empty' ? [] : list;

  /** Logs the usual amount to the chosen day and meal; it shows up on Diena at once. "Atšaukti" removes it. */
  const log = (food: MockFood) => {
    const entry = store.addEntry(day, { meal, foodId: food.id, grams: food.usualGrams, status: food.status });
    store.showNotice({
      text: `${lt.log.logged}: ${food.name}, ${formatGrams(food.usualGrams)} → ${lt.meals[meal]}`,
      onUndo: () => store.removeMany(day, [entry.id]),
    });
  };
  const open = (food: MockFood) =>
    router.push({ pathname: `/produktas/${food.id}`, params: { valgis: meal, ...(day === today ? {} : { diena: day }) } });

  const searchCode = () => {
    if (!/^\d{8,13}$/.test(code.trim())) {
      setCodeError(lt.log.codeError);
      setCodeResult(null);
      return;
    }
    setCodeError(undefined);
    setCodeResult(getFood('kefyras-25')!);
  };

  const renderFood = (f: MockFood) => (
    <FoodRow
      key={f.id}
      food={f}
      subtitle={`${formatGrams(f.usualGrams)} · ${formatKcal(usualKcal(f))}`}
      addLabel={`${lt.log.addAria}: ${f.name}, ${formatGrams(f.usualGrams)}`}
      onOpen={() => open(f)}
      onAdd={() => log(f)}
    />
  );

  return (
    <SketchGate title={lt.log.title} state={sketch.state} onRetry={sketch.clear} top={<LogCloseButton />}>
      <Screen title={lt.log.title} hideTitle top={<LogCloseButton />}>
        {/* Search first, right at the top */}
        {mode === 'frequent' || mode === 'recent' ? (
          <TextField
            label={lt.common.search}
            hideLabel
            value={query}
            onChangeText={setQuery}
            placeholder={lt.log.searchPlaceholder}
            returnKeyType="search"
          />
        ) : null}

        <SampleDataBanner />
        <DayBanner
          label={lt.log.forDay}
          day={day}
          today={today}
          onToday={() => router.setParams({ diena: undefined })}
        />

        {/* One line: "Valgis: Pietūs"; tap to change */}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: mealOpen }}
          accessibilityLabel={`${lt.log.mealRow}: ${lt.meals[meal]}`}
          onPress={() => setMealOpen((o) => !o)}
          style={[styles.mealRow, { backgroundColor: tok.color.surface, borderColor: tok.color.lineStrong }]}
        >
          <Text variant="bodyStrong" style={styles.flex}>{`${lt.log.mealRow}: ${lt.meals[meal]}`}</Text>
          <Icon name={mealOpen ? 'aukstyn' : 'zemyn'} size={22} color={tok.color.text} />
        </Pressable>
        {mealOpen ? (
          <MealPicker
            value={meal}
            onChange={(m) => {
              setPicked({ forParam: valgis, visit, meal: m });
              setMealOpen(false);
            }}
          />
        ) : null}

        <SegmentedControl options={MODES} value={mode} onChange={setMode} label={lt.log.title} />

        {mode === 'frequent' || mode === 'recent' ? (
          <Card>
            {shown.length === 0 ? (
              <ScreenState kind="empty" title={lt.log.noResultsTitle} hint={lt.log.noResultsHint} />
            ) : (
              shown.map(renderFood)
            )}
          </Card>
        ) : null}

        {mode === 'code' ? (
          <Card>
            <Button
              label={lt.log.scan}
              icon="kodas"
              onPress={() => store.showNotice({ text: lt.sketch.notice })}
              fullWidth
            />
            <TextField
              label={lt.log.codeLabel}
              value={code}
              onChangeText={setCode}
              placeholder={lt.log.codePlaceholder}
              inputMode="numeric"
              error={codeError}
            />
            <Button label={lt.log.codeSearch} variant="secondary" onPress={searchCode} />
            {codeResult ? renderFood(codeResult) : null}
          </Card>
        ) : null}

        {mode === 'paste' ? (
          <Card>
            <TextField
              label={lt.log.pasteLabel}
              value={pasteText}
              onChangeText={(t) => {
                setPasteText(t);
                setPasteReviewed(false);
              }}
              placeholder={lt.log.pastePlaceholder}
              multiline
            />
            <Button label={lt.log.pasteReview} variant="secondary" onPress={() => setPasteReviewed(true)} />
            {pasteReviewed ? (
              <View style={styles.block}>
                <Text variant="smallStrong" tone="textMuted">
                  {lt.log.pasteResult}
                </Text>
                {[getFood('kiausinis-virtas')!, getFood('juoda-duona')!].map(renderFood)}
                <Button label={lt.log.pasteConfirm} onPress={() => store.showNotice({ text: lt.sketch.notice })} />
              </View>
            ) : null}
          </Card>
        ) : null}
      </Screen>
    </SketchGate>
  );
}

const styles = StyleSheet.create({
  block: { gap: SPACE.sm },
  flex: { flex: 1 },
  mealRow: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    borderWidth: 1,
    borderRadius: RADII.card,
    paddingHorizontal: SPACE.lg,
  },
});
