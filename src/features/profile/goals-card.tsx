import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { TargetsError } from '@/data/targets';
import { parseTargetInput, type Target, type TargetInput, type TargetInputProblem } from '@/domain/targets';
import { formatGrams, formatKcal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { useToday } from '@/features/diary/describe';
import { useLoad } from '@/features/diary/use-load';
import { dateLabel } from '@/features/eat/day-label';
import { SPACING } from '@/theme/layout';
import { useAccountApis } from './account-context';

const asText = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));

/** Profilis: the daily kcal and protein targets, typed by hand. A change starts today; earlier days keep theirs. */
export function GoalsCard() {
  const apis = useAccountApis();
  const today = useToday();
  const load = useCallback(() => (apis ? apis.targets.forDay(today) : Promise.resolve(null)), [apis, today]);
  const { state, reload } = useLoad(load, today);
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
  const [target, setTarget] = useState<Target | null>(initial);
  const [kcal, setKcal] = useState(asText(initial?.kcal ?? null));
  const [protein, setProtein] = useState(asText(initial?.proteinG ?? null));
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
      const saved = await saveTarget(parsed.value, today);
      setTarget(saved);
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
              ? `${lt.goals.current(target.kcal === null ? lt.common.unknown : formatKcal(target.kcal), target.proteinG === null ? lt.common.unknown : formatGrams(target.proteinG))}. ${lt.goals.currentSince(dateLabel(target.validFrom))}`
              : lt.goals.noneYet}
          </Text>
          <TextField label={lt.goals.kcalLabel} value={kcal} onChangeText={setKcal} inputMode="numeric" maxLength={5} error={kcalError} />
          <TextField label={lt.goals.proteinLabel} value={protein} onChangeText={setProtein} inputMode="decimal" maxLength={6} error={problems.protein ? lt.goals.errProteinRange : undefined} />
          {problems.none ? (
            <Text tone="danger" role="alert">
              {'⚠ ' + lt.goals.errNone}
            </Text>
          ) : null}
          <Text variant="caption" tone="textMuted">
            {lt.goals.formHint}
          </Text>
          <Button label={saving ? lt.goals.saving : lt.goals.save} onPress={() => void save()} disabled={saving} fullWidth />
          {message ? (
            <View style={styles.msg}>
              <Text tone={message.tone === 'ok' ? 'primary' : 'danger'} role={message.tone === 'ok' ? 'status' : 'alert'}>
                {(message.tone === 'ok' ? '✓ ' : '⚠ ') + message.text}
              </Text>
            </View>
          ) : null}
    </>
  );
}

const styles = StyleSheet.create({ msg: { paddingTop: SPACING.xs } });
