import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BackButton } from '@/components/back-button';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Checkbox } from '@/components/checkbox';
import { NoteLine } from '@/components/note-line';
import { ChipRow } from '@/components/chip-row';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { Notice } from '@/components/notice';
import { OwnFoodsError, type OwnFoodInput } from '@/data/own-foods';
import { ML_MAX, parseAmountInput, type Basis } from '@/domain/diary';
import {
  alcoholGPer100ml,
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
import { checkInputFromText, checkNumbers, flaggedFields, type CheckIssue } from '@/domain/label-check';
import { formatNumber, parseDecimal } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { SPACE } from '@/theme/shapes';

/** `unit` = what the values are per: 100 g (food, the default) or 100 ml (drink). Fixed when the product is made. */
export type FormStart = { name: string; brand: string; text: FormText; origin: Origin; form: FoodForm | null; tick: boolean; unit?: Basis };

type Props = {
  title: string;
  start: FormStart;
  /** Lines saying where the numbers came from (column, conversions). */
  notes?: string[];
  /** Fields that are "less than" on the label, and fields that were converted. */
  upper?: readonly ValueField[];
  converted?: readonly ValueField[];
  /** kJ the label printed next to its kcal (per the same unit as the values), for the kcal-against-kJ check. */
  kj?: number | null;
  /** What the person already has (for "this product exists"). */
  existing: readonly OwnFood[];
  /** The product being changed (null for a new one). */
  editing: OwnFood | null;
  /** The ai_guess origin can only be kept, not chosen. */
  allowGuessOrigin: boolean;
  /** `useCode` false = save without the scanned code (the person chose to keep the old one, or the code belongs to another product). */
  /** `moveCodeFrom`: a new product in the other unit takes the barcode of this product (done in one step by the database). */
  onSave: (input: OwnFoodInput, updateId: string | null, useCode: boolean, moveCodeFrom?: string | null) => Promise<void>;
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
export function OwnFoodForm({ title, start, notes = [], upper = [], converted = [], kj = null, existing, editing, allowGuessOrigin, onSave, onBack, banner, unsaved, scannedCode = null }: Props) {
  const [name, setName] = useState(start.name);
  const [brand, setBrand] = useState(start.brand);
  const [text, setText] = useState<FormText>(start.text);
  const [origin, setOrigin] = useState<Origin>(start.origin);
  const [form, setForm] = useState<FoodForm | 'none'>(start.form ?? 'none');
  const [tick, setTick] = useState(start.tick);
  const [checked, setChecked] = useState(false);
  const [askCheck, setAskCheck] = useState(false);
  // the unit never changes for a saved product
  const unit: Basis = editing ? editing.basis ?? 'g' : start.unit ?? 'g';
  const startPackage = editing?.own.packageMl != null ? formatNumber(editing.own.packageMl, 1) : '';
  const [packageText, setPackageText] = useState(startPackage);
  const [packageError, setPackageError] = useState(false);
  const [abv, setAbv] = useState('');
  const [abvError, setAbvError] = useState(false);
  const [moveAsk, setMoveAsk] = useState<OwnFood | null>(null);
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
    packageText !== startPackage || name !== start.name || brand !== start.brand || origin !== start.origin || (form === 'none' ? null : form) !== start.form || tick !== start.tick || VALUE_FIELDS.some((f) => text[f] !== start.text[f]);

  const live = useMemo(() => parseOwnFoodForm(name, brand, text), [name, brand, text]);
  // A product that comes from a label photo is checked as the numbers are typed: impossible combinations are marked and the person
  // must correct them or tick that all was checked (the soft kcal warnings stay as before for the others).
  const checkOn = !editing && start.origin === 'label';
  const issues: CheckIssue[] = useMemo(() => (checkOn ? checkNumbers(checkInputFromText(text, kj), { amount: 100, unit }) : []), [checkOn, text, kj, unit]);
  const errorFields = flaggedFields(issues, 'error');
  const checkErrors = issues.filter((i) => i.severity === 'error');
  const warns = checkOn ? [] : live.ok ? warnings(live.values) : [];
  const energyIssues = issues.filter((i) => i.severity === 'warning');

  const changeValues = (next: () => void) => {
    next();
    setTick(false); // changed values need a new check against the label
    setChecked(false);
    setAskCheck(false);
    setProblems(null);
    setSame(null);
    setCodeAsk(null);
    setTaken(null);
  };

  const save = async (updateId: string | null, useCode = true, confirmed = false, moveFrom: string | null = null) => {
    if (busy) return;
    const pkg = unit === 'ml' && packageText.trim() !== '' ? parseAmountInput(packageText, ML_MAX, 1) : null;
    if (unit === 'ml' && packageText.trim() !== '' && pkg === null) {
      setPackageError(true);
      return;
    }
    setPackageError(false);
    const parsed = parseOwnFoodForm(name, brand, text);
    if (!parsed.ok) {
      setProblems(parsed.problems);
      return;
    }
    if (checkErrors.length > 0 && !checked) {
      setAskCheck(true);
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
    setMoveAsk(null);
    try {
      const input: OwnFoodInput = {
        name: parsed.name, brand: parsed.brand, values: parsed.values, origin, form: form === 'none' ? null : form, tick: tick && origin === 'label',
        basis: unit, ...(unit === 'ml' ? { packageMl: pkg } : {}),
      };
      if (moveFrom) await onSave(input, updateId ?? editing?.id ?? null, useCode, moveFrom);
      else await onSave(input, updateId ?? editing?.id ?? null, useCode);
    } catch (e) {
      if (e instanceof OwnFoodsError && e.kind === 'barcode-taken') {
        setTaken({ holder: e.holder, updateId });
        setBusy(false);
        return;
      }
      if (moveFrom) {
        // the new product exists (without a code); the code stayed with the old one. Pressing again repeats the move.
        setFailure(lt.own.moveCodeFailed);
        setBusy(false);
        return;
      }
      setFailure(e instanceof OwnFoodsError && e.kind === 'offline' ? lt.own.offline : e instanceof OwnFoodsError && e.kind === 'auth' ? lt.own.auth : lt.own.failed);
      setBusy(false);
    }
  };

  const back = () => (dirty && !busy ? setLeaving(true) : onBack());
  const fieldError = (f: ValueField) => (problems?.[f] ? problemText(problems[f]) : errorFields.includes(f) ? lt.own.check.fieldMark : undefined);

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

  const typeAbv = (t: string) => {
    setAbv(t);
    const v = t.trim() === '' ? null : parseDecimal(t);
    setAbvError(t.trim() !== '' && (v === null || v > 100));
    if (v !== null && v <= 100) changeValues(() => setText((old) => ({ ...old, alcohol: String(alcoholGPer100ml(v)).replace('.', ',') })));
  };
  const abvValue = abv.trim() === '' ? null : parseDecimal(abv);

  // A same-name product of the OTHER unit: the unit never changes, so "update the existing one" is not offered; a new product is made
  const otherUnit = same !== null && (same.basis ?? 'g') !== unit;
  const unitWord = (b: Basis | undefined) => (b === 'ml' ? '100 ml' : '100 g');
  // the old product's code may move to the new one when the scanned code IS that code, or when nothing was scanned
  const canMoveCode = (old: OwnFood) => old.own.barcode !== null && (scannedCode === null || scannedCode === old.own.barcode);
  const createVersion = (old: OwnFood) => (canMoveCode(old) ? setMoveAsk(old) : void save(null));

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
            <Text key={n} variant="small" tone="textMuted">
              {n}
            </Text>
          ))}
        </Card>
      ) : null}

      <Text variant="h2" role="heading" aria-level={2}>
        {unit === 'ml' ? lt.own.valuesTitleMl : lt.own.valuesTitle}
      </Text>
      {unit === 'ml' ? (
        <Text variant="small" tone="textMuted">
          {lt.own.unitNoteMl}
        </Text>
      ) : null}
      <Text variant="small" tone="textMuted">
        {lt.own.valuesHint}
      </Text>
      {checkErrors.length > 0 ? (
        <Card>
          <Notice tone="error" variant="h2" role="alert" testID="label-check">
            {lt.own.check.title}
          </Notice>
          {checkErrors.map((i) => (
            <Text key={i.kind}>{i.kind === 'macros-over-limit' ? lt.own.check.macros(formatNumber(i.sum ?? 0, 1), unit) : i.kind === 'sugar-over-carbs' ? lt.own.check.sugar : lt.own.check.sat}</Text>
          ))}
          <Text variant="small" tone="textMuted">
            {lt.own.check.hint}
          </Text>
        </Card>
      ) : null}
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
            <NoteLine icon="atnaujinti" text={lt.own.converted} />
          ) : null}
          {upper.includes(f) ? (
            <Text variant="small" tone="unclear">
              {'≤ ' + lt.own.upperLimit}
            </Text>
          ) : null}
        </View>
      ))}
      {unit === 'ml' ? (
        <>
          <TextField label={lt.own.abvLabel} value={abv} onChangeText={typeAbv} inputMode="decimal" error={abvError ? lt.own.abvInvalid : undefined} />
          {abvValue !== null && !abvError ? (
            <Text variant="small" tone="textMuted">
              {lt.own.abvFormula(formatNumber(abvValue, 2), formatNumber(alcoholGPer100ml(abvValue), 3))}
            </Text>
          ) : null}
          <TextField
            label={lt.own.packageMlLabel}
            value={packageText}
            onChangeText={(t) => { setPackageText(t); setPackageError(false); }}
            inputMode="decimal"
            error={packageError ? lt.own.packageMlInvalid : undefined}
          />
        </>
      ) : null}
      {problems?.sum ? (
        <Notice tone="error" role="alert">
          {problemText(problems.sum)}
        </Notice>
      ) : null}

      {checkErrors.length > 0 ? (
        <>
          <Checkbox label={lt.own.check.confirm} checked={checked} onChange={(v) => { setChecked(v); setAskCheck(false); }} />
          {askCheck ? (
            <Notice tone="error" role="alert">
              {lt.own.check.needConfirm}
            </Notice>
          ) : null}
        </>
      ) : null}

      {energyIssues.length > 0 ? (
        <Card>
          <Notice variant="h2" role="status">
            {lt.own.warn.title}
          </Notice>
          {energyIssues.map((i) => (
            <Text key={i.kind}>
              {i.kind === 'energy-kj'
                ? lt.own.check.kj(formatNumber(i.kcal ?? 0, 0), formatNumber(i.kj ?? 0, 0), formatNumber(i.expectedLow ?? 0, 0))
                : lt.own.warn.kcal(formatNumber(i.kcal ?? 0, 0), formatNumber(i.expectedLow ?? 0, 0), formatNumber(i.expectedHigh ?? 0, 0))}
            </Text>
          ))}
          <Text variant="small" tone="textMuted">
            {lt.own.warn.hint}
          </Text>
        </Card>
      ) : null}

      {warns.length > 0 ? (
        <Card>
          <Notice variant="h2" role="status">
            {lt.own.warn.title}
          </Notice>
          {warns.map((w) => (
            <Text key={w.kind}>
              {w.kind === 'kcal-mismatch'
                ? lt.own.warn.kcal(formatNumber(w.kcal, 0), formatNumber(w.expectedLow, 0), formatNumber(w.expectedHigh, 0))
                : w.kind === 'sugar-over-carbs'
                  ? lt.own.warn.sugar
                  : lt.own.warn.sat}
            </Text>
          ))}
          <Text variant="small" tone="textMuted">
            {lt.own.warn.hint}
          </Text>
        </Card>
      ) : null}

      <Text variant="smallStrong" tone="textMuted">
        {lt.own.originTitle}
      </Text>
      <ChipRow options={origins} value={origin} onChange={(o) => changeValues(() => setOrigin(o))} label={lt.own.originTitle} />
      <Text variant="smallStrong" tone="textMuted">
        {lt.own.formTitle}
      </Text>
      <ChipRow options={forms} value={form} onChange={(f) => changeValues(() => setForm(f))} label={lt.own.formTitle} />

      <Checkbox label={lt.own.tick} checked={tick && origin === 'label'} disabled={origin !== 'label'} onChange={setTick} />
      <Text variant="small" tone="textMuted">
        {origin === 'label' ? lt.own.tickHint : lt.own.tickOnlyLabel}
      </Text>

      {codeAsk && scannedCode ? (
        <Card>
          <Notice variant="h2" role="alert">
            {lt.scan.replaceTitle(codeAsk.name)}
          </Notice>
          <Text>{lt.scan.replaceOld(showBarcode(codeAsk.old))}</Text>
          <Text>{lt.scan.replaceNew(showBarcode(scannedCode))}</Text>
          <Button label={lt.scan.replaceConfirm} onPress={() => void save(codeAsk.updateId, true, true)} disabled={busy} fullWidth />
          <Button label={lt.scan.replaceKeep} variant="secondary" onPress={() => void save(codeAsk.updateId, false, true)} disabled={busy} fullWidth />
          <Button label={lt.own.sameBack} variant="secondary" onPress={() => setCodeAsk(null)} disabled={busy} fullWidth />
        </Card>
      ) : null}

      {taken ? (
        <Card>
          <Notice variant="h2" role="alert">
            {(taken.holder ? lt.scan.taken(taken.holder.name) : lt.scan.takenUnknown)}
          </Notice>
          <Text>{lt.scan.takenSaveHint}</Text>
          <Button label={lt.scan.saveWithoutCode} onPress={() => void save(taken.updateId, false, true)} disabled={busy} fullWidth />
        </Card>
      ) : null}

      {same && otherUnit && !codeAsk && !moveAsk ? (
        <Card>
          <Text variant="h2" role="alert">
            {lt.own.versionTitle(same.name, unitWord(same.basis))}
          </Text>
          <Text>{lt.own.versionHint}</Text>
          <Button label={unit === 'ml' ? lt.own.versionCreateMl : lt.own.versionCreateG} onPress={() => createVersion(same)} disabled={busy} fullWidth />
          <Button label={lt.own.sameBack} variant="secondary" onPress={() => setSame(null)} disabled={busy} fullWidth />
        </Card>
      ) : null}

      {moveAsk ? (
        <Card>
          <Text variant="h2" role="alert">
            {lt.own.moveCodeTitle(showBarcode(moveAsk.own.barcode ?? ''))}
          </Text>
          <Text>{lt.own.moveCodeHint}</Text>
          <Button label={lt.own.moveCodeYes} onPress={() => void save(null, true, true, moveAsk.id)} disabled={busy} fullWidth />
          <Button label={lt.own.moveCodeNo} variant="secondary" onPress={() => void save(null, false, true)} disabled={busy} fullWidth />
          <Button label={lt.own.sameBack} variant="secondary" onPress={() => setMoveAsk(null)} disabled={busy} fullWidth />
        </Card>
      ) : null}

      {same && !otherUnit && !codeAsk ? (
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
        <Notice tone="error" role="alert">
          {p.fix}
        </Notice>
      ) : null}
      {failure ? (
        <Notice tone="error" role="alert">
          {failure}
        </Notice>
      ) : null}
      <Button label={busy ? lt.own.saving : lt.own.save} onPress={() => void save(null)} disabled={busy || same !== null || codeAsk !== null || moveAsk !== null} fullWidth />
    </Screen>
  );
}

const styles = StyleSheet.create({
  indent: { paddingLeft: SPACE.lg },
});
