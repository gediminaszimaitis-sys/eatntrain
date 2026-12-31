import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, IconButton } from '@/components/button';
import { Tag } from '@/components/tag';
import { Card } from '@/components/card';
import { LogCloseButton } from '@/components/log-close-button';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { SegmentedControl } from '@/components/segmented-control';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { DiaryError, type DiaryApi, type DiaryErrorKind } from '@/data/diary';
import { type FoodsApi } from '@/data/foods';
import { localDate, localHour } from '@/domain/dates';
import { trustCap } from '@/domain/own-food';
import { canRepeat, repeatAmount, type Confidence, type DiaryEntry, type RecentFood } from '@/domain/diary';
import { defaultMealForHour, isMealId, type MealId } from '@/domain/meals';
import { lt } from '@/i18n/lt';
import { DayBanner } from '@/features/eat/day-banner';
import { MealPicker } from '@/features/eat/meal-picker';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { ReferenceFoodRow } from '@/features/foods/reference-food-row';
import { RecipeRow } from '@/features/recipes/recipe-row';
import { useRecipesApi } from '@/features/recipes/recipes-context';
import { useRecipeMatches } from '@/features/recipes/use-recipe-matches';
import { useFoodSearch } from '@/features/foods/use-food-search';
import { store } from '@/mock/store';
import { HAIR, RADII, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';
import { ConflictCard } from './conflict-card';
import { amountText, dayWord, entryAmountText, formatMl1, newId, useOpenDay, useToday } from './describe';
import { failText } from './entry-editor';
import { useLoad, useRefreshOnFocus } from './use-load';

type Mode = 'frequent' | 'recent';
const MODES = [
  { value: 'frequent', label: lt.live.tabsFrequent },
  { value: 'recent', label: lt.live.tabsRecent },
] as const;

type Pending = { clientId: string; batchId: string };

/**
 * Įrašyti with real data: search, and the foods already logged (frequent / recent) with a "+" that logs the last amount.
 * Next to each "+" the amount, meal and day are written, and the same words appear in the confirmation with "Atšaukti".
 * There are no scan or paste buttons here: they do not work yet.
 */
export function LiveLogScreen({ foods, diary }: { foods: FoodsApi; diary: DiaryApi }) {
  const tok = useTokens();
  const router = useRouter();
  const { valgis, diena } = useLocalSearchParams<{ valgis?: string; diena?: string }>();
  const { day, setDay } = useOpenDay(diena);
  const today = useToday();
  const [picked, setPicked] = useState<MealId | null>(null);
  const [opened] = useState(() => defaultMealForHour(localHour(new Date())));
  const meal: MealId = picked ?? (isMealId(valgis) ? valgis : opened);
  const [mealOpen, setMealOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('frequent');
  const [query, setQuery] = useState('');
  const search = useFoodSearch(foods, query);
  const recipesApi = useRecipesApi();
  const recipeMatches = useRecipeMatches(recipesApi, query);
  const searching = query.trim() !== '';

  // Own products and recipes that were deleted are not offered again (the old entries stay in the diary).
  const loadList = useCallback(async () => {
    const all = await (mode === 'frequent' ? diary.frequent() : diary.recent());
    // a recipe is offered only while it is one of the person's live recipes (the list the database gives comes from the entries)
    let rows = all;
    if (all.some((r) => r.kind === 'recipe')) {
      const live = recipesApi ? new Set((await recipesApi.names()).map((x) => x.id)) : new Set<string>();
      rows = all.filter((r) => r.kind !== 'recipe' || live.has(r.productId));
    }
    const trust: Record<string, Confidence> = {};
    if (!foods.own || !rows.some((r) => r.kind === 'own')) return { rows, trust };
    const mine = await foods.own.list();
    for (const f of mine) trust[f.id] = trustCap(f); // what the product is trusted for (checked against its label or not)
    return { rows: rows.filter((r) => r.kind !== 'own' || r.productId in trust), trust };
  }, [diary, foods, mode, recipesApi]);
  const list = useLoad(loadList, mode);
  useRefreshOnFocus(list.reload);

  // One submit id per (food, amount, meal, day) until it has worked: a retry after a bad connection reuses it.
  const pending = useRef(new Map<string, Pending>());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ reason: DiaryErrorKind; retry: () => void } | null>(null);
  const [conflict, setConflict] = useState<{ existing: DiaryEntry | null } | null>(null);

  const productParams = { valgis: meal, ...(day === today ? {} : { diena: day }) };
  const open = (food: RecentFood) =>
    food.kind === 'recipe'
      ? router.push({ pathname: '/receptas', params: { id: food.productId, ...productParams } })
      : router.push({ pathname: `/produktas/${food.productId}`, params: productParams });

  /** The same message for every food: what was logged, the amount, the meal and the day, with "Atšaukti". */
  const announce = (entry: DiaryEntry) => {
    if (entry.deleted) {
      store.showNotice({ text: lt.live.wasDeleted(entry.name) });
    } else {
      store.showNotice({
        text: lt.live.logged(entry.name, entryAmountText(entry), lt.meals[entry.meal], dayWord(entry.localDate, today)),
        onUndo: () => {
          diary.setDeleted(entry.id, true).then(
            () => {
              store.showNotice({ text: lt.live.undone });
              list.reload();
            },
            () => store.showNotice({ text: lt.live.undoFailed }),
          );
        },
      });
    }
    list.reload();
  };

  const add = async (food: RecentFood) => {
    // The last entry was in the other unit than the product has now (or has no amount): the number is NOT carried over,
    // the amount form opens and nothing is written.
    if (!canRepeat(food)) {
      open(food);
      return;
    }
    const key = [food.productId, meal, day, food.lastBasis, food.lastGrams, food.lastMl, food.lastPortionLabel, food.lastPortionCount].join('|');
    if (busyKey !== null) return; // a request is on its way: a second tap sends nothing
    setBusyKey(key);
    setProblem(null);
    setConflict(null);
    const ids = pending.current.get(key) ?? { clientId: newId(), batchId: newId() };
    pending.current.set(key, ids);
    try {
      const own = food.kind === 'own';
      const off = food.kind === 'off';
      if (food.kind === 'recipe') {
        // the last amount of a recipe: servings when it was logged by servings (the server does the arithmetic), otherwise grams
        const byServings = food.lastPortionLabel !== null && food.lastPortionCount !== null;
        const recipeItem = byServings
          ? { clientId: ids.clientId, recipeId: food.productId, portionCount: food.lastPortionCount as number }
          : { clientId: ids.clientId, recipeId: food.productId, grams: food.lastGrams as number };
        const [made] = await diary.logMeal({ batchId: ids.batchId, localDate: day, meal, items: [recipeItem] });
        pending.current.delete(key);
        if (!made) throw new DiaryError('failed');
        announce(made);
        return;
      }
      const portions = food.lastPortionLabel && !own && !off ? await diary.portions(food.productId) : [];
      const amount =
        food.productBasis === 'ml' && food.lastMl !== null
          ? ({ kind: 'ml', ml: food.lastMl } as const)
          : (own || off) && food.lastGrams !== null ? ({ kind: 'grams', grams: food.lastGrams } as const) : repeatAmount(food, portions);
      if (!amount) {
        open(food);
        return;
      }
      // an own product goes by food_id (grams), never as a reference product
      const item =
        off && amount.kind === 'ml'
          ? { clientId: ids.clientId, offFoodId: food.productId, ml: amount.ml, confidence: 'estimated' as const }
          : own && amount.kind === 'ml'
          ? { clientId: ids.clientId, foodId: food.productId, ml: amount.ml, confidence: list.state.kind === 'ready' ? (list.state.data.trust[food.productId] ?? 'estimated') : 'estimated' }
          : off && amount.kind === 'grams'
          ? { clientId: ids.clientId, offFoodId: food.productId, grams: amount.grams, confidence: 'estimated' as const }
          : own && amount.kind === 'grams'
          ? { clientId: ids.clientId, foodId: food.productId, grams: amount.grams, confidence: list.state.kind === 'ready' ? (list.state.data.trust[food.productId] ?? 'estimated') : 'estimated' }
          : { clientId: ids.clientId, referenceFoodId: food.productId, amount };
      const [entry] = await diary.logMeal({ batchId: ids.batchId, localDate: day, meal, items: [item] });
      pending.current.delete(key);
      if (!entry) throw new DiaryError('failed');
      announce(entry);
    } catch (e) {
      if (e instanceof DiaryError && e.kind === 'conflict') {
        pending.current.delete(key);
        setConflict({ existing: e.existing });
      } else {
        // a recipe that cannot be logged as it is now (deleted, empty, impossible, the amount): the recipe opens instead of a raw error
        if (food.kind === 'recipe' && e instanceof DiaryError && e.reason) {
          pending.current.delete(key);
          open(food);
          return;
        }
        if (e instanceof DiaryError && e.reason) {
          store.showNotice({ text: failText(e) });
          return;
        }
        setProblem({ reason: e instanceof DiaryError ? e.kind : 'failed', retry: () => void add(food) });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const rowAmount = (f: RecentFood) =>
    !canRepeat(f) ? lt.live.rowAmountUnknown : f.productBasis === 'ml' ? formatMl1(f.lastMl as number) : amountText(f.lastGrams, f.lastPortionLabel, f.lastPortionCount);

  return (
    <Screen title={lt.log.title} hideTitle top={<LogCloseButton />}>
      <TextField
        label={lt.common.search}
        hideLabel
        value={query}
        onChangeText={setQuery}
        placeholder={lt.log.searchPlaceholder}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={100}
      />

      <DayBanner
        label={lt.log.forDay}
        day={day}
        today={today}
        onToday={() => {
          setDay(localDate(new Date()));
          router.setParams({ diena: undefined });
        }}
      />

      <Button label={lt.photo.button} icon="nuotrauka" onPress={() => router.push({ pathname: '/foto', params: productParams })} fullWidth />
      <Button label={lt.text.button} icon="taisyti" variant="secondary" onPress={() => router.push({ pathname: '/tekstas', params: productParams })} fullWidth />
      {foods.own ? <Button label={lt.scan.scanButton} icon="kodas" variant="secondary" onPress={() => router.push({ pathname: '/skenuoti', params: productParams })} fullWidth /> : null}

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
            setPicked(m);
            setMealOpen(false);
          }}
        />
      ) : null}

      {conflict ? (
        <ConflictCard
          existing={conflict.existing}
          today={today}
          onKeep={() => setConflict(null)}
          onFix={() => conflict.existing && router.navigate({ pathname: '/', params: { diena: conflict.existing.localDate, taisyti: conflict.existing.id } })}
        />
      ) : null}
      {problem ? <FoodsFailure reason={problem.reason === 'conflict' ? 'failed' : problem.reason} onRetry={problem.retry} /> : null}

      {searching ? (
        <Card>
          {search.state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
          {recipeMatches.map((rc) => (
            <RecipeRow key={rc.id} name={rc.name} onOpen={() => router.push({ pathname: '/receptas', params: { id: rc.id, ...productParams } })} />
          ))}
          {search.state.kind === 'none' && recipeMatches.length === 0 ? <ScreenState kind="empty" title={lt.foods.search.noneTitle} hint={lt.foods.search.noneHint} /> : null}
          {search.state.kind === 'error' ? <FoodsFailure reason={search.state.reason} onRetry={search.retry} /> : null}
          {search.state.kind === 'results'
            ? search.state.foods.map((f) => (
                <ReferenceFoodRow key={f.id} food={f} onOpen={() => router.push({ pathname: `/produktas/${f.id}`, params: productParams })} />
              ))
            : null}
        </Card>
      ) : (
        <>
          <SegmentedControl options={MODES} value={mode} onChange={setMode} label={lt.log.title} />
          <Card>
            {list.state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
            {list.state.kind === 'error' ? (
              <FoodsFailure
                reason={list.state.reason === 'conflict' ? 'failed' : list.state.reason}
                onRetry={list.reload}
                titles={{ offline: lt.foods.search.offlineTitle, auth: lt.foods.search.authTitle, failed: lt.live.listFailed }}
              />
            ) : null}
            {list.state.kind === 'ready' && list.state.data.rows.length === 0 ? (
              <ScreenState kind="empty" title={lt.live.listEmptyTitle} hint={lt.live.listEmptyHint} />
            ) : null}
            {list.state.kind === 'ready'
              ? list.state.data.rows.map((f) => {
                  const line = lt.live.rowAmount(rowAmount(f), lt.meals[meal], dayWord(day, today));
                  const sending = busyKey?.startsWith(`${f.productId}|`) === true;
                  return (
                    <View key={f.productId} style={[styles.row, { borderBottomColor: tok.color.line }]}>
                      <Pressable accessibilityRole="link" accessibilityLabel={lt.live.rowOpen(f.name)} onPress={() => open(f)} style={styles.main}>
                        <Text variant="bodyStrong" lines={2}>{f.name}</Text>
                        {f.kind === 'own' ? <Tag label={lt.own.tag} icon="profilis" /> : null}
                        {f.kind === 'off' ? <Tag label={lt.off.tag} icon="pasaulis" /> : null}
                        {f.kind === 'recipe' ? <Tag label={lt.recipes.tag} icon="receptas" /> : null}
                        <Text variant="small" tone="textMuted">
                          {sending ? lt.live.rowSending : line}
                        </Text>
                      </Pressable>
                      <IconButton
                        icon="irasyti"
                        label={!canRepeat(f) ? lt.live.rowAddOpensForm(f.name) : lt.live.rowAdd(f.name, rowAmount(f), lt.meals[meal], dayWord(day, today))}
                        onPress={() => void add(f)}
                        disabled={busyKey !== null}
                        variant="filled"
                      />
                    </View>
                  );
                })
              : null}
          </Card>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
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
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingVertical: SPACE.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  main: { flex: 1, minHeight: MIN_TOUCH, justifyContent: 'center', gap: HAIR },
});
