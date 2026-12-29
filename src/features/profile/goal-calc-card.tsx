import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ChipRow } from '@/components/chip-row';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import { confirmGoals, GoalsError, type GoalsStart, type GoalsStep } from '@/data/goals';
import {
  ACTIVITIES, calculateTargets, DEFAULT_RATE_PCT, editTextsOf, goalProblems, GOALS, inputsJson, parseEdits, parseWeightKg, RATE_STEPS, SEXES, sameValues, shouldRecordWeight,
  valuesOf, warningsFor, type Activity, type Calculation, type EditProblem, type EditTexts, type Goal, type GoalProblems, type Sex,
} from '@/domain/goals';
import type { Target } from '@/domain/targets';
import { formatGrams, formatKcal, formatMl, formatNumber, parseDecimal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { newId, useToday } from '@/features/diary/describe';
import { SPACING } from '@/theme/layout';
import { useAccountApis } from './account-context';

const asText = (n: number | null, decimals = 1): string => (n === null ? '' : String(Math.round(n * 10 ** decimals) / 10 ** decimals).replace('.', ','));
const rateKey = (n: number): string => String(n);
const rateLabel = (n: number): string => lt.goalCalc.rateOption(formatNumber(n, 2));

type Form = { height: string; birthYear: string; weight: string; sex: Sex | ''; activity: Activity | ''; goal: Goal | ''; rate: string };
type Phase =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'loadError'; reason: 'offline' | 'auth' | 'failed' }
  | { kind: 'form' }
  | { kind: 'result'; calc: Calculation; edits: EditTexts; clientId: string }
  | { kind: 'done'; target: Target };

const formFrom = (start: GoalsStart): Form => {
  const p = start.profile;
  const goal = p?.goal ?? '';
  return {
    height: asText(p?.heightCm ?? null),
    birthYear: p?.birthYear === null || p?.birthYear === undefined ? '' : String(p.birthYear),
    weight: asText(start.latestWeight ? start.latestWeight.grams / 1000 : null),
    sex: p?.sex ?? '',
    activity: p?.activity ?? '',
    goal,
    rate: goal === 'maintain' || goal === '' ? '' : rateKey(p?.goalRatePct && RATE_STEPS.includes(p.goalRatePct) ? p.goalRatePct : DEFAULT_RATE_PCT[goal]),
  };
};

/** Profilis: "Apskaičiuoti tikslus" (A1). The form, the numbers with how they were made (each one can be changed by hand), and only then "Patvirtinti". */
export function GoalCalcCard({ onSaved }: { onSaved?: () => void }) {
  const apis = useAccountApis();
  const today = useToday();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [form, setForm] = useState<Form>({ height: '', birthYear: '', weight: '', sex: '', activity: '', goal: '', rate: '' });
  const [problems, setProblems] = useState<GoalProblems>({});
  const start = useRef<GoalsStart>({ profile: null, latestWeight: null });
  if (!apis?.goals) return null;
  const goalsApi = apis.goals;

  const open = async () => {
    setPhase({ kind: 'loading' });
    try {
      start.current = await goalsApi.load();
      setForm(formFrom(start.current));
      setProblems({});
      setPhase({ kind: 'form' });
    } catch (e) {
      const kind = e instanceof GoalsError ? e.kind : 'failed';
      setPhase({ kind: 'loadError', reason: kind });
    }
  };

  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const pickGoal = (goal: Goal) => set({ goal, rate: goal === 'maintain' ? '' : form.goal === goal && form.rate !== '' ? form.rate : rateKey(DEFAULT_RATE_PCT[goal]) });

  const calculate = () => {
    const height = parseDecimal(form.height.trim());
    const birthYear = /^\d{4}$/.test(form.birthYear.trim()) ? Number(form.birthYear.trim()) : null;
    const weightKg = parseWeightKg(form.weight);
    const ratePct = form.goal === 'maintain' ? 0 : form.rate === '' ? null : Number(form.rate);
    const thisYear = Number(today.slice(0, 4));
    const candidate = { heightCm: height ?? NaN, birthYear: birthYear ?? NaN, sex: form.sex, activity: form.activity, weightKg: weightKg ?? NaN, goal: form.goal, ratePct: ratePct ?? NaN };
    const found = goalProblems(candidate, thisYear);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    const calc = calculateTargets(candidate as Parameters<typeof calculateTargets>[0], thisYear);
    setPhase({ kind: 'result', calc, edits: editTextsOf(valuesOf(calc)), clientId: newId() });
  };

  return (
    <Card>
      <Text variant="h2" role="heading" aria-level={2}>
        {lt.goalCalc.title}
      </Text>
      {phase.kind === 'idle' ? (
        <>
          <Text tone="textMuted">{lt.goalCalc.intro}</Text>
          <Button label={lt.goalCalc.start} variant="secondary" onPress={() => void open()} fullWidth />
        </>
      ) : null}
      {phase.kind === 'loading' ? <ScreenState kind="loading" /> : null}
      {phase.kind === 'loadError' ? (
        <View style={styles.gap}>
          <Notice tone="danger" role="alert">
            {(phase.reason === 'offline' ? lt.goalCalc.loadOffline : phase.reason === 'auth' ? lt.goalCalc.loadAuth : lt.goalCalc.loadFailed)}
          </Notice>
          <Button label={lt.goalCalc.retry} onPress={() => void open()} fullWidth />
        </View>
      ) : null}
      {phase.kind === 'form' ? (
        <View style={styles.gap}>
          <TextField label={lt.goalCalc.height} value={form.height} onChangeText={(height) => set({ height })} inputMode="decimal" maxLength={5} error={problems.height ? lt.goalCalc.errHeight : undefined} />
          <TextField
            label={lt.goalCalc.birthYear} value={form.birthYear} onChangeText={(birthYear) => set({ birthYear })} inputMode="numeric" maxLength={4}
            error={problems.birth_year ? lt.goalCalc.errBirthYear : problems.age ? lt.goalCalc.errAge : undefined}
          />
          <TextField label={lt.goalCalc.weight} value={form.weight} onChangeText={(weight) => set({ weight })} inputMode="decimal" maxLength={6} error={problems.weight ? lt.goalCalc.errWeight : undefined} />
          <Text variant="caption" tone="textMuted">
            {lt.goalCalc.weightHint}
          </Text>
          <Text variant="captionStrong" tone="textMuted">
            {lt.goalCalc.sex}
          </Text>
          <ChipRow<Sex | ''> label={lt.goalCalc.sex} value={form.sex} onChange={(sex) => set({ sex })} options={SEXES.map((v) => ({ value: v, label: lt.goalCalc.sexes[v] }))} />
          {problems.sex ? <Problem text={lt.goalCalc.errSex} /> : null}
          <Text variant="captionStrong" tone="textMuted">
            {lt.goalCalc.activity}
          </Text>
          <ChipRow<Activity | ''> label={lt.goalCalc.activity} value={form.activity} onChange={(activity) => set({ activity })} options={ACTIVITIES.map((v) => ({ value: v, label: lt.goalCalc.activities[v] }))} />
          <Text variant="caption" tone="textMuted">
            {lt.goalCalc.activityHint}
          </Text>
          {problems.activity ? <Problem text={lt.goalCalc.errActivity} /> : null}
          <Text variant="captionStrong" tone="textMuted">
            {lt.goalCalc.goal}
          </Text>
          <ChipRow<Goal | ''> label={lt.goalCalc.goal} value={form.goal} onChange={(g) => g !== '' && pickGoal(g)} options={GOALS.map((v) => ({ value: v, label: lt.goalCalc.goalOptions[v] }))} />
          {problems.goal ? <Problem text={lt.goalCalc.errGoal} /> : null}
          {form.goal === 'lose' || form.goal === 'gain' ? (
            <>
              <Text variant="captionStrong" tone="textMuted">
                {lt.goalCalc.rate}
              </Text>
              <ChipRow label={lt.goalCalc.rate} value={form.rate} onChange={(rate) => set({ rate })} options={RATE_STEPS.map((n) => ({ value: rateKey(n), label: rateLabel(n) }))} />
              <Text variant="caption" tone="textMuted">
                {lt.goalCalc.rateHint}
              </Text>
              {problems.rate ? <Problem text={lt.goalCalc.errRate} /> : null}
            </>
          ) : null}
          <Button label={lt.goalCalc.calculate} onPress={calculate} fullWidth />
          <Button label={lt.goalCalc.cancel} variant="secondary" onPress={() => setPhase({ kind: 'idle' })} fullWidth />
        </View>
      ) : null}
      {phase.kind === 'result' ? (
        <Result
          key={phase.clientId}
          calc={phase.calc}
          initial={phase.edits}
          onBack={() => setPhase({ kind: 'form' })}
          onCancel={() => setPhase({ kind: 'idle' })}
          confirm={async (values, edited) => {
            const c = phase.calc;
            const grams = Math.round(c.inputs.weightKg * 1000);
            const target = await confirmGoals(
              { goals: goalsApi, targets: apis.targets },
              {
                profile: { heightCm: c.inputs.heightCm, birthYear: c.inputs.birthYear, sex: c.inputs.sex, activity: c.inputs.activity, goal: c.inputs.goal, goalRatePct: c.inputs.ratePct },
                weight: shouldRecordWeight(start.current.latestWeight, grams, today) ? { clientId: phase.clientId, grams, localDate: today } : null,
                target: {
                  kcal: values.kcal, proteinG: values.proteinG, fatG: values.fatG, carbsG: values.carbsG, waterMl: values.waterMl,
                  reason: edited ? lt.goalCalc.reasonEdited : lt.goalCalc.reasonAuto(formatNumber(c.factor, 3), c.inputs.goal, formatNumber(c.inputs.ratePct, 2)),
                  source: edited ? 'manual' : 'auto',
                  inputs: inputsJson(c),
                },
                today,
              },
            );
            setPhase({ kind: 'done', target });
            onSaved?.();
          }}
        />
      ) : null}
      {phase.kind === 'done' ? (
        <View style={styles.gap} accessibilityLiveRegion="polite">
          <Notice tone="ok" variant="strong" role="status">
            {lt.goalCalc.doneTitle}
          </Notice>
          <Text>
            {lt.goalCalc.doneValues(
              phase.target.kcal === null ? lt.common.unknown : formatKcal(phase.target.kcal),
              phase.target.proteinG === null ? lt.common.unknown : formatGrams(phase.target.proteinG, 1),
              phase.target.fatG === null ? lt.common.unknown : formatGrams(phase.target.fatG, 1),
              phase.target.carbsG === null ? lt.common.unknown : formatGrams(phase.target.carbsG, 1),
              phase.target.waterMl === null ? lt.common.unknown : formatMl(phase.target.waterMl),
            )}
          </Text>
          <Text tone="textMuted">{lt.goalCalc.doneWhere}</Text>
          <Button label={lt.goalCalc.doneClose} variant="secondary" onPress={() => setPhase({ kind: 'idle' })} fullWidth />
        </View>
      ) : null}
    </Card>
  );
}

const Problem = ({ text }: { text: string }) => (
  <Notice variant="caption" tone="danger" role="alert">
    {text}
  </Notice>
);

const FIELD_ERRORS: Record<EditProblem, string> = { kcal: lt.goalCalc.errKcal, protein: lt.goalCalc.errGrams, fat: lt.goalCalc.errGrams, carbs: lt.goalCalc.errGrams, water: lt.goalCalc.errWater };

function Result({ calc, initial, onBack, onCancel, confirm }: { calc: Calculation; initial: EditTexts; onBack: () => void; onCancel: () => void; confirm: (values: ReturnType<typeof valuesOf>, edited: boolean) => Promise<void> }) {
  const [edits, setEdits] = useState<EditTexts>(initial);
  const [shown, setShown] = useState<Partial<Record<EditProblem, true>>>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ kind: 'offline' | 'auth' | 'failed'; step: GoalsStep } | null>(null);
  const busy = useRef(false);
  const parsed = parseEdits(edits);
  const asked = valuesOf(calc);
  const edited = !parsed.ok || !sameValues(parsed.values, asked);
  const warnings = parsed.ok ? warningsFor(calc, parsed.values) : null;
  const c = calc;
  const rate = formatNumber(c.inputs.ratePct, 2);
  const kgPerWeek = formatNumber((c.inputs.ratePct / 100) * c.inputs.weightKg, 2);

  const submit = async () => {
    if (busy.current) return; // two taps make one save
    if (!parsed.ok) {
      setShown(parsed.problems);
      return;
    }
    busy.current = true;
    setShown({});
    setFailure(null);
    setSaving(true);
    try {
      await confirm(parsed.values, edited);
    } catch (e) {
      setFailure(e instanceof GoalsError ? { kind: e.kind, step: e.step } : { kind: 'failed', step: 'targets' });
      setSaving(false);
    } finally {
      busy.current = false;
    }
  };
  const field = (key: keyof EditTexts, label: string, mode: 'numeric' | 'decimal') => (
    <TextField label={label} value={edits[key]} onChangeText={(t) => setEdits((e) => ({ ...e, [key]: t }))} inputMode={mode} maxLength={6} error={shown[key] ? FIELD_ERRORS[key] : undefined} />
  );

  return (
    <View style={styles.gap}>
      <Text variant="strong">{lt.goalCalc.resultTitle}</Text>
      <Text tone="textMuted">{lt.goalCalc.unsavedNote}</Text>
      <Text>{`${lt.goalCalc.bmrLabel}: ${formatKcal(Math.round(c.bmr))}`}</Text>
      <Text>{`${lt.goalCalc.tdeeLabel}: ${formatKcal(Math.round(c.tdee))}`}</Text>
      {field('kcal', lt.goalCalc.kcal, 'numeric')}
      {field('protein', lt.goalCalc.protein, 'decimal')}
      {field('fat', lt.goalCalc.fat, 'decimal')}
      {field('carbs', lt.goalCalc.carbs, 'decimal')}
      {field('water', lt.goalCalc.water, 'numeric')}
      {c.clamp === 'bmr' ? <Caveat text={lt.goalCalc.clampBmr(formatKcal(c.kcal), rate, formatNumber(c.effectiveRatePct, 2))} /> : null}
      {c.clamp === 'kcal_min' ? <Caveat text={lt.goalCalc.clampMin} /> : null}
      {c.clamp === 'kcal_max' ? <Caveat text={lt.goalCalc.clampMax} /> : null}
      {warnings?.belowBmr ? <Caveat text={lt.goalCalc.warnBelowBmr(formatKcal(Math.round(c.bmr)))} /> : null}
      {warnings?.fasterThanLimit ? <Caveat text={lt.goalCalc.warnFaster} /> : null}
      {warnings?.macrosDiffer ? <Caveat text={lt.goalCalc.warnMacros} /> : null}
      {edited ? <Text tone="textMuted">{lt.goalCalc.edited}</Text> : null}
      <Text variant="captionStrong" tone="textMuted">
        {lt.goalCalc.howTitle}
      </Text>
      <Text variant="caption" tone="textMuted">
        {lt.goalCalc.how(formatKcal(Math.round(c.bmr)), c.age, formatNumber(c.factor, 3), formatKcal(Math.round(c.tdee)))}
      </Text>
      <Text variant="caption" tone="textMuted">
        {c.inputs.goal === 'maintain'
          ? lt.goalCalc.howMaintain
          : c.inputs.goal === 'lose'
          ? lt.goalCalc.howLose(rate, kgPerWeek, formatKcal(Math.round(c.changeKcal)))
          : lt.goalCalc.howGain(rate, kgPerWeek, formatKcal(Math.round(c.changeKcal)))}
      </Text>
      <Text variant="caption" tone="textMuted">
        {lt.goalCalc.howMacros(c.inputs.goal === 'lose' ? '2,0 g/kg' : '1,6 g/kg', '30 ml/kg')}
      </Text>
      <Text variant="caption" tone="textMuted">
        {lt.goalCalc.medical}
      </Text>
      {failure ? (
        <View style={styles.gap}>
          <Notice tone="danger" role="alert">
            {(failure.kind === 'offline' ? lt.goalCalc.failOffline : failure.kind === 'auth' ? lt.goalCalc.failAuth : lt.goalCalc.failFailed) + ' ' + (failure.step === 'targets' ? lt.goalCalc.failTargets : failure.step === 'weight' ? lt.goalCalc.failWeight : lt.goalCalc.failProfile)}
          </Notice>
          <Text variant="caption" tone="textMuted">
            {lt.goalCalc.failRetry}
          </Text>
        </View>
      ) : null}
      <Button label={saving ? lt.goalCalc.saving : lt.goalCalc.confirm} onPress={() => void submit()} disabled={saving} fullWidth />
      <Button label={lt.goalCalc.back} variant="secondary" onPress={onBack} disabled={saving} fullWidth />
      <Button label={lt.goalCalc.cancel} variant="secondary" onPress={onCancel} disabled={saving} fullWidth />
    </View>
  );
}

const Caveat = ({ text }: { text: string }) => (
  <Notice role="alert" variant="caption">
    {text}
  </Notice>
);

const styles = StyleSheet.create({ gap: { gap: SPACING.sm } });
