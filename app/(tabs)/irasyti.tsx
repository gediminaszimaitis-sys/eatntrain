import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ChipRow } from '@/components/chip-row';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Snackbar, type SnackbarMessage } from '@/components/snackbar';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { localHour } from '@/domain/dates';
import { defaultMealForHour, isMealId, type MealId } from '@/domain/meals';
import { scalePer100g } from '@/domain/nutrition';
import { matchesQuery } from '@/domain/search';
import { formatGrams, formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { FoodRow } from '@/features/eat/food-row';
import { MealPicker } from '@/features/eat/meal-picker';
import { FOODS, FREQUENT_IDS, getFood, RECENT_IDS, type MockFood } from '@/mock/foods';
import { SketchGate } from '@/sketch/sketch-gate';
import { useSketch } from '@/sketch/use-sketch';
import { SPACING } from '@/theme/layout';

type Mode = 'frequent' | 'recent' | 'code' | 'paste';
const MODES = [
  { value: 'frequent', label: lt.log.tabs.frequent },
  { value: 'recent', label: lt.log.tabs.recent },
  { value: 'code', label: lt.log.tabs.code },
  { value: 'paste', label: lt.log.tabs.paste },
] as const;

const usualKcal = (f: MockFood) => Math.round(scalePer100g(f.per100.kcal, f.usualGrams) ?? 0);
const byIds = (ids: string[]) => ids.map((id) => getFood(id)!);

export default function LogScreen() {
  const router = useRouter();
  const sketch = useSketch();
  const { valgis } = useLocalSearchParams<{ valgis?: string }>();

  // Meal from the link (e.g. the "+" on Diena), else by time of day; a manual choice wins until the link changes.
  const [picked, setPicked] = useState<{ forParam: string | undefined; meal: MealId } | null>(null);
  const meal: MealId =
    picked && picked.forParam === valgis
      ? picked.meal
      : isMealId(valgis)
        ? valgis
        : defaultMealForHour(localHour(new Date()));
  const setMeal = (m: MealId) => setPicked({ forParam: valgis, meal: m });

  const [mode, setMode] = useState<Mode>('frequent');
  const [query, setQuery] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | undefined>();
  const [codeResult, setCodeResult] = useState<MockFood | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [pasteReviewed, setPasteReviewed] = useState(false);
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);
  const dismiss = useCallback(() => setSnack(null), []);

  const list = useMemo(() => {
    const base = query.trim() ? FOODS : byIds(mode === 'recent' ? RECENT_IDS : FREQUENT_IDS);
    return query.trim() ? base.filter((f) => matchesQuery(f.name, query)) : base;
  }, [mode, query]);
  const shown = sketch.state === 'empty' ? [] : list;

  const log = (food: MockFood) =>
    setSnack({
      text: `${lt.log.logged}: ${food.name}, ${formatGrams(food.usualGrams)} → ${lt.meals[meal]}`,
      onUndo: () => undefined,
    });
  const open = (food: MockFood) => router.push(`/produktas/${food.id}?valgis=${meal}`);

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
    <SketchGate title={lt.log.title} state={sketch.state} onRetry={sketch.clear}>
      <Screen title={lt.log.title} overlay={<Snackbar message={snack} onDismiss={dismiss} />}>
        <View style={styles.block}>
          <Text variant="captionStrong" tone="textMuted">
            {lt.log.meal}
          </Text>
          <MealPicker value={meal} onChange={setMeal} />
        </View>

        <ChipRow options={MODES} value={mode} onChange={setMode} label={lt.log.title} />

        {mode === 'frequent' || mode === 'recent' ? (
          <>
            <TextField
              label={lt.common.search}
              hideLabel
              value={query}
              onChangeText={setQuery}
              placeholder={lt.log.searchPlaceholder}
              returnKeyType="search"
            />
            <Card>
              {shown.length === 0 ? (
                <ScreenState kind="empty" title={lt.log.noResultsTitle} hint={lt.log.noResultsHint} />
              ) : (
                shown.map(renderFood)
              )}
            </Card>
          </>
        ) : null}

        {mode === 'code' ? (
          <Card>
            <Button
              label={lt.log.scan}
              icon="barcode-outline"
              onPress={() => setSnack({ text: lt.sketch.notice })}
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
                <Text variant="captionStrong" tone="textMuted">
                  {lt.log.pasteResult}
                </Text>
                {[getFood('kiausinis-virtas')!, getFood('juoda-duona')!].map(renderFood)}
                <Button label={lt.log.pasteConfirm} onPress={() => setSnack({ text: lt.sketch.notice })} />
              </View>
            ) : null}
          </Card>
        ) : null}
      </Screen>
    </SketchGate>
  );
}

const styles = StyleSheet.create({ block: { gap: SPACING.sm } });
