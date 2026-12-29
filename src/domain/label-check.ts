// Is a label (or the numbers typed from one) possible? A misread number is the commonest mistake of a label photo, so
// impossible combinations are found here, before anything is saved. No React and no Supabase.
// Rules: unknown is null and is never guessed or turned into 0 - when a needed number is missing the check is skipped.
//   ERROR   protein + fat + carbohydrate (+ fibre when given) is more than the amount they are in (100 g; for a drink 100 ml
//           with 5 % slack, because 100 ml can weigh more than 100 g); sugars more than carbohydrate; saturates more than fat.
//   WARNING energy printed vs energy of the macros (4 / 9 / 4 kcal per g, fibre 2) more than 15 % off; kcal and kJ both printed
//           and more than about 5 % off each other (1 kcal = 4,184 kJ).
// Every issue lists the SUSPECT FIELDS, so the screen can mark them.
import { expectedKcal, type LabelNutrients, type Values, type ValueField } from './own-food.ts';
import { parseNutrientInput } from './nutrient-input.ts';

export type CheckKind = 'macros-over-limit' | 'sugar-over-carbs' | 'sat-over-fat' | 'energy-macros' | 'energy-kj';
export type CheckIssue = {
  kind: CheckKind;
  /** error: impossible, the person must correct or confirm; warning: odd, shown only. */
  severity: 'error' | 'warning';
  /** The form fields that may be the misread ones. */
  fields: ValueField[];
  /** The numbers the message quotes (sum in g or ml, or the printed and expected energy). */
  sum?: number;
  kcal?: number;
  expectedLow?: number;
  expectedHigh?: number;
  kj?: number;
};

export type CheckInput = {
  kcal: number | null;
  /** Printed kJ, when the label has them (a kcal that was calculated from kJ is NOT passed as both). */
  kj?: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  fiber: number | null;
  sugar: number | null;
  satFat: number | null;
  alcohol?: number | null;
};
export type CheckOptions = {
  /** The numbers are for this many grams or millilitres (100 for a "per 100 g" column, the portion size for a portion). null = not known. */
  amount: number | null;
  unit: 'g' | 'ml';
};

/** Slack for numbers printed rounded: 0,5 g in total for a food; 5 % for a drink. */
export const SUM_SLACK_G = 0.5;
export const SUM_SLACK_ML = 0.05;
/** Printed rounding of sugars / saturates against carbohydrate / fat. */
export const PART_SLACK = 0.1;
export const ENERGY_TOLERANCE = 0.15;
export const KJ_TOLERANCE = 0.05;

const known = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);
const round1 = (n: number) => Math.round(n * 10) / 10;

export function checkNumbers(v: CheckInput, o: CheckOptions): CheckIssue[] {
  const out: CheckIssue[] = [];
  const amount = o.amount !== null && o.amount > 0 ? o.amount : null;

  // 1. the macros cannot weigh more than what they are in
  if (amount !== null && known(v.protein) && known(v.fat) && known(v.carbs)) {
    const sum = v.protein + v.fat + v.carbs + (known(v.fiber) ? v.fiber : 0);
    const limit = o.unit === 'ml' ? amount * (1 + SUM_SLACK_ML) : amount + SUM_SLACK_G;
    if (sum > limit) out.push({ kind: 'macros-over-limit', severity: 'error', fields: ['protein', 'fat', 'carbs', ...(known(v.fiber) ? (['fiber'] as const) : [])], sum: round1(sum) });
  }
  // 2. a part cannot be larger than the whole
  if (known(v.sugar) && known(v.carbs) && v.sugar > v.carbs + PART_SLACK) out.push({ kind: 'sugar-over-carbs', severity: 'error', fields: ['sugar', 'carbs'] });
  if (known(v.satFat) && known(v.fat) && v.satFat > v.fat + PART_SLACK) out.push({ kind: 'sat-over-fat', severity: 'error', fields: ['satFat', 'fat'] });

  // 3. energy. Printed kcal, or kJ / 4,184 when only kJ is printed
  const kcal = known(v.kcal) ? v.kcal : known(v.kj) ? v.kj / 4.184 : null;
  if (known(v.kcal) && known(v.kj) && v.kj > 0) {
    const fromKj = v.kj / 4.184;
    if (Math.abs(v.kcal - fromKj) > Math.max(KJ_TOLERANCE * fromKj, 1.5)) out.push({ kind: 'energy-kj', severity: 'warning', fields: ['kcal'], kcal: v.kcal, kj: v.kj, expectedLow: Math.round(fromKj), expectedHigh: Math.round(fromKj) });
  }
  if (amount !== null && kcal !== null && known(v.protein) && known(v.fat) && known(v.carbs)) {
    const k = 100 / amount; // the range logic below is per 100
    const per100: Values = {
      kcal: kcal * k, protein: v.protein * k, fat: v.fat * k, carbs: v.carbs * k, fiber: known(v.fiber) ? v.fiber * k : null,
      sugar: null, satFat: null, salt: null, alcohol: known(v.alcohol) ? v.alcohol * k : null,
    };
    const e = expectedKcal(per100);
    if (e) {
      const tol = Math.max(ENERGY_TOLERANCE * e.high, 10);
      const tolLow = Math.max(ENERGY_TOLERANCE * e.low, 10);
      if (per100.kcal !== null && (per100.kcal > e.high + tol || per100.kcal < e.low - tolLow)) {
        out.push({ kind: 'energy-macros', severity: 'warning', fields: ['kcal', 'protein', 'fat', 'carbs'], kcal: Math.round(per100.kcal), expectedLow: Math.round(e.low), expectedHigh: Math.round(e.high) });
      }
    }
  }
  return out;
}

/** What is typed in the form -> numbers for the check: empty or unreadable text is unknown (null), never 0. */
export function checkInputFromText(text: Record<ValueField, string>, kj: number | null = null): CheckInput {
  const num = (f: ValueField): number | null => {
    const r = parseNutrientInput(text[f], { max: 1e6, decimals: 3 });
    return r.ok ? r.value : null;
  };
  return { kcal: num('kcal'), kj, protein: num('protein'), fat: num('fat'), carbs: num('carbs'), fiber: num('fiber'), sugar: num('sugar'), satFat: num('satFat'), alcohol: num('alcohol') };
}

/** The same check for one column of a label as the function read it (before it becomes form values). */
export function checkLabelColumn(n: LabelNutrients, column: 'per_100g' | 'per_100ml' | 'per_portion', size: { portion_g: number | null; portion_ml: number | null } = { portion_g: null, portion_ml: null }): CheckIssue[] {
  let amount: number | null;
  let unit: 'g' | 'ml' = 'g';
  if (column === 'per_100g') amount = 100;
  else if (column === 'per_100ml') { amount = 100; unit = 'ml'; }
  else if (size.portion_g !== null) amount = size.portion_g;
  else if (size.portion_ml !== null) { amount = size.portion_ml; unit = 'ml'; }
  else amount = null; // a portion of unknown size: the sum and the energy cannot be judged, only the parts
  return checkNumbers(
    { kcal: n.kcal, kj: n.kj, protein: n.protein_g, fat: n.fat_g, carbs: n.carbs_g, fiber: n.fiber_g, sugar: n.sugar_g, satFat: n.sat_fat_g },
    { amount, unit },
  );
}

export const hasErrors = (issues: readonly CheckIssue[]) => issues.some((i) => i.severity === 'error');
export const flaggedFields = (issues: readonly CheckIssue[], severity: 'error' | 'warning' = 'error'): ValueField[] => [...new Set(issues.filter((i) => i.severity === severity).flatMap((i) => i.fields))];
