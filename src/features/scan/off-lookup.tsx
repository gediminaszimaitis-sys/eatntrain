import { useRouter } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import type { OffApi } from '@/data/off-foods';
import type { LookupAnswer } from '@/domain/off-food';
import { useLoad } from '@/features/diary/use-load';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';
import type { GoodCode } from './scan-panel';

type Names = { name: string | null; brand: string | null };

/**
 * The code is not among the person's own products: ask Open Food Facts (through the function). Every answer has its own text and,
 * whatever the answer, the person can still add the product by hand or from a label (with the same code).
 */
export function OffLookup({ off, code, carry, onAddToExisting }: { off: OffApi; code: GoodCode; carry: Record<string, string>; onAddToExisting: () => void }) {
  const router = useRouter();
  const ask = useCallback(() => off.lookup(code.code), [off, code.code]);
  const result = useLoad(ask, code.code);
  const s = lt.scan;
  const answer = result.state.kind === 'ready' ? result.state.data : null;

  // A product that was found goes on to its page (grams field, meal and day kept, method = barcode).
  const foundId = answer?.status === 'found' ? answer.food.id : null;
  // an old copy that could not be refreshed: the reason goes on, so the product page can say it (the page reads the product again by its id)
  const oldBecause = answer?.status === 'found' && answer.stale ? (answer.refresh ?? 'other') : null;
  useEffect(() => {
    if (foundId) router.replace({ pathname: `/produktas/${foundId}`, params: { ...carry, budas: 'kodas', ...(oldBecause ? { senas: oldBecause } : {}) } });
    // carry is a new object on every draw: only the product decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foundId, oldBecause, router]);

  const own = (names: Names | null, nuo: 'etikete' | 'ranka') =>
    router.replace({
      pathname: '/mano-produktas',
      // only the name, the maker and the code go on: never a number from Open Food Facts
      params: { kodas: code.code, nuo, ...(names?.name ? { vardas: names.name } : {}), ...(names?.brand ? { gamintojas: names.brand } : {}), ...carry },
    });

  const manual = (names: Names | null, withPhoto: boolean) => (
    <View style={styles.wrap}>
      {withPhoto ? <Button label={s.labelButton} icon="camera-outline" onPress={() => own(names, 'etikete')} fullWidth /> : null}
      <Button label={s.handButton} icon="create-outline" variant={withPhoto ? 'secondary' : 'primary'} onPress={() => own(names, 'ranka')} fullWidth />
      <Button label={s.addToExisting} icon="link-outline" variant="secondary" onPress={onAddToExisting} fullWidth />
    </View>
  );

  if (result.state.kind === 'loading') {
    return (
      <>
        <ScreenState kind="loading" />
        <Text tone="textMuted" role="status">{s.lookingUp}</Text>
        <Text variant="caption" tone="textMuted">{s.lookingUpHint}</Text>
      </>
    );
  }
  if (result.state.kind === 'error') {
    return (
      <>
        <FoodsFailure
          reason={result.state.reason === 'conflict' ? 'failed' : result.state.reason}
          onRetry={result.reload}
          titles={{ offline: s.offlineTitle, auth: s.authTitle, failed: s.failedTitle }}
        />
        {manual(null, false)}
      </>
    );
  }
  const a = answer as LookupAnswer;
  if (a.status === 'found') {
    return (
      <>
        <ScreenState kind="loading" />
        <Text tone="textMuted" role="status">{s.offFoundTitle}</Text>
      </>
    );
  }
  const card = (title: string, hint: string, names: Names | null, opts: { retry?: boolean; photo: boolean }) => (
    <>
      <Card>
        <Text variant="h2" role="alert">{title}</Text>
        <Text tone="textMuted">{hint}</Text>
        {names?.name ? <Text variant="strong">{names.name}</Text> : null}
        {names?.brand ? <Text tone="textMuted">{names.brand}</Text> : null}
        {opts.photo && names?.name ? <Text variant="caption" tone="textMuted">{s.prefillHint}</Text> : null}
        {opts.retry ? <Button label={s.retry} icon="refresh" variant="secondary" onPress={result.reload} fullWidth /> : null}
      </Card>
      {manual(names, opts.photo)}
    </>
  );
  switch (a.status) {
    case 'not_found':
    case 'internal_code':
      return card(s.notFoundAllTitle, s.notFoundAllHint, null, { photo: true });
    case 'needs_label':
      return card(s.needsLabelTitle, a.why === 'liquid' ? s.needsLabelLiquid : a.why === 'liquid-sets-differ' ? s.needsLabelSetsDiffer : a.why === 'no_name' ? s.needsLabelNoName : s.needsLabelUnknown, a, { photo: true });
    case 'no_values':
      return card(s.noValuesTitle, s.noValuesHint, a, { photo: true });
    case 'conflict':
      return card(s.conflictTitle, s.conflictHint, a, { photo: true });
    case 'rate_limited':
      return card(s.limitTitle, s.limitHint(a.retryAfter), null, { retry: true, photo: true });
    case 'off_unavailable':
      return card(s.offDownTitle, s.offDownHint, null, { retry: true, photo: true });
    case 'bad_reply':
      return card(s.badReplyTitle, s.badReplyHint, null, { photo: true });
    case 'not_configured':
      return card(s.notConfiguredTitle, s.notConfiguredHint, null, { photo: true });
  }
}

const styles = StyleSheet.create({ wrap: { gap: SPACING.sm } });
