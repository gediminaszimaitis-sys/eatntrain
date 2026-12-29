import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import { TargetsError } from '@/data/targets';
import { parseTargetInput, type Target, type TargetInput, type TargetInputProblem } from '@/domain/targets';
import { formatGrams, formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { useToday } from '@/features/diary/describe';
import { useLoad, useRefreshOnFocus } from '@/features/diary/use-load';
import { dateShort } from '@/features/eat/day-label';
import { SPACING } from '@/theme/layout';
import { useAccountApis } from './account-context';

const asText = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));

/** Profilis: the daily kcal and protein targets, typed by hand. A change starts today; earlier days keep theirs. */
export function GoalsCard() {
  const apis = useAccountApis();
  const today = useToday();
  const load = useCallback(() => (apis ? apis.targets.forDay(today) : Promise.resolve(null)), [apis, today]);
  const { state, reload } = useLoad(load, today, { keepOnReload: true });
  useRefreshOnFocus(reload); // refreshes the shown goal; numbers typed but not saved stay
  if (!apis) return null;
  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.goals.formTitle}
      </Text>
      {state.kind === 'loading' ? <ScreenState kind="loading" /> : null}
      {state.kind === 'error' ? <ScreenState kind="error" onRetry={reload} /> : null}
      {state.kind === 'ready' ? <GoalsForm initial={state.data} today={today} save={apis.targets.save} /> : null}
    </Card>
  );
}

function GoalsForm({ initial, today, save: saveTarget }: { initial: Target | null; today: string; save: (input: TargetInput, today: string) => Promise<Target> }) {
  // What was just saved belongs to the `initial` it was saved over; a newer load replaces it.
  const [saved, setSaved] = useState<{ base: Target | null; target: Target } | null>(null);
  const target = saved && saved.base === initial ? saved.target : initial;
  // null = not touched: the field follows the loaded goal; typed text is never overwritten by a reload
  const [kcalEdit, setKcal] = useState<string | null>(null);
  const [proteinEdit, setProtein] = useState<string | null>(null);
  const kcal = kcalEdit ?? asText(target?.kcal ?? null);
  const protein = proteinEdit ?? asText(target?.proteinG ?? null);
  const [problems, setProblems] = useState<TargetInputProblem>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const busy = useRef(false);

  const save = async () => {
    if (busy.current) return; // two taps make one save
    const parsed = parseTargetInput(kcal, protein);
    if (!parsed.ok) {
      setProblems(parsed.problems);
      setMessage(null);
      return;
    }
    busy.current = true;
    setProblems({});
    setMessage(null);
    setSaving(true);
    try {
      const savedTarget = await saveTarget(parsed.value, today);
      setSaved({ base: initial, target: savedTarget });
      setKcal(null);
      setProtein(null);
      setMessage({ tone: 'ok', text: lt.goals.saved });
    } catch (e) {
      const kind = e instanceof TargetsError ? e.kind : 'failed';
      setMessage({ tone: 'bad', text: kind === 'offline' ? lt.goals.saveOffline : kind === 'auth' ? lt.goals.saveAuth : lt.goals.saveFailed });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const kcalError = problems.kcal === 'range' ? lt.goals.errKcalRange : problems.kcal === 'whole' ? lt.goals.errKcalWhole : undefined;

  return (
    <>
          <Text tone="textMuted">
            {target
              ? `${lt.goals.current(target.kcal === null ? lt.common.unknown : formatKcal(target.kcal), target.proteinG === null ? lt.common.unknown : formatGrams(target.proteinG))}. ${lt.goals.currentSince(dateShort(target.validFrom))}`
              : lt.goals.noneYet}
          </Text>
          <TextField label={lt.goals.kcalLabel} value={kcal} onChangeText={setKcal} inputMode="numeric" maxLength={5} error={kcalError} />
          <TextField label={lt.goals.proteinLabel} value={protein} onChangeText={setProtein} inputMode="decimal" maxLength={6} error={problems.protein ? lt.goals.errProteinRange : undefined} />
          {problems.none ? (
            <Notice tone="danger" role="alert">
              {lt.goals.errNone}
            </Notice>
          ) : null}
          <Text variant="caption" tone="textMuted">
            {lt.goals.formHint}
          </Text>
          <Button label={saving ? lt.goals.saving : lt.goals.save} onPress={() => void save()} disabled={saving} fullWidth />
          {message ? (
            <View style={styles.msg}>
              <Notice tone={message.tone === 'ok' ? 'ok' : 'danger'} role={message.tone === 'ok' ? 'status' : 'alert'}>
                {message.text}
              </Notice>
            </View>
          ) : null}
    </>
  );
}

const styles = StyleSheet.create({ msg: { paddingTop: SPACING.xs } });
