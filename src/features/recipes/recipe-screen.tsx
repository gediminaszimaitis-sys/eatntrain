import { useLocalSearchParams, useNavigation, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Checkbox } from '@/components/checkbox';
import { Chip } from '@/components/chip';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import { DiaryError, type DiaryApi, type DiaryErrorKind } from '@/data/diary';
import type { FoodsApi } from '@/data/foods';
import { RecipesError, type RecipesApi, type RecipesErrorKind } from '@/data/recipes';
import { localDate, localHour } from '@/domain/dates';
import { COUNT_MAX, GRAMS_MAX, parseAmountInput, type DiaryEntry } from '@/domain/diary';
import { defaultMealForHour, isMealId, type MealId } from '@/domain/meals';
import { foodBasis, type ReferenceFood } from '@/domain/reference-food';
import { RECIPE_ITEMS_MAX, RECIPE_SERVINGS_MAX, RECIPE_WEIGHT_MAX, type Ingredient, type RecipeDetail } from '@/domain/recipe-server';
import { formatGrams, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { DayBanner } from '@/features/eat/day-banner';
import { MealPicker } from '@/features/eat/meal-picker';
import { ConflictCard } from '@/features/diary/conflict-card';
import { dayWord, entryAmountText, newId, useOpenDay, useToday } from '@/features/diary/describe';
import { useLoad } from '@/features/diary/use-load';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { ProductSearch } from '@/features/photo/product-search';
import { store } from '@/mock/store';
import { SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { RecipeValuesCard } from './recipe-values';

const r = lt.recipes;

/** A request that failed: what the screen says about it (no internet, login expired, the database's own words, or the general one). */
const failureKind = (e: unknown): Exclude<RecipesErrorKind, 'conflict'> => (e instanceof RecipesError && e.kind !== 'conflict' ? e.kind : 'failed');
const refusedText = (e: unknown): string | null => (e instanceof RecipesError && e.reason ? r.saveRefused[e.reason] : null);

/** An ingredient while it is being edited: the grams are text until saved. */
type Draft = { itemId: string; kind: Ingredient['kind']; productId: string; name: string; gramsText: string };
type Form = { name: string; servingsText: string; finalText: string; weighed: boolean; items: Draft[] };

const toDrafts = (items: Ingredient[]): Draft[] => items.map((i) => ({ itemId: i.itemId, kind: i.kind, productId: i.productId, name: i.name, gramsText: formatNumber(i.grams, 1).replace(/\u00A0/g, '') }));
const formOf = (d: RecipeDetail | null): Form =>
  d
    ? { name: d.recipe.name, servingsText: formatNumber(d.recipe.servings, 2), finalText: d.recipe.finalWeightG === null ? '' : formatNumber(d.recipe.finalWeightG, 1).replace(/\u00A0/g, ''), weighed: d.recipe.weighed, items: toDrafts(d.ingredients) }
    : { name: '', servingsText: '1', finalText: '', weighed: false, items: [] };
/** What "changed" means: the text the person sees, nothing more. */
const formKey = (f: Form) => JSON.stringify([f.name.trim(), f.servingsText.trim(), f.finalText.trim(), f.finalText.trim() === '' ? false : f.weighed, f.items.map((i) => [i.itemId, i.gramsText.trim()])]);

/** Add, change, delete or log one recipe. Route: no parameter = a new recipe; `id` = an existing one. */
export function RecipeScreen({ api, foods, diary }: { api: RecipesApi; foods: FoodsApi; diary: DiaryApi | null }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : null;
  const load = useCallback(() => (id ? api.get(id) : Promise.resolve(null)), [api, id]);
  const loaded = useLoad(load, `${id}`);
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/receptai'));
  const back = <BackButton onPress={goBack} />;
  const title = id ? r.editTitle : r.addTitle;

  if (loaded.state.kind === 'loading') {
    return (
      <Screen title={title} top={back} bottomSafeArea>
        <ScreenState kind="loading" />
      </Screen>
    );
  }
  if (loaded.state.kind === 'error') {
    return (
      <Screen title={title} top={back} bottomSafeArea>
        <FoodsFailure reason={loaded.state.reason === 'conflict' ? 'failed' : loaded.state.reason} onRetry={loaded.reload} titles={{ offline: lt.foods.search.offlineTitle, auth: lt.foods.search.authTitle, failed: r.loadFailedTitle }} />
      </Screen>
    );
  }
  if (id && !loaded.state.data) {
    return (
      <Screen title={title} top={back} bottomSafeArea>
        <ScreenState kind="empty" title={r.notFoundTitle} hint={r.notFoundHint} actionLabel={r.title} onAction={goBack} />
      </Screen>
    );
  }
  return <RecipeEditor api={api} foods={foods} diary={diary} initial={loaded.state.data} title={title} goBack={goBack} />;
}

/** Where the screen goes once leaving is allowed (nothing unsaved, or the person said "Išeiti"). */
/** The navigation action that was held back (browser / phone back), given to the navigator again once leaving is allowed. */
type HeldAction = Readonly<Record<string, unknown>>;
type Leave = { kind: 'back' } | { kind: 'recipe'; id: string } | { kind: 'action'; action: HeldAction };

function RecipeEditor({ api, foods, diary, initial, title, goBack }: { api: RecipesApi; foods: FoodsApi; diary: DiaryApi | null; initial: RecipeDetail | null; title: string; goBack: () => void }) {
  const router = useRouter();
  const navigation = useNavigation() as { dispatch(action: HeldAction): void };
  // the id of a new recipe is made once: pressing "Išsaugoti" again (or a retry) is the same recipe
  const recipeId = useRef(initial?.recipe.id ?? newId());
  const [saved, setSaved] = useState<RecipeDetail | null>(initial);
  const [form, setForm] = useState<Form>(() => formOf(initial));
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Exclude<RecipesErrorKind, 'conflict'> | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  // leaving with edits that are not saved asks first (the "Atgal" button, the browser's back and the phone's back all end up here)
  const [asking, setAsking] = useState(false);
  const [leave, setLeave] = useState<Leave | null>(null);
  const [pendingAction, setPendingAction] = useState<HeldAction | null>(null);

  const dirty = formKey(form) !== formKey(formOf(saved));
  const guard = dirty && !busy && leave === null;
  usePreventRemove(guard, ({ data }) => {
    setAsking(true);
    setPendingAction(data.action as unknown as HeldAction);
  });
  // leaving happens in an effect, after the guard has been switched off by the render that follows setLeave
  const left = useRef<Leave | null>(null);
  useEffect(() => {
    if (leave === null || left.current === leave) return; // once per decision (the functions below change on every render)
    left.current = leave;
    if (leave.kind === 'back') goBack();
    else if (leave.kind === 'recipe') router.replace({ pathname: '/receptas', params: { id: leave.id } });
    else navigation.dispatch(leave.action);
  }, [leave, goBack, router, navigation]);
  const back = <BackButton onPress={() => (guard ? setAsking(true) : setLeave({ kind: 'back' }))} />;
  const servings = parseAmountInput(form.servingsText, RECIPE_SERVINGS_MAX, 2);
  const finalWeight = form.finalText.trim() === '' ? null : parseAmountInput(form.finalText, RECIPE_WEIGHT_MAX, 1);
  const finalInvalid = form.finalText.trim() !== '' && finalWeight === null;
  const grams = useMemo(() => form.items.map((i) => parseAmountInput(i.gramsText, RECIPE_WEIGHT_MAX, 1)), [form.items]);
  const nameOk = form.name.trim() !== '';
  const itemsOk = form.items.length >= 1 && grams.every((g) => g !== null);
  const valid = nameOk && servings !== null && !finalInvalid && itemsOk;

  const set = (patch: Partial<Form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setFailure(null);
    setRefused(null);
  };
  const setItem = (itemId: string, gramsText: string) => set({ items: form.items.map((i) => (i.itemId === itemId ? { ...i, gramsText } : i)) });

  const pick = (food: ReferenceFood) => {
    setNotice(null);
    if (foodBasis(food) === 'ml') {
      // a drink (values per 100 ml) cannot be an ingredient: the database refuses it, and 1 ml is not 1 g
      setNotice(r.mlNotAllowed(food.name));
      return;
    }
    if (form.items.length >= RECIPE_ITEMS_MAX) {
      setNotice(r.tooManyIngredients);
      return;
    }
    set({ items: [...form.items, { itemId: newId(), kind: food.source, productId: food.id, name: food.name, gramsText: '' }] });
    setSearching(false);
  };

  const save = async () => {
    setSubmitted(true);
    if (!valid || busy || servings === null) return;
    setBusy(true);
    setFailure(null);
    setRefused(null);
    try {
      const detail = await api.save({
        id: recipeId.current,
        name: form.name.trim(),
        servings,
        finalWeightG: finalWeight,
        weighed: finalWeight !== null && form.weighed,
        items: form.items.map((i, n) => ({ itemId: i.itemId, kind: i.kind, productId: i.productId, name: i.name, grams: grams[n] as number })),
      });
      store.showNotice({ text: r.saved(detail.recipe.name) });
      if (!initial) {
        // a new recipe now exists: the screen reopens on it (so it can be changed, logged and survives a refresh)
        setSaved(detail);
        setForm(formOf(detail));
        setLeave({ kind: 'recipe', id: detail.recipe.id });
        return;
      }
      setSaved(detail);
      setForm(formOf(detail));
      setSubmitted(false);
    } catch (e) {
      const text = refusedText(e);
      if (text) setRefused(text);
      else setFailure(failureKind(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!saved || busy) return;
    setBusy(true);
    try {
      await api.setDeleted(saved.recipe.id, true);
      const { id, name } = { id: saved.recipe.id, name: saved.recipe.name };
      store.showNotice({
        text: r.deleted(name),
        onUndo: () => {
          api.setDeleted(id, false).then(
            () => store.showNotice({ text: r.restored(name) }),
            () => store.showNotice({ text: r.restoreFailed }),
          );
        },
      });
      setLeave({ kind: 'back' });
    } catch {
      setRefused(r.deleteFailed);
      setBusy(false);
    }
  };

  const saveError = failure ? <FoodsFailure reason={failure} onRetry={() => void save()} titles={{ offline: lt.foods.search.offlineTitle, auth: lt.foods.search.authTitle, failed: r.saveFailed }} /> : null;

  return (
    <Screen title={title} top={back} bottomSafeArea>
      {asking ? (
        <Card>
          <Text variant="h2" role="alert">
            {r.leaveTitle}
          </Text>
          <Text>{r.leaveHint}</Text>
          <Button
            label={r.leaveStay}
            onPress={() => {
              setAsking(false);
              setPendingAction(null);
            }}
            fullWidth
          />
          <Button label={r.leaveGo} variant="secondary" onPress={() => setLeave(pendingAction ? { kind: 'action', action: pendingAction } : { kind: 'back' })} fullWidth />
        </Card>
      ) : null}
      <Card>
        <TextField label={r.name} value={form.name} onChangeText={(name) => set({ name })} placeholder={r.namePlaceholder} maxLength={200} error={submitted && !nameOk ? r.nameNeeded : undefined} />
        <TextField
          label={r.servings}
          value={form.servingsText}
          onChangeText={(servingsText) => set({ servingsText })}
          inputMode="decimal"
          error={form.servingsText.trim() === '' || servings === null ? (submitted || form.servingsText.trim() !== '' ? r.servingsInvalid : undefined) : undefined}
        />
        <TextField
          label={r.finalWeight}
          value={form.finalText}
          onChangeText={(finalText) => set({ finalText, weighed: finalText.trim() === '' ? false : form.weighed })}
          inputMode="decimal"
          error={finalInvalid ? r.finalWeightInvalid : undefined}
        />
        <Text variant="small" tone="textMuted">
          {r.finalWeightHint}
        </Text>
        <Checkbox label={r.weighed} checked={finalWeight !== null && form.weighed} disabled={finalWeight === null} onChange={(weighed) => set({ weighed })} />
        <Text variant="small" tone="textMuted">
          {r.weighedHint}
        </Text>
      </Card>

      <Card>
        <Text variant="h2" role="heading" aria-level={2}>
          {r.ingredients}
        </Text>
        {form.items.length === 0 ? <Text tone="textMuted">{r.ingredientsEmpty}</Text> : null}
        {form.items.map((i, n) => (
          <View key={i.itemId} style={styles.ingredient} testID="recipe-ingredient">
            <Text variant="bodyStrong">{i.name || r.ingredientUnnamed}</Text>
            <View style={styles.ingredientRow}>
              <View style={styles.grams}>
                <TextField
                  label={r.ingredientGrams(i.name)}
                  hideLabel
                  value={i.gramsText}
                  onChangeText={(t) => setItem(i.itemId, t)}
                  inputMode="decimal"
                  placeholder="100"
                  error={(submitted || i.gramsText.trim() !== '') && grams[n] === null ? r.ingredientGramsInvalid : undefined}
                />
              </View>
              <Button label={r.removeShort} accessibilityLabel={r.ingredientRemove(i.name)} variant="secondary" icon="istrinti" onPress={() => set({ items: form.items.filter((x) => x.itemId !== i.itemId) })} />
            </View>
          </View>
        ))}
        {submitted && form.items.length === 0 ? (
          <Notice tone="error" role="alert">
            {r.ingredientsNeeded}
          </Notice>
        ) : null}
        {notice ? (
          <Notice tone="unclear" role="alert">
            {notice}
          </Notice>
        ) : null}
        {searching ? <ProductSearch foods={foods} title={r.searchTitle} onPick={pick} onClose={() => setSearching(false)} /> : <Button label={r.addIngredient} icon="irasyti" variant="secondary" onPress={() => setSearching(true)} fullWidth />}
        <Text variant="small" tone="textMuted">
          {r.ingredientsNote}
        </Text>
      </Card>

      <RecipeValuesCard values={saved?.values ?? null} unsaved={dirty && saved !== null} />

      {refused ? (
        <Notice tone="error" role="alert">
          {refused}
        </Notice>
      ) : null}
      {saveError}
      <Button label={busy ? r.saving : r.save} onPress={() => void save()} disabled={busy} fullWidth />

      {saved ? <RecipeLog diary={diary} recipe={saved} blocked={dirty} /> : null}

      {saved ? <Button label={r.delete} icon="istrinti" variant="secondary" onPress={() => void remove()} disabled={busy} fullWidth /> : null}
    </Screen>
  );
}

type Mode = 'servings' | 'grams';

/** "Įrašyti į dieną": the saved recipe goes to the diary through log_meal (servings OR grams; the server does the arithmetic and says what is sure). */
function RecipeLog({ diary, recipe, blocked }: { diary: DiaryApi | null; recipe: RecipeDetail; blocked: boolean }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ valgis?: string; diena?: string }>();
  const { day, setDay } = useOpenDay(params.diena);
  const today = useToday();
  const [meal, setMeal] = useState<MealId>(() => (isMealId(params.valgis) ? params.valgis : defaultMealForHour(localHour(new Date()))));
  const [mode, setMode] = useState<Mode>('servings');
  const [text, setText] = useState('1');
  const submit = useRef({ clientId: newId(), batchId: newId() });
  const [busy, setBusy] = useState(false);
  const [needAmount, setNeedAmount] = useState(false);
  const [failure, setFailure] = useState<DiaryErrorKind | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ existing: DiaryEntry | null } | null>(null);

  const count = mode === 'servings' ? parseAmountInput(text, COUNT_MAX, 2) : null;
  const gramsValue = mode === 'grams' ? parseAmountInput(text, GRAMS_MAX, 1) : null;
  const amount = mode === 'servings' ? count : gramsValue;
  const empty = recipe.ingredients.length === 0;
  const amountText = amount === null ? null : mode === 'servings' ? `${formatNumber(amount, 2)} × ${r.servingWord}` : formatGrams(amount, 1);

  const choose = (next: Mode) => {
    setMode(next);
    setText(next === 'servings' ? '1' : '');
    setNeedAmount(false);
    setRefused(null);
  };

  const send = async () => {
    if (busy || !diary || blocked || empty) return;
    if (amount === null) {
      setNeedAmount(true);
      return;
    }
    setBusy(true);
    setFailure(null);
    setRefused(null);
    setConflict(null);
    try {
      const [entry] = await diary.logMeal({
        batchId: submit.current.batchId,
        localDate: day,
        meal,
        items: [mode === 'servings' ? { clientId: submit.current.clientId, recipeId: recipe.recipe.id, portionCount: amount } : { clientId: submit.current.clientId, recipeId: recipe.recipe.id, grams: amount }],
      });
      if (!entry) throw new DiaryError('failed');
      // after "Įrašyta" a new press is a new entry; after a failure the ids stay (a retry never makes a second one)
      submit.current = { clientId: newId(), batchId: newId() };
      store.showNotice({
        text: `${lt.live.logged(entry.name, entryAmountText(entry), lt.meals[entry.meal], dayWord(entry.localDate, today))} ${r.logFindIt}`,
        onUndo: () => {
          diary.setDeleted(entry.id, true).then(
            () => store.showNotice({ text: lt.live.undone }),
            () => store.showNotice({ text: lt.live.undoFailed }),
          );
        },
      });
      router.navigate({ pathname: '/', params: entry.localDate === localDate(new Date()) ? {} : { diena: entry.localDate } });
    } catch (e) {
      if (e instanceof DiaryError && e.kind === 'conflict') setConflict({ existing: e.existing });
      else if (e instanceof DiaryError && e.reason && e.reason in r.logRefused) setRefused(r.logRefused[e.reason as keyof typeof r.logRefused]);
      else setFailure(e instanceof DiaryError ? e.kind : 'failed');
    } finally {
      setBusy(false);
    }
  };

  if (!diary) return null;
  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {r.logTitle}
      </Text>
      <DayBanner label={r.logDayLabel} day={day} today={today} onToday={() => setDay(today)} />
      <View style={styles.chips}>
        <Chip label={r.logByServings} selected={mode === 'servings'} onPress={() => choose('servings')} />
        <Chip label={r.logByGrams} selected={mode === 'grams'} onPress={() => choose('grams')} />
      </View>
      <TextField
        label={mode === 'servings' ? r.logServings : r.logGrams}
        value={text}
        onChangeText={(t) => {
          setText(t);
          setNeedAmount(false);
          setRefused(null);
        }}
        inputMode="decimal"
        error={needAmount ? r.logNeedAmount : text.trim() !== '' && amount === null ? (mode === 'servings' ? r.logServingsInvalid : r.logGramsInvalid) : undefined}
      />
      <MealPicker value={meal} onChange={setMeal} />
      {blocked ? <Text tone="unclear">{r.logNeedSave}</Text> : null}
      {empty ? <Text tone="unclear">{r.logNoIngredients}</Text> : null}
      {amountText ? <Text variant="bodyStrong" role="status">{r.logSummary(amountText, lt.meals[meal], dayWord(day, today))}</Text> : null}
      {refused ? (
        <Notice tone="error" role="alert">
          {refused}
        </Notice>
      ) : null}
      {failure ? <FoodsFailure reason={failure === 'conflict' ? 'failed' : failure} onRetry={() => void send()} /> : null}
      {conflict ? (
        <ConflictCard
          existing={conflict.existing}
          today={today}
          onKeep={() => setConflict(null)}
          onFix={() => conflict.existing && router.navigate({ pathname: '/', params: { diena: conflict.existing.localDate, taisyti: conflict.existing.id } })}
        />
      ) : null}
      <Button label={busy ? r.logSending : r.logSubmit} onPress={() => void send()} disabled={busy || blocked || empty} fullWidth />
    </Card>
  );
}

const styles = StyleSheet.create({
  ingredient: { gap: SPACE.xs },
  ingredientRow: { flexDirection: 'row', gap: SPACE.sm, alignItems: 'flex-start' },
  grams: { flex: 1, minHeight: MIN_TOUCH },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
});
