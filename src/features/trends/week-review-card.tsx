import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Card } from '@/components/card';
import { NoteLine } from '@/components/note-line';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import type { WeekReviewApi } from '@/data/advisor';
import { hasWeekData, renderWeekReview, weekNumbers, weekReview, type TargetSegment, type WeekInput } from '@/domain/week-review';
import { formatGrams, formatKcal, formatMl, formatNumber, formatSigned } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { useToday } from '@/features/diary/describe';
import { useLoad, useRefreshOnFocus } from '@/features/diary/use-load';
import { dateShort } from '@/features/eat/day-label';
import { FoodsFailure } from '@/features/foods/foods-failure';
import { HAIR, RADII, SPACE } from '@/theme/shapes';
import { MIN_TOUCH } from '@/theme/layout';
import { useTokens } from '@/theme/theme-override';

const t = lt.advisor.weekCard;

/** "2 000 kcal (vasario 22 d. – vasario 23 d.); 2 135 kcal (…)": the targets of a week as a numbered list of stretches. */
const segmentList = (segments: readonly TargetSegment[]): string =>
  segments.map((g) => t.targetSegment(g.kcal === null ? lt.common.unknown : formatKcal(g.kcal), dateShort(g.from), dateShort(g.to))).join('; ');

/**
 * Pokytis: "Savaitės apžvalga" (A5): the last completed week (Monday–Sunday, Vilnius): ONE trend, ONE problem, ONE action, all from the same numbers
 * (src/domain/week-review.ts, a formula, not AI). It only reads; nothing is written and nothing is changed by it (the goal changes only in the A2 card, on confirming).
 */
export function WeekReviewCard({ api }: { api: WeekReviewApi }) {
  const today = useToday();
  const load = useCallback(() => api.load(today), [api, today]);
  const { state, reload } = useLoad(load, today, { keepOnReload: true });
  useRefreshOnFocus(reload);
  const input = state.kind === 'ready' ? state.data : null;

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
      {input ? <Body input={input} /> : null}
    </Card>
  );
}

function Body({ input }: { input: WeekInput }) {
  const [open, setOpen] = useState(false);
  const review = useMemo(() => weekReview(input), [input]);
  const rendered = useMemo(() => renderWeekReview(review, lt.advisor.week), [review]);
  const numbers = useMemo(() => weekNumbers(input), [input]);
  const any = useMemo(() => hasWeekData(input), [input]);
  const tok = useTokens();

  if (!any) {
    return (
      <View style={styles.gap}>
        <Text variant="bodyStrong">{t.empty}</Text>
        <Text tone="textMuted">{t.emptyHint}</Text>
      </View>
    );
  }

  const w = review.week;
  const ex = numbers.summary.excluded;
  const adapt = lt.advisor.adapt;
  const why = [
    ex.unknownKcal > 0 ? adapt.excludedUnknown(ex.unknownKcal) : null,
    ex.notLogged > 0 ? adapt.excludedNotLogged(ex.notLogged) : null,
    ex.tinyDay > 0 ? adapt.excludedTinyDay(ex.tinyDay) : null,
    ex.noEntries > 0 ? adapt.excludedNoEntries(ex.noEntries) : null,
  ].filter((x): x is string => x !== null);
  const prev = review.previous;

  return (
    <View style={styles.gap}>
      <Text tone="textMuted" testID="week-range">
        {t.range(dateShort(w.start), dateShort(w.end))}
      </Text>
      <Line label={t.trendLabel} text={rendered.trend} />
      <Line label={t.problemLabel} text={rendered.problem} />
      <Line label={t.actionLabel} text={rendered.action} />
      {numbers.missing.target ? <NoteLine icon="informacija" text={t.missingTarget} /> : null}
      {numbers.missing.goal ? <NoteLine icon="informacija" text={t.missingGoal} /> : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? t.howHide : t.howShow}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={[styles.toggle, { borderColor: tok.color.primary }]}
      >
        <Text variant="bodyStrong" style={[styles.toggleText, { color: tok.color.primary }]}>
          {open ? t.howHide : t.howShow}
        </Text>
        <Icon name={open ? 'aukstyn' : 'zemyn'} size={22} color={tok.color.primary} />
      </Pressable>
      {open ? (
        <View style={styles.gap}>
          <Text variant="small" tone="textMuted">
            {t.howIntro}
          </Text>
          <Text>{t.days(numbers.summary.counted, ex.days, why.join(', '))}</Text>
          <Text>
            {numbers.avgKcal === null
              ? t.avgKcalNone
              : t.avgKcal(formatKcal(numbers.avgKcal), numbers.targetKcal === null ? null : formatKcal(numbers.targetKcal))}
          </Text>
          {numbers.avgDeviationKcal !== null ? <Text>{t.deviation(formatSigned(numbers.avgDeviationKcal))}</Text> : null}
          {numbers.countedDaysWithoutTarget > 0 ? <Text>{t.daysWithoutTarget(numbers.countedDaysWithoutTarget)}</Text> : null}
          {numbers.targetSegments.length >= 2 ? <Text testID="week-targets">{t.targetsChanged(numbers.targetSegments.length, segmentList(numbers.targetSegments))}</Text> : null}
          {numbers.previousTargetSegments.length >= 2 ? <Text>{t.previousTargetsChanged(numbers.previousTargetSegments.length, segmentList(numbers.previousTargetSegments))}</Text> : null}
          <Text>
            {numbers.protein === null
              ? t.proteinNone
              : t.protein(formatGrams(numbers.protein.avgG), numbers.protein.days, numbers.targetProteinG === null ? null : formatGrams(numbers.targetProteinG))}
          </Text>
          <Text>{t.unknown(numbers.unknownEntries, numbers.entries)}</Text>
          <Text>
            {numbers.water === null
              ? t.waterNone
              : t.water(formatMl(numbers.water.avgMl), numbers.water.days, numbers.targetWaterMl === null ? null : formatMl(numbers.targetWaterMl))}
          </Text>
          <Text>
            {numbers.changeKg === null
              ? t.weightNone(numbers.weighIns)
              : t.weight(
                  `${formatSigned(numbers.changeKg, 1)}${'\u00a0'}kg`,
                  numbers.expectedKg === null ? null : `${formatSigned(numbers.expectedKg, 1)}${'\u00a0'}kg`,
                  numbers.weighIns,
                )}
          </Text>
          <Text>{t.previous(prev.countedDays, prev.avgKcal === null ? null : formatNumber(prev.avgKcal))}</Text>
          <Text variant="small" tone="textMuted">
            {lt.goalCalc.medical}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function Line({ label, text }: { label: string; text: string }) {
  return (
    <View style={styles.line}>
      <Text variant="smallStrong" tone="textMuted">
        {label}
      </Text>
      <Text>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: SPACE.sm },
  line: { gap: HAIR },
  toggle: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, borderWidth: 2, borderRadius: RADII.card, paddingHorizontal: SPACE.lg },
  toggleText: { flex: 1 },
});
