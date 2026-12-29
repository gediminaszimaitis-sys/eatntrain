import { useRouter } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import { RecipesError, type RecipesApi, type RecipesErrorKind } from '@/data/recipes';
import { parseAmountInput } from '@/domain/diary';
import { planRecipe, toIngredients, type PartProblem, type RecipePart } from '@/domain/dish-recipe';
import { RECIPE_SERVINGS_MAX, RECIPE_WEIGHT_MAX, type RecipeDetail } from '@/domain/recipe-server';
import { formatGrams, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { newId } from '@/features/diary/describe';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { SPACING } from '@/theme/layout';

const d = lt.dish;
const failureKind = (e: unknown): Exclude<RecipesErrorKind, 'conflict'> => (e instanceof RecipesError && e.kind !== 'conflict' ? e.kind : 'failed');
const refusedText = (e: unknown): string | null => (e instanceof RecipesError && e.reason ? lt.recipes.saveRefused[e.reason] : null);
const plain = (n: number) => formatNumber(n, 1).replace(/\u00A0/g, '');

type Props = {
  api: RecipesApi;
  dishName: string;
  parts: RecipePart[];
  /** What the host offers for a part that cannot be an ingredient yet (choose a product, label photo, own product). */
  renderFix?: (part: RecipePart, problem: Exclude<PartProblem, 'ok'>) => ReactNode;
  /** The words under a part with no product, when the host cannot offer to choose one (Diena). */
  noProductNote?: string;
  onClose: () => void;
};

/**
 * "Išsaugoti kaip receptą": the parts of a dish with grams become one recipe (save_recipe). The recipe id and the ingredient ids are
 * made once, so a second tap or a retry changes nothing more. A part that cannot be an ingredient is named, and is left out only when
 * the person says so ("Be šių eilučių"). Saving stays off until none is left undecided. The values come from the server.
 */
export function DishRecipeForm({ api, dishName, parts, renderFix, noProductNote, onClose }: Props) {
  const router = useRouter();
  const recipeId = useRef(newId());
  const itemIds = useRef(new Map<string, string>());
  const [name, setName] = useState(dishName.trim());
  const [servingsText, setServingsText] = useState('1');
  const [leftOut, setLeftOut] = useState<Set<string>>(new Set());
  const [finalText, setFinalText] = useState<string | null>(null); // null: follows the chosen parts until the person types
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Exclude<RecipesErrorKind, 'conflict'> | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [saved, setSaved] = useState<RecipeDetail | null>(null);
  const sending = useRef(false);

  const plan = planRecipe(parts, leftOut);
  const shownFinal = finalText ?? (plan.weightG === null ? '' : plain(plan.weightG));
  const servings = parseAmountInput(servingsText, RECIPE_SERVINGS_MAX, 2);
  const finalWeight = shownFinal.trim() === '' ? null : parseAmountInput(shownFinal, RECIPE_WEIGHT_MAX, 1);
  const finalInvalid = shownFinal.trim() !== '' && finalWeight === null;
  const nameOk = name.trim() !== '';
  const valid = plan.canSave && nameOk && servings !== null && !finalInvalid;
  const [tried, setTried] = useState(false);

  const itemId = (key: string) => {
    let id = itemIds.current.get(key);
    if (!id) {
      id = newId();
      itemIds.current.set(key, id);
    }
    return id;
  };
  const toggle = (key: string, out: boolean) => {
    setLeftOut((s) => {
      const n = new Set(s);
      if (out) n.add(key);
      else n.delete(key);
      return n;
    });
    setFailure(null);
    setRefused(null);
  };

  const save = async () => {
    setTried(true);
    if (!valid || servings === null || sending.current) return; // a second tap while the first is on its way sends nothing
    sending.current = true;
    setBusy(true);
    setFailure(null);
    setRefused(null);
    try {
      const detail = await api.save({ id: recipeId.current, name: name.trim(), servings, finalWeightG: finalWeight, weighed: false, items: toIngredients(plan, itemId) });
      setSaved(detail);
    } catch (e) {
      const text = refusedText(e);
      if (text) setRefused(text);
      else setFailure(failureKind(e));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  if (saved) {
    return (
      <Card>
        <View accessibilityRole="alert" style={styles.gap}>
          <Notice tone="ok" variant="h2">{d.recipeDone(saved.recipe.name)}</Notice>
          <Text tone="textMuted">{d.recipeDoneHint}</Text>
        </View>
        <View style={styles.actions}>
          <Button label={d.recipeOpen} onPress={() => router.push({ pathname: '/receptas', params: { id: saved.recipe.id } })} />
          <Button label={d.recipeClose} variant="secondary" onPress={onClose} />
        </View>
      </Card>
    );
  }

  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={3}>{d.recipeTitle}</Text>
      <Text variant="caption" tone="textMuted">{d.recipeHint}</Text>
      <TextField label={d.recipeName} value={name} onChangeText={(t) => { setName(t); setFailure(null); setRefused(null); }} maxLength={80} error={tried && !nameOk ? d.recipeNameError : undefined} />
      <TextField label={d.recipeServings} value={servingsText} onChangeText={(t) => { setServingsText(t); setFailure(null); setRefused(null); }} inputMode="decimal" maxLength={7} error={servings === null ? d.recipeServingsError : undefined} />
      <TextField label={d.recipeFinal} value={shownFinal} onChangeText={(t) => { setFinalText(t); setFailure(null); setRefused(null); }} inputMode="decimal" maxLength={9} error={finalInvalid ? d.recipeFinalError : undefined} />
      <Text variant="caption" tone="textMuted">{d.recipeFinalHint}</Text>

      <Text variant="strong">{d.recipeParts}</Text>
      {plan.ingredients.map((p) => (
        <Text key={p.key}>{d.recipePart(p.name, formatGrams(p.grams as number, 1))}</Text>
      ))}
      {plan.stuck.map(({ part, problem }) => (
        <View key={part.key} style={styles.stuck} accessibilityRole="alert">
          <Notice variant="strong" tone="warning">{d.recipeProblem[problem](part.name)}</Notice>
          {problem === 'no_product' && noProductNote ? <Text variant="caption" tone="textMuted">{noProductNote}</Text> : null}
          {renderFix ? renderFix(part, problem) : null}
          <Button label={d.recipeLeaveOut} accessibilityLabel={d.recipeLeaveOutAria(part.name)} variant="secondary" onPress={() => toggle(part.key, true)} />
        </View>
      ))}
      {plan.leftOut.length > 0 ? <Text variant="captionStrong" tone="textMuted">{d.recipeLeftOut}</Text> : null}
      {plan.leftOut.map((p) => (
        <View key={p.key} style={styles.leftOut}>
          <Text style={styles.flex} tone="textMuted">{p.name}</Text>
          <Button label={d.recipeBringBack} accessibilityLabel={d.recipeBringBackAria(p.name)} variant="secondary" onPress={() => toggle(p.key, false)} />
        </View>
      ))}
      {plan.ingredients.length === 0 && plan.stuck.length === 0 ? <Notice tone="warning" role="alert">{d.recipeNothing}</Notice> : null}
      {plan.tooMany ? <Notice tone="warning" role="alert">{d.recipeTooMany}</Notice> : null}
      {plan.stuck.length > 0 ? <Text variant="caption" tone="warning">{d.recipeStuck(plan.stuck.length)}</Text> : null}

      {refused ? <Notice tone="danger" role="alert">{refused}</Notice> : null}
      {failure ? (
        <FoodsFailure reason={failure} onRetry={() => void save()} titles={{ offline: lt.foods.search.offlineTitle, auth: lt.foods.search.authTitle, failed: d.recipeFailed }} />
      ) : null}
      <View style={styles.actions}>
        <Button label={busy ? d.recipeSaving : d.recipeSave} onPress={() => void save()} disabled={!valid || busy} />
        <Button label={d.recipeCancel} variant="secondary" onPress={onClose} disabled={busy} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  gap: { gap: SPACING.xs },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  stuck: { gap: SPACING.xs },
  leftOut: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
});
