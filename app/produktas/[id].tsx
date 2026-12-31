import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { ChipRow } from '@/components/chip-row';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { localHour, resolveDay } from '@/domain/dates';
import { defaultMealForHour, isMealId, type MealId } from '@/domain/meals';
import { scalePer100g, type Nullable } from '@/domain/nutrition';
import { formatGrams, formatKcal, formatNumber, parseDecimal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { MealPicker } from '@/features/eat/meal-picker';
import { StatusTag } from '@/features/eat/status-tag';
import { Tag } from '@/components/tag';
import { Notice } from '@/components/notice';
import { getFood } from '@/mock/foods';
import { useFoodsApi } from '@/features/foods/foods-context';
import { useDiaryApi } from '@/features/diary/diary-context';
import { LiveProductScreen } from '@/features/foods/live-product-screen';
import { store, useStore } from '@/mock/store';
import { DayBanner } from '@/features/eat/day-banner';
import { SketchGate } from '@/sketch/sketch-gate';
import { useSketch } from '@/sketch/use-sketch';
import { HAIR, RADII, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';
import { typeStyle } from '@/theme/typography';
import { useCustomFonts } from '@/theme/use-font-gate';

const MAX_GRAMS = 5000;

function ValueRow({ label, value, unit, decimals }: { label: string; value: Nullable; unit: string; decimals: number }) {
  return (
    <View style={styles.valueRow}>
      <Text style={styles.flex}>{label}</Text>
      <Text variant="bodyStrong">
        {value === null ? lt.common.unknown : `${formatNumber(value, decimals)} ${unit}`}
      </Text>
    </View>
  );
}

/** A real product (USDA, opened from the Produktai screen) in the live app; the fictional sketch with logging in the sketch build. */
export default function ProductScreen() {
  const api = useFoodsApi();
  const diary = useDiaryApi();
  return api ? <LiveProductScreen api={api} diary={diary} /> : <SketchProductScreen />;
}

function SketchProductScreen() {
  const tok = useTokens();
  const custom = useCustomFonts();
  const router = useRouter();
  const sketch = useSketch();
  const { id, valgis, diena } = useLocalSearchParams<{ id: string; valgis?: string; diena?: string }>();
  const today = useStore((s) => s.today);
  const day = resolveDay(diena, today);
  const food = getFood(String(id));

  const [gramsText, setGramsText] = useState(food ? formatNumber(food.usualGrams) : '');
  const [meal, setMeal] = useState<MealId>(isMealId(valgis) ? valgis : defaultMealForHour(localHour(new Date())));

  // "Back" goes to the previous screen; when the page was opened directly, to the product list.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/produktai'));
  const back = <BackButton onPress={goBack} />;

  if (!food) {
    return (
      <Screen title={lt.product.title} top={back} bottomSafeArea>
        <ScreenState kind="empty" title={lt.product.notFoundTitle} hint={lt.product.notFoundHint} actionLabel={lt.foods.title} onAction={goBack} />
      </Screen>
    );
  }

  const parsed = parseDecimal(gramsText);
  const tooLarge = parsed !== null && parsed > MAX_GRAMS;
  const valid = parsed !== null && parsed > 0 && !tooLarge;
  const grams = valid ? parsed : null;
  const error = gramsText.trim() === '' || (parsed !== null && parsed <= 0) || parsed === null
    ? lt.product.gramsInvalid
    : tooLarge
      ? lt.product.gramsTooLarge
      : undefined;

  const step = (delta: number) => {
    const next = Math.max(0, Math.min(MAX_GRAMS, (parsed ?? 0) + delta));
    setGramsText(formatNumber(next, 1));
  };
  const value = (per100: Nullable): Nullable => (grams === null ? null : scalePer100g(per100, grams));
  const kcal = value(food.per100.kcal);
  const anyUnknown = grams !== null && [food.per100.protein, food.per100.fat, food.per100.carbs].some((v) => v === null);

  const save = () => {
    const entry = store.addEntry(day, { meal, foodId: food.id, grams: grams!, status: food.status });
    store.showNotice({
      text: `${lt.common.saved}: ${food.name}, ${formatGrams(grams!, 1)} → ${lt.meals[meal]}`,
      onUndo: () => store.removeMany(day, [entry.id]),
    });
  };

  const footer = <Button label={lt.product.logToDay} icon="varnele" disabled={!valid} fullWidth onPress={save} />;

  return (
    <SketchGate title={food.name} state={sketch.state} onRetry={sketch.clear} top={back} bottomSafeArea>
      <Screen
        title={food.name}
        top={back}
        footer={footer}
        bottomSafeArea
      >
        <DayBanner label={lt.log.forDay} day={day} today={today} onToday={() => router.setParams({ diena: undefined })} />
        <View style={styles.tags}>
          <Tag label={lt.foods.sources[food.source]} icon="biblioteka" />
          <StatusTag status={food.status} />
          {food.kind === 'recipe' ? <Tag label={lt.foods.recipe} icon="receptas" /> : null}
        </View>

        <Card>
          <Text variant="smallStrong" tone="textMuted">
            {lt.product.grams}
          </Text>
          <View style={styles.stepper}>
            <IconButton icon="minusas" label={lt.product.minus10} onPress={() => step(-10)} />
            <TextInput
              accessibilityLabel={lt.product.grams}
              value={gramsText}
              onChangeText={setGramsText}
              inputMode="decimal"
              selectTextOnFocus
              style={[
                styles.input,
                typeStyle('numberLarge', custom),
                {
                  color: tok.color.text,
                  backgroundColor: tok.color.surface,
                  borderColor: error ? tok.state.error.text : tok.color.lineStrong,
                  borderWidth: error ? 2 : 1,
                },
              ]}
            />
            <Text variant="bodyStrong">{lt.units.g}</Text>
            <IconButton icon="irasyti" label={lt.product.plus10} onPress={() => step(10)} />
          </View>
          {error ? (
            <Notice variant="small" tone="error" role="alert">
              {error}
            </Notice>
          ) : null}
          <Text variant="smallStrong" tone="textMuted">
            {lt.product.portions}
          </Text>
          <ChipRow
            label={lt.product.portions}
            options={food.portions.map((p) => ({ value: String(p.grams), label: p.label }))}
            value={grams !== null && food.portions.some((p) => p.grams === grams) ? String(grams) : ''}
            onChange={(g) => setGramsText(formatNumber(Number(g)))}
          />
        </Card>

        <Card>
          <Text variant="h2" role="heading" aria-level={2}>
            {lt.product.values}
          </Text>
          <View style={styles.kcalRow}>
            <Text variant="smallStrong" tone="textMuted">
              {lt.product.kcal}
            </Text>
            <Text variant="big">{kcal === null ? lt.common.unknown : formatKcal(Math.round(kcal))}</Text>
          </View>
          <ValueRow label={lt.day.protein} value={value(food.per100.protein)} unit="g" decimals={1} />
          <ValueRow label={lt.day.fat} value={value(food.per100.fat)} unit="g" decimals={1} />
          <ValueRow label={lt.day.carbs} value={value(food.per100.carbs)} unit="g" decimals={1} />
          {anyUnknown ? (
            <Text variant="small" tone="textMuted">
              {lt.product.unknownNote}
            </Text>
          ) : null}
        </Card>

        <View style={styles.mealBlock}>
          <Text variant="smallStrong" tone="textMuted">
            {lt.log.meal}
          </Text>
          <MealPicker value={meal} onChange={setMeal} />
        </View>
      </Screen>
    </SketchGate>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH,
    borderRadius: RADII.button,
    paddingHorizontal: SPACE.lg,
    textAlign: 'center',
  },
  kcalRow: { gap: HAIR },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 32 },
  mealBlock: { gap: SPACE.sm },
});
