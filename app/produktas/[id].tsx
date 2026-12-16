import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/back-button';
import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { ChipRow } from '@/components/chip-row';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Snackbar, type SnackbarMessage } from '@/components/snackbar';
import { Text } from '@/components/text';
import { localHour } from '@/domain/dates';
import { defaultMealForHour, isMealId, type MealId } from '@/domain/meals';
import { scalePer100g, type Nullable } from '@/domain/nutrition';
import { formatGrams, formatKcal, formatNumber, parseDecimal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { MealPicker } from '@/features/eat/meal-picker';
import { StatusTag } from '@/features/eat/status-tag';
import { Tag } from '@/components/tag';
import { getFood } from '@/mock/foods';
import { SketchGate } from '@/sketch/sketch-gate';
import { useSketch } from '@/sketch/use-sketch';
import { MIN_TOUCH, RADIUS, SPACING } from '@/theme/layout';
import { useTheme } from '@/theme/use-theme';

const MAX_GRAMS = 5000;

function ValueRow({ label, value, unit, decimals }: { label: string; value: Nullable; unit: string; decimals: number }) {
  return (
    <View style={styles.valueRow}>
      <Text style={styles.flex}>{label}</Text>
      <Text variant="strong">
        {value === null ? lt.common.unknown : `${formatNumber(value, decimals)} ${unit}`}
      </Text>
    </View>
  );
}

export default function ProductScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const sketch = useSketch();
  const insets = useSafeAreaInsets();
  const { id, valgis } = useLocalSearchParams<{ id: string; valgis?: string }>();
  const food = getFood(String(id));

  const [gramsText, setGramsText] = useState(food ? formatNumber(food.usualGrams) : '');
  const [meal, setMeal] = useState<MealId>(isMealId(valgis) ? valgis : defaultMealForHour(localHour(new Date())));
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);
  const dismiss = useCallback(() => setSnack(null), []);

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

  const footer = (
    <Button
      label={lt.product.logToDay}
      icon="checkmark"
      disabled={!valid}
      fullWidth
      onPress={() =>
        setSnack({
          text: `${lt.common.saved}: ${food.name}, ${formatGrams(grams!, 1)} → ${lt.meals[meal]}`,
          onUndo: () => undefined,
        })
      }
    />
  );

  return (
    <SketchGate title={food.name} state={sketch.state} onRetry={sketch.clear} top={back} bottomSafeArea>
      <Screen
        title={food.name}
        top={back}
        footer={footer}
        bottomSafeArea
        overlay={<Snackbar message={snack} onDismiss={dismiss} bottom={MIN_TOUCH + SPACING.lg + insets.bottom + SPACING.md} />}
      >
        <View style={styles.tags}>
          <Tag label={lt.foods.sources[food.source]} icon="library-outline" />
          <StatusTag status={food.status} />
          {food.kind === 'recipe' ? <Tag label={lt.foods.recipe} icon="restaurant-outline" /> : null}
        </View>

        <Card>
          <Text variant="captionStrong" tone="textMuted">
            {lt.product.grams}
          </Text>
          <View style={styles.stepper}>
            <IconButton icon="remove" label={lt.product.minus10} onPress={() => step(-10)} />
            <TextInput
              accessibilityLabel={lt.product.grams}
              value={gramsText}
              onChangeText={setGramsText}
              inputMode="decimal"
              selectTextOnFocus
              style={[
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: colors.background,
                  borderColor: error ? colors.danger : colors.border,
                  borderWidth: error ? 2 : 1,
                },
              ]}
            />
            <Text variant="strong">{lt.units.g}</Text>
            <IconButton icon="add" label={lt.product.plus10} onPress={() => step(10)} />
          </View>
          {error ? (
            <Text variant="caption" tone="danger" role="alert">
              {'⚠ ' + error}
            </Text>
          ) : null}
          <Text variant="captionStrong" tone="textMuted">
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
            <Text variant="captionStrong" tone="textMuted">
              {lt.product.kcal}
            </Text>
            <Text variant="big">{kcal === null ? lt.common.unknown : formatKcal(Math.round(kcal))}</Text>
          </View>
          <ValueRow label={lt.day.protein} value={value(food.per100.protein)} unit="g" decimals={1} />
          <ValueRow label={lt.day.fat} value={value(food.per100.fat)} unit="g" decimals={1} />
          <ValueRow label={lt.day.carbs} value={value(food.per100.carbs)} unit="g" decimals={1} />
          {anyUnknown ? (
            <Text variant="caption" tone="textMuted">
              {lt.product.unknownNote}
            </Text>
          ) : null}
        </Card>

        <View style={styles.mealBlock}>
          <Text variant="captionStrong" tone="textMuted">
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
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: MIN_TOUCH,
    borderRadius: RADIUS,
    paddingHorizontal: SPACING.md,
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  kcalRow: { gap: 2 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: 32 },
  mealBlock: { gap: SPACING.sm },
});
