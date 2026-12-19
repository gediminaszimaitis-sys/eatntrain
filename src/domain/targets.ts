import { parseDecimal } from '../i18n/format.ts';

/** A day's targets. Unset values are null (never 0). */
export type Target = {
  id: string;
  /** The first day the target applies; it stays valid until a later row starts. */
  validFrom: string;
  kcal: number | null;
  proteinG: number | null;
  fatG: number | null;
  carbsG: number | null;
  waterMl: number | null;
};

export type TargetRow = {
  id: string;
  valid_from: string;
  kcal: number | null;
  protein_g: number | string | null;
  fat_g: number | string | null;
  carbs_g: number | string | null;
  water_ml: number | null;
};
export const TARGET_COLUMNS = 'id, valid_from, kcal, protein_g, fat_g, carbs_g, water_ml';

const num = (v: number | string | null): number | null => (v === null || v === undefined ? null : Number(v));
export const toTarget = (r: TargetRow): Target => ({
  id: r.id, validFrom: r.valid_from, kcal: r.kcal, proteinG: num(r.protein_g), fatG: num(r.fat_g), carbsG: num(r.carbs_g), waterMl: r.water_ml,
});

export const KCAL_MIN = 500;
export const KCAL_MAX = 10000;
export const PROTEIN_MAX = 999;

export type TargetInput = { kcal: number | null; proteinG: number | null };
export type TargetInputProblem = { kcal?: 'range' | 'whole'; protein?: 'range'; none?: true };

/** What was typed in the two fields. An empty field means "no target for that"; at least one must be filled. */
export function parseTargetInput(kcalText: string, proteinText: string): { ok: true; value: TargetInput } | { ok: false; problems: TargetInputProblem } {
  const problems: TargetInputProblem = {};
  const kcalRaw = kcalText.trim();
  const proteinRaw = proteinText.trim();
  let kcal: number | null = null;
  let proteinG: number | null = null;
  if (kcalRaw !== '') {
    const n = parseDecimal(kcalRaw);
    if (n === null || n < KCAL_MIN || n > KCAL_MAX) problems.kcal = 'range';
    else if (!Number.isInteger(n)) problems.kcal = 'whole';
    else kcal = n;
  }
  if (proteinRaw !== '') {
    const n = parseDecimal(proteinRaw);
    if (n === null || n <= 0 || n > PROTEIN_MAX) problems.protein = 'range';
    else proteinG = Math.round(n * 10) / 10;
  }
  if (kcalRaw === '' && proteinRaw === '') problems.none = true;
  return Object.keys(problems).length > 0 ? { ok: false, problems } : { ok: true, value: { kcal, proteinG } };
}

/** How much is left of a target, from what is eaten. The sum of the known kcal only: an incomplete day says so on the screen. */
export type Remaining = { status: 'left' | 'met' | 'over'; amount: number };
