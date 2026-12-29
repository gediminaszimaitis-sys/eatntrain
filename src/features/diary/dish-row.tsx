import { useRouter } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { DiaryError, type DiaryApi } from '@/data/diary';
import type { RecipesApi } from '@/data/recipes';
import type { KnownSum } from '@/domain/nutrition';
import { partsFromEntries, type PartProblem, type RecipePart } from '@/domain/dish-recipe';
import type { DayDish } from '@/domain/day-dish';
import { formatKcal, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { StatusTag } from '@/features/eat/status-tag';
import { DishRecipeForm } from '@/features/recipes/dish-recipe-form';
import { store } from '@/mock/store';
import { SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

const d = lt.dish;
/** The value of a sum (unknown stays unknown); a sum that only some parts know says how many. */
const known = (s: KnownSum, text: (n: number) => string, withCoverage = false) =>
  s.sum === null ? lt.common.unknown : withCoverage && s.known < s.total ? `${text(s.sum)} (${d.dayKnownShort(s.known, s.total)})` : text(s.sum);

type Props = {
  item: DayDish;
  api: DiaryApi;
  recipes: RecipesApi | null;
  /** The parts, each opening the normal entry editor. */
  children: ReactNode;
  /** The dish was deleted (all parts); the screen reloads and offers "Atšaukti". */
  onDeleted: (item: DayDish, result: { count: number; deletedAt: string }) => void;
};

/**
 * One prepared dish in Diena: name, the summed weight / kcal / protein / fat / carbs of its parts (unknown stays unknown, with how many
 * parts know it), the weakest tag, "Rodyti sudėtį", delete of the whole dish and "Išsaugoti kaip receptą".
 */
export function DishRow({ item, api, recipes, children, onDeleted }: Props) {
  const tok = useTokens();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const t = item.totals;

  const remove = async () => {
    if (sending.current) return; // a second tap while the first is on its way sends nothing
    sending.current = true;
    setBusy(true);
    try {
      const result = await api.deleteDish({ dishId: item.dishId, localDate: item.localDate, meal: item.meal });
      onDeleted(item, result);
    } catch (e) {
      store.showNotice({ text: e instanceof DiaryError && e.kind === 'offline' ? d.dayDeleteOffline : d.dayDeleteFailed, warning: true });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const parts = partsFromEntries(item.entries);
  const renderFix = (part: RecipePart, problem: Exclude<PartProblem, 'ok'>) =>
    problem === 'no_product' ? (
      <Button
        label={d.recipeOwnProduct}
        accessibilityLabel={d.recipeOwnProductAria(part.name)}
        variant="secondary"
        icon="naujasZmogus"
        onPress={() => router.push({ pathname: '/mano-produktas', params: { irasas: part.key } })}
      />
    ) : null;

  return (
    <View style={[styles.wrap, { borderTopColor: tok.color.line }]} accessibilityLabel={d.dayRowAria(item.name)}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text variant="bodyStrong" lines={2}>{item.name}</Text>
          <Text variant="small" tone="textMuted">
            {[
              `${d.kind} · ${d.dayParts(t.parts)}`,
              t.grams.sum === null ? d.dayWeightUnknown : d.dayWeight(`${formatNumber(t.grams.sum, 1)} g`),
              t.ml !== null ? d.mlExtra(`${formatNumber(t.ml, 1)} ml`) : null,
              known(t.kcal, (n) => formatKcal(Math.round(n))),
            ].filter(Boolean).join(' · ')}
          </Text>
          <Text variant="small" tone="textMuted">
            {d.dayMacros(
              known(t.protein, (n) => `${formatNumber(n, 1)} g`, true),
              known(t.fat, (n) => `${formatNumber(n, 1)} g`, true),
              known(t.carbs, (n) => `${formatNumber(n, 1)} g`, true),
            )}
          </Text>
          {t.kcal.known < t.kcal.total ? <Text variant="small" tone="textMuted">{d.dayKnown(t.kcal.known, t.kcal.total)}</Text> : null}
          <Text variant="small" tone="textMuted">{d.dayWorst}</Text>
        </View>
        <StatusTag status={t.status} />
      </View>
      <View style={styles.actions}>
        <Button
          label={open ? d.hideParts : d.showParts}
          accessibilityLabel={open ? d.hidePartsAria(item.name) : d.showPartsAria(item.name)}
          variant="secondary"
          onPress={() => setOpen(!open)}
          disabled={busy}
        />
        <Button label={busy ? d.dayDeleting : d.dayDelete} accessibilityLabel={d.dayDeleteAria(item.name)} variant="secondary" icon="istrinti" onPress={() => void remove()} disabled={busy} />
        {recipes && !recipeOpen ? (
          <Button label={d.recipeButton} accessibilityLabel={d.recipeButtonAria(item.name)} variant="secondary" icon="knyga" onPress={() => setRecipeOpen(true)} disabled={busy} />
        ) : null}
      </View>
      {recipes && recipeOpen ? (
        <DishRecipeForm api={recipes} dishName={item.name} parts={parts} renderFix={renderFix} noProductNote={d.recipeNoProductDay} onClose={() => setRecipeOpen(false)} />
      ) : null}
      {open ? <View style={styles.parts}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: SPACE.xs, gap: SPACE.sm },
  head: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  parts: { paddingLeft: SPACE.lg },
});
