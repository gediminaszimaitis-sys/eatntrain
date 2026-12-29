import { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { ChipRow } from '@/components/chip-row';
import { Tag } from '@/components/tag';
import { Text } from '@/components/text';
import { Notice } from '@/components/notice';
import { DiaryError, type DiaryApi } from '@/data/diary';
import { addDays } from '@/domain/dates';
import { canCopyTogether, COPY_MAX, entriesWord, firstCopyDay, isFutureDay, lastPlanDay, summarizeCopy } from '@/domain/copy';
import type { DiaryEntry } from '@/domain/diary';
import { MEAL_IDS, type MealId } from '@/domain/meals';
import { formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { dateLabel } from '@/features/eat/day-label';

import { dayWord, entryAmountText, newId } from './describe';
import { useLoad } from './use-load';
import { SPACE } from '@/theme/shapes';

export type CopyTarget = { date: string; meal: MealId | null };
export type Copied = { batchId: string; count: number; target: CopyTarget };

type Props = {
  api: DiaryApi;
  today: string;
  /** The entries to copy, in the order of the day. */
  sources: DiaryEntry[];
  title: string;
  /** Where the copy goes at first. */
  initial: CopyTarget;
  /** true: the person may change the day (and the meal, when `initial.meal` is not null). false: the target is fixed ("Kaip gruod. 19"). */
  choose: boolean;
  onClose: () => void;
  /** A source is gone (deleted elsewhere): the screen reloads its day. */
  onStale: () => void;
  onCopied: (copied: Copied) => void;
};

const SHOWN = 5;

/** What will be copied and where, shown BEFORE anything is written. "Pridėti" copies; nothing is added before it. */
export function CopyPanel({ api, today, sources, title, initial, choose, onClose, onStale, onCopied }: Props) {
  const [date, setDate] = useState(initial.date);
  const [meal, setMeal] = useState<MealId | null>(initial.meal);
  const [sending, setSending] = useState(false);
  // a second press before the screen has changed must not send again (state updates are not instant)
  const inFlight = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ids = useMemo(() => sources.map((e) => e.id), [sources]);
  const summary = useMemo(() => summarizeCopy(sources), [sources]);

  // One batch id per target: sending again after a lost answer gives back the same copies (no duplicates).
  const batchId = useMemo(() => newId(), [date, meal]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadPreview = useCallback(() => api.copyPreview(ids), [api, ids]);
  const preview = useLoad(loadPreview, ids.join(','));
  const loadTarget = useCallback(() => api.day(date), [api, date]);
  const target = useLoad(loadTarget, date, { keepOnReload: true });

  const future = isFutureDay(date, today);
  const min = firstCopyDay(today);
  const max = lastPlanDay(today);
  const tooMany = !canCopyTogether(sources.length);
  const previewRows = preview.state.kind === 'ready' ? preview.state.data : null;
  const gone = previewRows !== null && previewRows.some((r) => !r.canCopy);
  const cut = previewRows ? sources.filter((e) => previewRows.some((r) => r.sourceId === e.id && r.linkCut)) : [];
  const existing =
    target.state.kind === 'ready'
      ? target.state.data.entries.filter((e) => (meal === null ? true : e.meal === meal)).length
      : null;

  const send = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setProblem(null);
    try {
      const copies = await api.copyEntries({ batchId, sourceIds: ids, localDate: date, meal });
      onCopied({ batchId, count: copies.length, target: { date, meal } });
    } catch (e) {
      inFlight.current = false;
      setSending(false);
      if (e instanceof DiaryError && e.reason === 'source_not_found') {
        setProblem(lt.copy.gone);
        onStale();
      } else if (e instanceof DiaryError && e.kind === 'offline') setProblem(lt.copy.offline);
      else if (e instanceof DiaryError && e.kind === 'auth') setProblem(lt.copy.auth);
      else if (e instanceof DiaryError && e.kind === 'conflict') setProblem(lt.copy.conflict);
      else setProblem(lt.copy.failed);
    }
  };

  const word = entriesWord(summary.count);
  const quick = [
    { value: today, label: lt.copy.quickToday },
    { value: addDays(today, 1), label: lt.copy.quickTomorrow },
    { value: addDays(today, 7), label: lt.copy.quickWeek },
  ];

  return (
    <View style={styles.panel} testID="copy-panel">
      <Card>
        <Text variant="h2" role="heading" aria-level={3}>
          {title}
        </Text>

        {choose ? (
          <View style={styles.block}>
            <Text variant="bodyStrong">{lt.copy.target}</Text>
            <ChipRow options={quick} value={quick.find((q) => q.value === date)?.value ?? ''} onChange={setDate} label={lt.copy.target} />
            <View style={styles.row}>
              <IconButton icon="atgal" label={lt.copy.prevDay} disabled={date <= min} onPress={() => setDate(addDays(date, -1))} />
              <Text variant="bodyStrong" style={styles.flexCenter} accessibilityLiveRegion="polite">
                {dateLabel(date)}
              </Text>
              <IconButton icon="pirmyn" label={lt.copy.nextDay} disabled={date >= max} onPress={() => setDate(addDays(date, 1))} />
            </View>
            {initial.meal !== null ? (
              <>
                <Text variant="bodyStrong">{lt.copy.targetMeal}</Text>
                <ChipRow options={MEAL_IDS.map((m) => ({ value: m, label: lt.meals[m] }))} value={meal ?? initial.meal} onChange={setMeal} label={lt.copy.targetMeal} />
              </>
            ) : (
              <Text variant="small" tone="textMuted">
                {lt.copy.targetDayMeals}
              </Text>
            )}
          </View>
        ) : null}

        <Text variant="bodyStrong">{lt.copy.targetLine(dayWord(date, today), meal ? lt.meals[meal] : null)}</Text>
        {future ? (
          <View style={styles.block}>
            <Tag label={lt.copy.planTag} icon="diena" />
            <Text variant="small" tone="textMuted">
              {lt.copy.planHint}
            </Text>
          </View>
        ) : null}

        <Text variant="bodyStrong">{lt.copy.willAdd(summary.count, word)}</Text>
        <Text variant="small" tone="textMuted">
          {summary.kcal === null ? lt.copy.sumUnknown : lt.copy.sumKcal(formatKcal(summary.kcal))}
          {summary.known > 0 && summary.known < summary.count ? ` · ${lt.live.knownOf(summary.known, summary.count)}` : ''}
        </Text>
        <View>
          {sources.slice(0, SHOWN).map((e) => (
            <Text key={e.id} variant="small">
              {`${e.name} · ${entryAmountText(e)}`}
            </Text>
          ))}
          {sources.length > SHOWN ? (
            <Text variant="small" tone="textMuted">
              {lt.copy.moreEntries(sources.length - SHOWN)}
            </Text>
          ) : null}
        </View>

        {existing === null ? null : (
          <Text variant="small" tone="textMuted">
            {existing === 0 ? lt.copy.existingNone : (meal === null ? lt.copy.existingDay : lt.copy.existingMeal)(existing, entriesWord(existing))}
          </Text>
        )}

        {cut.length > 0 ? (
          <View style={styles.block} testID="copy-link-cut">
            <Notice variant="bodyStrong" tone="unclear">
              {lt.copy.linkCut(cut.length, entriesWord(cut.length))}
            </Notice>
            <Text variant="small">{cut.map((e) => e.name).join(', ')}</Text>
            <Text variant="small" tone="textMuted">
              {lt.copy.linkCutHint}
            </Text>
          </View>
        ) : null}

        {tooMany ? (
          <Notice variant="bodyStrong" tone="unclear">
            {lt.copy.tooMany(COPY_MAX)}
          </Notice>
        ) : null}
        {preview.state.kind === 'loading' ? <Text tone="textMuted">{lt.copy.previewLoading}</Text> : null}
        {preview.state.kind === 'error' ? (
          <View style={styles.block}>
            <Notice variant="bodyStrong" tone="unclear">
              {lt.copy.previewFailed}
            </Notice>
            <Button label={lt.copy.retry} variant="secondary" onPress={preview.reload} />
          </View>
        ) : null}
        {gone ? (
          <Notice variant="bodyStrong" tone="unclear">
            {lt.copy.gone}
          </Notice>
        ) : null}
        {problem ? (
          <Notice variant="bodyStrong" tone="unclear" role="status">
            {problem}
          </Notice>
        ) : null}

        <View style={styles.row}>
          <View style={styles.flex}>
            <Button
              label={sending ? lt.copy.sending : lt.copy.confirm(summary.count, word)}
              onPress={send}
              disabled={sending || tooMany || gone || preview.state.kind !== 'ready'}
              fullWidth
            />
          </View>
          <Button label={lt.copy.cancel} variant="secondary" onPress={onClose} disabled={sending} />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: SPACE.sm },
  block: { gap: SPACE.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  flex: { flex: 1 },
  flexCenter: { flex: 1, textAlign: 'center' },
});
