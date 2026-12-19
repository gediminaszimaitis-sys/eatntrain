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
import type { DiaryApi } from '@/data/diary';
import { FoodsError, type FoodsApi, type FoodsErrorKind } from '@/data/foods';
import { LogForm } from '@/features/diary/log-form';
import { store } from '@/mock/store';
import { originText } from '@/features/own-foods/own-food-form';
import type { ReferenceFood } from '@/domain/reference-food';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import { FoodsFailure } from './foods-failure';

type State =
  | { kind: 'loading' }
  | { kind: 'found'; food: ReferenceFood }
  | { kind: 'missing' }
  | { kind: 'error'; reason: FoodsErrorKind };

function Row({ label, hint, value, unit, decimals, indent }: { label: string; hint?: string; value: number | null; unit: string; decimals: number; indent?: boolean }) {
  return (
    <View style={styles.row}>
      <View style={[styles.flex, indent ? styles.indent : null]}>
        <Text>{label}</Text>
        {hint ? (
          <Text variant="caption" tone="textMuted">
            {hint}
          </Text>
        ) : null}
      </View>
      <Text variant="strong">{value === null ? lt.common.unknown : `${formatNumber(value, decimals)} ${unit}`}</Text>
    </View>
  );
}

/** One USDA product with all eight values per 100 g and, when signed in, the form that logs it to the diary. */
export function LiveProductScreen({ api, diary }: { api: FoodsApi; diary?: DiaryApi | null }) {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [attempt, setAttempt] = useState(0);
  const key = `${attempt}:${id}`;
  const [answer, setAnswer] = useState<{ key: string; state: State } | null>(null);
  const state: State = answer?.key === key ? answer.state : { kind: 'loading' };
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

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
          () => store.showNotice({ text: lt.own.restoreFailed }),
        );
      },
    });
    goBack();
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
  const anyUnknown = Object.values(v).some((x) => x === null);
  return (
    <Screen title={food.name} top={back} bottomSafeArea>
      <Card>
        <Text variant="h2">{p.live.per100Title}</Text>
        <Row label={p.kcal} value={v.kcal} unit={lt.units.kcal} decimals={0} />
        <Row label={p.live.protein} value={v.protein} unit={lt.units.g} decimals={1} />
        <Row label={p.live.fat} value={v.fat} unit={lt.units.g} decimals={1} />
        <Row label={p.live.satFat} value={v.satFat} unit={lt.units.g} decimals={1} indent />
        <Row label={p.live.carbs} hint={p.live.withoutFibre} value={v.carbs} unit={lt.units.g} decimals={1} />
        <Row label={p.live.sugar} value={v.sugar} unit={lt.units.g} decimals={1} indent />
        <Row label={p.live.fiber} value={v.fiber} unit={lt.units.g} decimals={1} />
        <Row label={p.live.salt} value={v.salt} unit={lt.units.g} decimals={2} />
        {food.source === 'own' ? <Row label={lt.own.fields.alcohol.replace(' (g)', '')} value={food.own?.alcohol ?? null} unit={lt.units.g} decimals={1} /> : null}
        {anyUnknown ? (
          <Text variant="caption" tone="textMuted">
            {p.unknownNote}
          </Text>
        ) : null}
      </Card>
      {food.source === 'own' && food.own ? (
        <Card>
          <Tag label={lt.own.tag} icon="person-outline" />
          <Text variant="strong">{originText(food.own.origin, food.own.verified)}</Text>
          {food.own.brand ? <Text tone="textMuted">{food.own.brand}</Text> : null}
          {food.own.form ? <Text tone="textMuted">{lt.own.form[food.own.form]}</Text> : null}
          {own ? (
            <>
              <Button label={lt.own.editButton} icon="create-outline" variant="secondary" onPress={() => router.push({ pathname: '/mano-produktas', params: { id: food.id } })} fullWidth />
              <Button label={lt.own.deleteButton} icon="trash-outline" variant="secondary" onPress={() => void removeOwn(own, food.id, food.name)} fullWidth />
              <Text variant="caption" tone="textMuted">
                {lt.own.deleteNote}
              </Text>
            </>
          ) : null}
        </Card>
      ) : null}
      {food.doubtful && !(food.note && /etiket/i.test(food.note)) ? <Text>{'⚠ ' + p.live.doubtful}</Text> : null}
      {food.note ? (
        <Card>
          <Text variant="captionStrong" tone="textMuted">
            {p.live.note}
          </Text>
          <Text>{food.note}</Text>
        </Card>
      ) : null}
      {food.source === 'own' ? null : (
        <Card>
          <Text variant="captionStrong" tone="textMuted">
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
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm, minHeight: 32 },
  flex: { flex: 1 },
  indent: { paddingLeft: SPACING.md },
});
