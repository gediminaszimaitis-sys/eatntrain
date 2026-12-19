import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Checkbox } from '@/components/checkbox';
import { ChipRow } from '@/components/chip-row';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { OwnFoodsError, type OwnFoodInput } from '@/data/own-foods';
import {
  findSameName,
  parseOwnFoodForm,
  VALUE_FIELDS,
  warnings,
  type FoodForm,
  type FormProblems,
  type FormText,
  type Origin,
  type OwnFood,
  type ValueField,
} from '@/domain/own-food';
import { showBarcode } from '@/domain/barcode';
import { formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACING } from '@/theme/layout';

export type FormStart = { name: string; brand: string; text: FormText; origin: Origin; form: FoodForm | null; tick: boolean };

type Props = {
  title: string;
  start: FormStart;
  /** Lines saying where the numbers came from (column, conversions). */
  notes?: string[];
  /** Fields that are "less than" on the label, and fields that were converted. */
  upper?: readonly ValueField[];
  converted?: readonly ValueField[];
  /** What the person already has (for "this product exists"). */
  existing: readonly OwnFood[];
  /** The product being changed (null for a new one). */
  editing: OwnFood | null;
  /** The ai_guess origin can only be kept, not chosen. */
  allowGuessOrigin: boolean;
  /** `useCode` false = save without the scanned code (the person chose to keep the old one, or the code belongs to another product). */
  onSave: (input: OwnFoodInput, updateId: string | null, useCode: boolean) => Promise<void>;
  /** A code that came from the scanner and goes with this save (not for a product that is only being changed). */
  scannedCode?: string | null;
  onBack: () => void;
  banner?: string | null;
  /** A new product that is not saved yet and came from a paid label reading: leaving always asks. */
  unsaved?: boolean;
};

const ORDER: ValueField[] = ['kcal', 'protein', 'fat', 'satFat', 'carbs', 'sugar', 'fiber', 'salt', 'alcohol'];
const INDENT: ReadonlySet<ValueField> = new Set(['satFat', 'sugar']);
const p = lt.own.problem;

function problemText(kind: string): string {
  switch (kind) {
    case 'required': return p.required;
    case 'name-long': return p.nameLong;
    case 'range': return p.range;
    case 'too-small': return p.tooSmall;
    case 'sugar-over-carbs': return p.sugarOverCarbs;
    case 'sat-over-fat': return p.satOverFat;
    case 'macros-over-100': return p.macrosOver100;
    default: return p.invalid;
  }
}

/** Origin of what is shown, in words (also used by the product screen). */
export const originText = (origin: Origin | null, verified: boolean): string =>
  verified ? lt.own.statusVerified : origin === 'label' ? lt.own.statusLabel : origin === 'ai_guess' ? lt.own.statusGuess : lt.own.statusManual;

/**
 * The form for an own product (new, from a label, from an entry, or to change one). All values are shown and can be changed.
 * "Atgal" asks before throwing away typed data. The save button locks while it works, and the product id is made once by the
 * caller, so a double tap or a retry never makes two products.
 */
export function OwnFoodForm({ title, start, notes = [], upper = [], converted = [], existing, editing, allowGuessOrigin, onSave, onBack, banner, unsaved, scannedCode = null }: Props) {
  const [name, setName] = useState(start.name);
  const [brand, setBrand] = useState(start.brand);
  const [text, setText] = useState<FormText>(start.text);
  const [origin, setOrigin] = useState<Origin>(start.origin);
  const [form, setForm] = useState<FoodForm | 'none'>(start.form ?? 'none');
  const [tick, setTick] = useState(start.tick);
  const [problems, setProblems] = useState<FormProblems | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [same, setSame] = useState<OwnFood | null>(null);
  // the chosen existing product already has another code: the person decides (never replaced silently)
  const [codeAsk, setCodeAsk] = useState<{ updateId: string; name: string; old: string } | null>(null);
  // the scanned code belongs to another product: who has it, and the way on without it
  const [taken, setTaken] = useState<{ holder: OwnFood | null; updateId: string | null } | null>(null);

  const dirty =
    unsaved === true ||
    name !== start.name || brand !== start.brand || origin !== start.origin || (form === 'none' ? null : form) !== start.form || tick !== start.tick || VALUE_FIELDS.some((f) => text[f] !== start.text[f]);

  const live = useMemo(() => parseOwnFoodForm(name, brand, text), [name, brand, text]);
  const warns = live.ok ? warnings(live.values) : [];

  const changeValues = (next: () => void) => {
    next();
    setTick(false); // changed values need a new check against the label
    setProblems(null);
    setSame(null);
    setCodeAsk(null);
    setTaken(null);
  };

  const save = async (updateId: string | null, useCode = true, confirmed = false) => {
    if (busy) return;
    const parsed = parseOwnFoodForm(name, brand, text);
    if (!parsed.ok) {
      setProblems(parsed.problems);
      return;
    }
    const match = editing ? null : findSameName(existing, parsed.name);
    if (match && updateId === null && same === null) {
      setSame(match);
      return;
    }
    const target = updateId ? existing.find((f) => f.id === updateId) ?? null : null;
    const old = target?.own.barcode ?? null;
    if (scannedCode && useCode && !confirmed && target && old && old !== scannedCode) {
      setCodeAsk({ updateId: target.id, name: target.name, old });
      return;
    }
    setBusy(true);
    setFailure(null);
    setTaken(null);
    setCodeAsk(null);
    try {
      await onSave({ name: parsed.name, brand: parsed.brand, values: parsed.values, origin, form: form === 'none' ? null : form, tick: tick && origin === 'label' }, updateId ?? editing?.id ?? null, useCode);
    } catch (e) {
      if (e instanceof OwnFoodsError && e.kind === 'barcode-taken') {
        setTaken({ holder: e.holder, updateId });
        setBusy(false);
        return;
      }
      setFailure(e instanceof OwnFoodsError && e.kind === 'offline' ? lt.own.offline : e instanceof OwnFoodsError && e.kind === 'auth' ? lt.own.auth : lt.own.failed);
      setBusy(false);
    }
  };

  const back = () => (dirty && !busy ? setLeaving(true) : onBack());
  const fieldError = (f: ValueField) => (problems?.[f] ? problemText(problems[f]) : undefined);

  const origins = [
    { value: 'label' as const, label: lt.own.origin.label },
    { value: 'manual' as const, label: lt.own.origin.manual },
    ...(allowGuessOrigin || origin === 'ai_guess' ? [{ value: 'ai_guess' as const, label: lt.own.origin.ai_guess }] : []),
  ];
  const forms = [
    { value: 'none' as const, label: lt.own.form.none },
    { value: 'dry' as const, label: lt.own.form.dry },
    { value: 'prepared' as const, label: lt.own.form.prepared },
  ];

  return (
    <Screen title={title} top={<BackButton onPress={back} />} bottomSafeArea>
      {banner ? <Text tone="textMuted">{banner}</Text> : null}

      {leaving ? (
        <Card>
          <Text variant="h2" role="alert">
            {lt.own.leaveTitle}
          </Text>
          <Text>{lt.own.leaveHint}</Text>
          <Button label={lt.own.leaveStay} onPress={() => setLeaving(false)} fullWidth />
          <Button label={lt.own.leaveGo} variant="secondary" onPress={onBack} fullWidth />
        </Card>
      ) : null}

      <TextField label={lt.own.name} value={name} onChangeText={(t) => { setName(t); setSame(null); setProblems(null); }} maxLength={200} error={problems?.name ? problemText(problems.name) : undefined} />
      <TextField label={lt.own.brand} value={brand} onChangeText={setBrand} maxLength={200} error={problems?.brand ? problemText(problems.brand) : undefined} />

      {notes.length > 0 ? (
        <Card>
          {notes.map((n) => (
            <Text key={n} variant="caption" tone="textMuted">
              {n}
            </Text>
          ))}
        </Card>
      ) : null}

      <Text variant="h2" role="heading" aria-level={2}>
        {lt.own.valuesTitle}
      </Text>
      <Text variant="caption" tone="textMuted">
        {lt.own.valuesHint}
      </Text>
      {ORDER.map((f) => (
        <View key={f} style={INDENT.has(f) ? styles.indent : undefined}>
          <TextField
            label={lt.own.fields[f]}
            value={text[f]}
            onChangeText={(t) => changeValues(() => setText((old) => ({ ...old, [f]: t })))}
            inputMode="decimal"
            error={fieldError(f)}
          />
          {converted.includes(f) ? (
            <Text variant="caption" tone="textMuted">
              {'↻ ' + lt.own.converted}
            </Text>
          ) : null}
          {upper.includes(f) ? (
            <Text variant="caption" tone="warning">
              {'≤ ' + lt.own.upperLimit}
            </Text>
          ) : null}
        </View>
      ))}
      {problems?.sum ? (
        <Text tone="danger" role="alert">
          {'⚠ ' + problemText(problems.sum)}
        </Text>
      ) : null}

      {warns.length > 0 ? (
        <Card>
          <Text variant="h2" role="status">
            {'⚠ ' + lt.own.warn.title}
          </Text>
          {warns.map((w) => (
            <Text key={w.kind}>
              {w.kind === 'kcal-mismatch'
                ? lt.own.warn.kcal(formatNumber(w.kcal, 0), formatNumber(w.expectedLow, 0), formatNumber(w.expectedHigh, 0))
                : w.kind === 'sugar-over-carbs'
                  ? lt.own.warn.sugar
                  : lt.own.warn.sat}
            </Text>
          ))}
          <Text variant="caption" tone="textMuted">
            {lt.own.warn.hint}
          </Text>
        </Card>
      ) : null}

      <Text variant="captionStrong" tone="textMuted">
        {lt.own.originTitle}
      </Text>
      <ChipRow options={origins} value={origin} onChange={(o) => changeValues(() => setOrigin(o))} label={lt.own.originTitle} />
      <Text variant="captionStrong" tone="textMuted">
        {lt.own.formTitle}
      </Text>
      <ChipRow options={forms} value={form} onChange={(f) => changeValues(() => setForm(f))} label={lt.own.formTitle} />

      <Checkbox label={lt.own.tick} checked={tick && origin === 'label'} disabled={origin !== 'label'} onChange={setTick} />
      <Text variant="caption" tone="textMuted">
        {origin === 'label' ? lt.own.tickHint : lt.own.tickOnlyLabel}
      </Text>

      {codeAsk && scannedCode ? (
        <Card>
          <Text variant="h2" role="alert">
            {'⚠ ' + lt.scan.replaceTitle(codeAsk.name)}
          </Text>
          <Text>{lt.scan.replaceOld(showBarcode(codeAsk.old))}</Text>
          <Text>{lt.scan.replaceNew(showBarcode(scannedCode))}</Text>
          <Button label={lt.scan.replaceConfirm} onPress={() => void save(codeAsk.updateId, true, true)} disabled={busy} fullWidth />
          <Button label={lt.scan.replaceKeep} variant="secondary" onPress={() => void save(codeAsk.updateId, false, true)} disabled={busy} fullWidth />
          <Button label={lt.own.sameBack} variant="secondary" onPress={() => setCodeAsk(null)} disabled={busy} fullWidth />
        </Card>
      ) : null}

      {taken ? (
        <Card>
          <Text variant="h2" role="alert">
            {'⚠ ' + (taken.holder ? lt.scan.taken(taken.holder.name) : lt.scan.takenUnknown)}
          </Text>
          <Text>{lt.scan.takenSaveHint}</Text>
          <Button label={lt.scan.saveWithoutCode} onPress={() => void save(taken.updateId, false, true)} disabled={busy} fullWidth />
        </Card>
      ) : null}

      {same && !codeAsk ? (
        <Card>
          <Text variant="h2" role="alert">
            {lt.own.sameTitle}
          </Text>
          <Text>{lt.own.sameHint(same.name)}</Text>
          <Button label={lt.own.sameUpdate} onPress={() => void save(same.id)} disabled={busy} fullWidth />
          <Button label={lt.own.sameNew} variant="secondary" onPress={() => void save(null)} disabled={busy} fullWidth />
          <Button label={lt.own.sameBack} variant="secondary" onPress={() => setSame(null)} disabled={busy} fullWidth />
        </Card>
      ) : null}

      {problems ? (
        <Text tone="danger" role="alert">
          {'⚠ ' + p.fix}
        </Text>
      ) : null}
      {failure ? (
        <Text tone="danger" role="alert">
          {'⚠ ' + failure}
        </Text>
      ) : null}
      <Button label={busy ? lt.own.saving : lt.own.save} onPress={() => void save(null)} disabled={busy || same !== null || codeAsk !== null} fullWidth />
    </Screen>
  );
}

const styles = StyleSheet.create({
  indent: { paddingLeft: SPACING.md },
});
