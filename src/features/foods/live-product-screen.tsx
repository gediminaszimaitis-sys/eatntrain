import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Tag } from '@/components/tag';
import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import type { DiaryApi } from '@/data/diary';
import { FoodsError, type FoodsApi, type FoodsErrorKind } from '@/data/foods';
import { OwnFoodsError } from '@/data/own-foods';
import { showBarcode } from '@/domain/barcode';
import { LogForm } from '@/features/diary/log-form';
import { store } from '@/mock/store';
import { originText } from '@/features/own-foods/own-food-form';
import { foodBasis, type ReferenceFood } from '@/domain/reference-food';
import type { OffFood } from '@/domain/off-food';
import { formatNumber } from '@/i18n/format';
import { markOf } from '@/domain/off-food';
import { OffCard } from './off-card';
import { PlausibilityCard } from './plausibility-card';
import { FoodMacroLine } from './food-macro-line';
import { TranslatedMark } from './translated-mark';
import { displayName } from '@/domain/translated-name';
import { lt } from '@/i18n/lt';

import { useRefreshOnFocus } from '@/features/diary/use-load';
import { FoodsFailure } from './foods-failure';
import { SPACE } from '@/theme/shapes';

type State =
  | { kind: 'loading' }
  | { kind: 'found'; food: ReferenceFood }
  | { kind: 'missing' }
  | { kind: 'error'; reason: FoodsErrorKind };

/** Why the scanner could not refresh an old copy (a known reason only; anything else in the link is ignored). */
const REFRESH_REASONS = ['rate_limited', 'off_unavailable', 'bad_reply', 'not_configured', 'other'];
const withRefresh = (food: OffFood, reason: unknown): OffFood =>
  typeof reason === 'string' && REFRESH_REASONS.includes(reason) && food.off.stale ? { ...food, off: { ...food.off, refresh: reason } } : food;

function Row({ label, hint, value, unit, decimals, indent, prefix = '' }: { label: string; hint?: string; value: number | null; unit: string; decimals: number; indent?: boolean; prefix?: string }) {
  return (
    <View style={styles.row}>
      <View style={[styles.flex, indent ? styles.indent : null]}>
        <Text>{label}</Text>
        {hint ? (
          <Text variant="small" tone="textMuted">
            {hint}
          </Text>
        ) : null}
      </View>
      <Text variant="bodyStrong">{value === null ? lt.common.unknown : `${prefix}${formatNumber(value, decimals)} ${unit}`}</Text>
    </View>
  );
}

/** One USDA product with all eight values per 100 g and, when signed in, the form that logs it to the diary. */
export function LiveProductScreen({ api, diary }: { api: FoodsApi; diary?: DiaryApi | null }) {
  const router = useRouter();
  const { id, valgis, diena, senas } = useLocalSearchParams<{ id: string; valgis?: string; diena?: string; senas?: string }>();
  // meal and day are kept when the person goes on to make their own product from the label
  const carry: Record<string, string> = { ...(typeof valgis === 'string' ? { valgis } : {}), ...(typeof diena === 'string' ? { diena } : {}) };
  const [attempt, setAttempt] = useState(0);
  const key = `${attempt}:${id}`;
  const [answer, setAnswer] = useState<{ key: string; state: State } | null>(null);
  const state: State = answer?.key === key ? answer.state : { kind: 'loading' };
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // the screen below another one stays mounted: when it comes back into view (after the scanner put a code on this product) it is read again
  useRefreshOnFocus(retry);

  useEffect(() => {
    let alive = true;
    api.get(String(id)).then(
      (food) => {
        if (alive) setAnswer({ key, state: food ? { kind: 'found', food } : { kind: 'missing' } });
      },
      (e: unknown) => {
        if (alive) setAnswer({ key, state: { kind: 'error', reason: e instanceof FoodsError ? e.kind : 'failed' } });
      },
    );
    return () => {
      alive = false;
    };
  }, [api, id, key]);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/produktai'));
  const back = <BackButton onPress={goBack} />;
  const p = lt.product;

  if (state.kind !== 'found') {
    return (
      <Screen title={p.title} top={back} bottomSafeArea>
        {state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
        {state.kind === 'missing' ? (
          <ScreenState kind="empty" title={p.notFoundTitle} hint={p.notFoundHint} actionLabel={lt.foods.title} onAction={goBack} />
        ) : null}
        {state.kind === 'error' ? (
          <FoodsFailure
            reason={state.reason}
            onRetry={retry}
            titles={{ offline: p.live.offlineTitle, auth: p.live.authTitle, failed: p.live.failedTitle }}
          />
        ) : null}
      </Screen>
    );
  }

  const removeOwn = async (api2: NonNullable<FoodsApi['own']>, foodId: string, name: string) => {
    try {
      await api2.setDeleted(foodId, true);
    } catch {
      store.showNotice({ text: lt.own.deleteFailed });
      return;
    }
    store.showNotice({
      text: lt.own.deleted(name),
      onUndo: () => {
        api2.setDeleted(foodId, false).then(
          () => store.showNotice({ text: lt.own.restored }),
          (e: unknown) => {
            if (e instanceof OwnFoodsError && e.kind === 'barcode-taken') {
              // the code was given to another product while this one was deleted: say so, and offer to bring it back without the code
              store.showNotice({
                warning: true,
                text: e.holder ? lt.own.restoreClash(e.holder.name) : lt.own.restoreClashUnknown,
                actionLabel: lt.own.restoreWithoutCode,
                onUndo: () => {
                  api2.setDeleted(foodId, false, { clearBarcode: true }).then(
                    () => store.showNotice({ text: lt.own.restored }),
                    () => store.showNotice({ text: lt.own.restoreFailed }),
                  );
                },
              });
              return;
            }
            store.showNotice({ text: lt.own.restoreFailed });
          },
        );
      },
    });
    goBack();
  };
  const removeCode = async (api2: NonNullable<FoodsApi['own']>, foodId: string) => {
    try {
      const updated = await api2.setBarcode(foodId, null);
      setAnswer({ key, state: { kind: 'found', food: updated } });
      store.showNotice({ text: lt.own.barcodeRemoved });
    } catch {
      store.showNotice({ warning: true, text: lt.own.barcodeRemoveFailed });
    }
  };
  const { food } = state;
  const own = food.source === 'own' ? api.own : undefined;
  if (food.source === 'own' && food.own?.deleted) {
    return (
      <Screen title={food.name} top={back} bottomSafeArea>
        <ScreenState kind="empty" title={lt.own.deletedTitle} hint={lt.own.deletedHint} actionLabel={lt.foods.title} onAction={goBack} />
      </Screen>
    );
  }
  const v = food.per100;
  // an Open Food Facts product may have an automatic Lithuanian name: shown as the title with a mark and the original
  const shown = food.source === 'off' ? displayName(food.name, food.nameLtAuto) : { title: food.name, original: null };
  // Open Food Facts marks ("<", "~", worked out from kJ / sodium) are shown next to the number, never dropped
  const mk = (field: Parameters<typeof markOf>[1]): { prefix: string; hint?: string } => {
    if (!food.off) return { prefix: '' };
    const m = markOf(food.off, field);
    return { prefix: m.prefix, ...(m.derived ? { hint: m.derived === 'from_kj' ? lt.off.fromKj : lt.off.fromSodium } : {}) };
  };
  const anyUnknown = Object.values(v).some((x) => x === null);
  return (
    <Screen title={shown.title} {...(shown.original !== null ? { titleLabel: lt.off.translatedLabel(shown.title, shown.original) } : {})} top={back} bottomSafeArea>
      {shown.original !== null ? <TranslatedMark original={shown.original} /> : null}
      {/* with the same Open Food Facts marks ("<", "~") as the table below; the table stays the full answer */}
      <FoodMacroLine food={food} testID="product-macro-line" />
      <Card>
        <Text variant="h2">{foodBasis(food) === 'ml' ? p.live.per100TitleMl : p.live.per100Title}</Text>
        <Row label={p.kcal} value={v.kcal} unit={lt.units.kcal} decimals={0} {...mk('kcal')} />
        <Row label={p.live.protein} value={v.protein} unit={lt.units.g} decimals={1} {...mk('protein')} />
        <Row label={p.live.fat} value={v.fat} unit={lt.units.g} decimals={1} {...mk('fat')} />
        <Row label={p.live.satFat} value={v.satFat} unit={lt.units.g} decimals={1} indent {...mk('sat_fat')} />
        <Row label={p.live.carbs} hint={mk('carbs').hint ?? p.live.withoutFibre} value={v.carbs} unit={lt.units.g} decimals={1} prefix={mk('carbs').prefix} />
        <Row label={p.live.sugar} value={v.sugar} unit={lt.units.g} decimals={1} indent {...mk('sugar')} />
        <Row label={p.live.fiber} value={v.fiber} unit={lt.units.g} decimals={1} {...mk('fiber')} />
        <Row label={p.live.salt} value={v.salt} unit={lt.units.g} decimals={2} {...mk('salt')} />
        {food.source === 'own' ? <Row label={lt.own.fields.alcohol.replace(' (g)', '')} value={food.own?.alcohol ?? null} unit={lt.units.g} decimals={1} /> : null}
        {anyUnknown ? (
          <Text variant="small" tone="textMuted">
            {p.unknownNote}
          </Text>
        ) : null}
      </Card>
      {/* the same warning for every source (USDA, own, Open Food Facts): impossible numbers are shown, never changed */}
      <PlausibilityCard food={food} />
      {food.source === 'own' && food.own ? (
        <Card>
          <Tag label={lt.own.tag} icon="profilis" />
          <Text variant="bodyStrong">{originText(food.own.origin, food.own.verified)}</Text>
          {food.own.brand ? <Text tone="textMuted">{food.own.brand}</Text> : null}
          {food.own.form ? <Text tone="textMuted">{lt.own.form[food.own.form]}</Text> : null}
          {food.own.barcode ? (
            <Text accessibilityLabel={lt.scan.codeLine(food.own.barcode)}>{lt.own.barcodeLine(showBarcode(food.own.barcode))}</Text>
          ) : null}
          {own ? (
            <>
              <Button
                label={food.own.barcode ? lt.own.barcodeChange : lt.own.barcodeAdd}
                icon="kodas"
                variant="secondary"
                onPress={() => router.push({ pathname: '/skenuoti', params: { produktui: food.id } })}
                fullWidth
              />
              {food.own.barcode ? <Button label={lt.own.barcodeRemove} icon="uzdaryti" variant="secondary" onPress={() => void removeCode(own, food.id)} fullWidth /> : null}
              <Button label={lt.own.editButton} icon="taisyti" variant="secondary" onPress={() => router.push({ pathname: '/mano-produktas', params: { id: food.id } })} fullWidth />
              <Button label={lt.own.deleteButton} icon="istrinti" variant="secondary" onPress={() => void removeOwn(own, food.id, food.name)} fullWidth />
              <Text variant="small" tone="textMuted">
                {lt.own.deleteNote}
              </Text>
            </>
          ) : null}
        </Card>
      ) : null}
      {food.doubtful && !(food.note && /etiket/i.test(food.note)) ? <Notice>{p.live.doubtful}</Notice> : null}
      {food.note ? (
        <Card>
          <Text variant="smallStrong" tone="textMuted">
            {p.live.note}
          </Text>
          <Text>{food.note}</Text>
        </Card>
      ) : null}
      {food.source === 'off' && food.off ? <OffCard food={withRefresh(food as OffFood, senas)} carry={carry} /> : null}
      {food.source === 'own' || food.source === 'off' ? null : (
        <Card>
          <Text variant="smallStrong" tone="textMuted">
            {p.source}
          </Text>
          <Text>{p.live.sourceValue(food.sourceVersion)}</Text>
        </Card>
      )}
      {diary ? <LogForm api={diary} food={food} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.sm, minHeight: 32 },
  flex: { flex: 1 },
  indent: { paddingLeft: SPACE.lg },
});
