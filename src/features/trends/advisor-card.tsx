import { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import type { AdvisorApi } from '@/data/advisor';
import type { TargetsApi } from '@/data/targets';
import {
  adaptTargets, MIN_COUNTED_LONG, MIN_COUNTED_SHORT, MIN_WEIGH_IN_DAYS, MIN_WEIGH_SPAN_DAYS, renderReason, renderWindow, weeklyInputsJson,
  type AdaptInput, type AdaptResult, type Suggestion,
} from '@/domain/adapt';
import { formatKcal, formatNumber, formatGrams, formatMl, formatSigned } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { useToday } from '@/features/diary/describe';
import { useLoad, useRefreshOnFocus } from '@/features/diary/use-load';
import { dateShort } from '@/features/eat/day-label';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { SPACING } from '@/theme/layout';
import { dismissForThisWeek, isDismissed, showAgain } from './advisor-dismiss';

const t = lt.advisor.card;
type SaveFailure = 'offline' | 'auth' | 'failed';

/**
 * Pokytis: "Siūlomas naujas tikslas" (A2). The numbers come from src/domain/adapt.ts (a formula, not AI). Nothing is written until the person
 * confirms; "Atmesti" is remembered on this device until next Monday.
 */
export function AdvisorCard({ advisor, targets }: { advisor: AdvisorApi; targets: Pick<TargetsApi, 'saveCalculated'> }) {
  const today = useToday();
  const load = useCallback(() => advisor.load(today), [advisor, today]);
  const { state, reload } = useLoad(load, today, { keepOnReload: true });
  useRefreshOnFocus(reload);
  const input = state.kind === 'ready' ? state.data : null;
  const result = useMemo(() => (input ? adaptTargets(input) : null), [input]);

  const [dismissed, setDismissed] = useState(() => isDismissed(today));
  const [done, setDone] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const busy = useRef(false);

  const confirm = async (s: Suggestion) => {
    if (busy.current) return; // two taps make one save
    busy.current = true;
    setFailure(null);
    setSaving(true);
    try {
      // the same write as the goal calculator's: today's row is made, or (a retry) changed to the very same values: never two rows
      await targets.saveCalculated(
        { kcal: s.kcal, proteinG: s.proteinG, fatG: s.fatG, carbsG: s.carbsG, waterMl: s.waterMl, reason: renderReason(s, lt.advisor.adapt), source: 'auto', inputs: weeklyInputsJson(s) },
        today,
      );
      setDone(s.kcal);
    } catch (e) {
      const kind = (e as { kind?: unknown } | null)?.kind;
      setFailure(kind === 'offline' || kind === 'auth' ? kind : 'failed');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {t.title}
      </Text>
      {state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
      {state.kind === 'error' ? (
        <FoodsFailure
          reason={state.reason === 'conflict' ? 'failed' : state.reason}
          onRetry={reload}
          titles={{ offline: t.loadOffline, auth: t.loadAuth, failed: t.loadFailed }}
          retryLabel={t.loadRetry}
        />
      ) : null}
      {done !== null ? (
        <View style={styles.gap} accessibilityLiveRegion="polite">
          <Notice tone="ok" variant="strong" role="status">
            {t.doneTitle}
          </Notice>
          <Text>{t.done(formatKcal(done))}</Text>
        </View>
      ) : null}
      {done === null && input && result ? (
        <Body
          result={result}
          input={input}
          dismissed={dismissed}
          saving={saving}
          failure={failure}
          onConfirm={(s) => void confirm(s)}
          onDismiss={() => {
            dismissForThisWeek(today);
            setDismissed(true);
          }}
          onShowAgain={() => {
            showAgain();
            setDismissed(false);
          }}
        />
      ) : null}
    </Card>
  );
}

function Body({ result, input, dismissed, saving, failure, onConfirm, onDismiss, onShowAgain }: {
  result: AdaptResult; input: AdaptInput; dismissed: boolean; saving: boolean; failure: SaveFailure | null;
  onConfirm: (s: Suggestion) => void; onDismiss: () => void; onShowAgain: () => void;
}) {
  switch (result.status) {
    case 'no_target':
      return <Text tone="textMuted">{t.noTarget}</Text>;
    case 'too_soon':
      return <Text tone="textMuted">{t.tooSoon(dateShort(result.availableFrom))}</Text>;
    case 'insufficient': {
      const c = result.counts;
      return (
        <View style={styles.gap}>
          <Text variant="strong">{t.insufficientTitle}</Text>
          <Text tone="textMuted">{t.insufficientIntro}</Text>
          {result.reasons.map((r) => (
            <Text key={r}>
              {'• ' +
                (r === 'few_days'
                  ? t.fewDays(c.counted28, c.counted14, MIN_COUNTED_LONG, MIN_COUNTED_SHORT)
                  : r === 'few_weights'
                  ? t.fewWeights(c.weighIns, c.weighSpanDays, MIN_WEIGH_IN_DAYS, MIN_WEIGH_SPAN_DAYS)
                  : r === 'no_start_weight'
                  ? t.noStartWeight
                  : r === 'no_profile'
                  ? t.noProfile
                  : t.implausible(formatNumber(c.tdeeEstimate ?? 0)))}
            </Text>
          ))}
        </View>
      );
    }
    case 'ok_no_change':
      return (
        <View style={styles.gap}>
          <Notice tone="ok" variant="strong">{t.fitsTitle}</Notice>
          <Text>{renderWindow(result.evidence, lt.advisor.adapt)}</Text>
          <Text>{t.fits(formatNumber(result.evidence.avgKcal), formatNumber(result.evidence.tdee), formatNumber(result.idealKcal), formatNumber(result.kcal))}</Text>
        </View>
      );
    case 'suggest': {
      if (dismissed) {
        return (
          <View style={styles.gap}>
            <Text tone="textMuted">{t.dismissed}</Text>
            <Button label={t.showAgain} variant="secondary" onPress={onShowAgain} fullWidth />
          </View>
        );
      }
      const s = result;
      const manual = input.target?.source !== 'auto';
      const diff = s.kcal - s.previousKcal;
      return (
        <View style={styles.gap}>
          <Text variant="strong">{t.kcalChange(formatNumber(s.previousKcal), formatNumber(s.kcal), formatSigned(diff))}</Text>
          <Text>{renderReason(s, lt.advisor.adapt)}</Text>
          <Text variant="captionStrong" tone="textMuted">
            {t.willSave}
          </Text>
          <Text>{`${t.kcal}: ${formatKcal(s.kcal)}`}</Text>
          <Text>{`${t.protein}: ${s.proteinG === null ? lt.common.unknown : formatGrams(s.proteinG, 1)}`}</Text>
          <Text>{`${t.fat}: ${s.fatG === null ? lt.common.unknown : formatGrams(s.fatG, 1)}`}</Text>
          <Text>{`${t.carbs}: ${s.carbsG === null ? lt.common.unknown : formatGrams(s.carbsG, 1)}`}</Text>
          <Text>{`${t.water}: ${s.waterMl === null ? lt.common.unknown : formatMl(s.waterMl)} (${t.waterSame})`}</Text>
          <Text variant="caption" tone="textMuted">
            {manual ? t.manualNote : t.autoNote}
          </Text>
          {s.macrosClamp === 'fat_cut' ? <Notice variant="caption">{t.fatCut}</Notice> : null}
          {s.macrosClamp === 'protein_over_kcal' ? <Notice variant="caption">{t.proteinOverKcal}</Notice> : null}
          <Text variant="caption" tone="textMuted">
            {t.unsaved}
          </Text>
          <Text variant="caption" tone="textMuted">
            {lt.goalCalc.medical}
          </Text>
          {failure ? (
            <View style={styles.gap}>
              <Notice tone="danger" role="alert">
                {(failure === 'offline' ? t.failOffline : failure === 'auth' ? t.failAuth : t.failFailed)}
              </Notice>
            </View>
          ) : null}
          <Button label={saving ? t.saving : failure ? t.failRetry : t.confirm} onPress={() => onConfirm(s)} disabled={saving} fullWidth />
          <Button label={t.dismiss} variant="secondary" onPress={onDismiss} disabled={saving} fullWidth />
        </View>
      );
    }
  }
}

const styles = StyleSheet.create({ gap: { gap: SPACING.sm } });
