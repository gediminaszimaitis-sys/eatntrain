// Open Food Facts nutrition values -> the numbers per 100 g that our `off_foods` table can hold (R3).
// This file knows nothing about the shape of the OFF reply (that is read in the server function, after it has been checked
// against the API version in use); it takes plain numbers and decides what they may become. No React, no Supabase.
// Rules (CLAUDE.md): a missing value is null, never 0; a printed 0 stays 0; 100 ml is never taken for 100 g; the same checks
// as the database (a row the database would refuse is not stored); OFF values never become our "verified".
// Self-contained on purpose (imports only nutrient-input.ts): the Edge Function barcode-lookup keeps byte-identical copies of this file,
// nutrient-input.ts and barcode.ts (a test compares them). The softer kcal-against-macros warnings are shown by the app (off-warnings.ts).
import { parseNutrientInput } from './nutrient-input.ts';

/** Same numbers as in own-food.ts (a test compares them). */
export const KCAL_PER_KJ = 1 / 4.184;
export const SALT_PER_SODIUM = 2.5;

/** How OFF qualified a number ("<0.1", "~12"). Kept next to the stored number, never dropped. */
export type OffMark = '<' | '<=' | '~' | '>=' | '>';
export const OFF_MARKS: readonly OffMark[] = ['<', '<=', '~', '>=', '>'];

/** What the numbers are "per": 100 g, 100 ml, or the product says nothing / says something else (a serving). */
export type OffBasis = 'g' | 'ml' | 'unknown';

export type OffRaw = {
  basis: OffBasis;
  kcal?: number | null;
  kj?: number | null;
  protein?: number | null;
  fat?: number | null;
  carbs?: number | null;
  fiber?: number | null;
  sugar?: number | null;
  satFat?: number | null;
  salt?: number | null;
  /** Sodium in GRAMS per 100 g (as OFF gives it). */
  sodiumG?: number | null;
  /** The qualifier OFF gave to a number, by field. */
  marks?: Partial<Record<keyof OffPer100 | 'kj' | 'sodium', OffMark>>;
};

export type OffPer100 = {
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  fiber: number | null;
  sugar: number | null;
  satFat: number | null;
  salt: number | null;
};

/** What is known about a stored number: OFF's qualifier, or that it was worked out from kJ / sodium. */
export type ValueMark = OffMark | 'from_kj' | 'from_sodium';
export type OffMarks = Partial<Record<keyof OffPer100, ValueMark>> & {
  /** The qualifier OFF gave to the kJ / sodium number a derived kcal / salt was worked out from ("~" stays with the result). */
  kcal_qualifier?: OffMark;
  salt_qualifier?: OffMark;
};

export type OffProblem =
  | { field: keyof OffPer100 | 'kj' | 'sodium'; kind: 'invalid' | 'range' }
  | { field: 'sugar' | 'satFat' | 'macros'; kind: 'inconsistent' };

export type OffResult =
  | {
      status: 'ok';
      values: OffPer100;
      /** kcal came from kJ (÷ 4.184) / salt came from sodium (× 2.5), because the product has no kcal / salt of its own. */
      derived: { kcalFromKj: boolean; saltFromSodium: boolean };
      /** Qualifiers of the stored numbers ("<", "~" ...), and which ones were worked out from kJ / sodium. Only fields that have a value. */
      marks: OffMarks;
    }
  /** Liquids (per 100 ml) and products with an unclear basis are not 100 g values: label photo or typing by hand. */
  | { status: 'needs-label'; why: 'liquid' | 'unknown-basis' }
  /** The numbers contradict each other or the database limits: not stored, the person is offered a label photo / typing. */
  | { status: 'conflict'; problems: OffProblem[] }
  /** Not a single value: the product is known by name only. */
  | { status: 'empty' };

const LIMIT: Record<keyof OffPer100, number> = { kcal: 1000, protein: 100, fat: 100, carbs: 100, fiber: 100, sugar: 100, satFat: 100, salt: 100 };
const FIELDS = Object.keys(LIMIT) as (keyof OffPer100)[];

const num = (v: unknown): number | null | 'bad' => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'bad';
  return v;
};

export function offValues(raw: OffRaw): OffResult {
  if (raw.basis === 'ml') return { status: 'needs-label', why: 'liquid' };
  if (raw.basis !== 'g') return { status: 'needs-label', why: 'unknown-basis' };

  const problems: OffProblem[] = [];
  const read = (field: keyof OffPer100 | 'kj' | 'sodium', value: unknown, max: number, decimals: number): number | null => {
    const n = num(value);
    if (n === 'bad') { problems.push({ field, kind: 'invalid' }); return null; }
    const parsed = parseNutrientInput(n, { max, decimals });
    if (!parsed.ok) { problems.push({ field, kind: parsed.reason === 'too-large' ? 'range' : 'invalid' }); return null; }
    return parsed.value;
  };

  const values: OffPer100 = {
    kcal: read('kcal', raw.kcal, LIMIT.kcal, 1),
    protein: read('protein', raw.protein, LIMIT.protein, 3),
    fat: read('fat', raw.fat, LIMIT.fat, 3),
    carbs: read('carbs', raw.carbs, LIMIT.carbs, 3),
    fiber: read('fiber', raw.fiber, LIMIT.fiber, 3),
    sugar: read('sugar', raw.sugar, LIMIT.sugar, 3),
    satFat: read('satFat', raw.satFat, LIMIT.satFat, 3),
    salt: read('salt', raw.salt, LIMIT.salt, 3),
  };
  const kj = read('kj', raw.kj, 4200, 1);
  const sodiumG = read('sodium', raw.sodiumG, 40, 3);

  // The product's own kcal / salt win. Only when they are missing do kJ / sodium stand in, and that is reported.
  const derived = { kcalFromKj: false, saltFromSodium: false };
  if (values.kcal === null && kj !== null) {
    values.kcal = Math.round(kj * KCAL_PER_KJ * 10) / 10;
    derived.kcalFromKj = true;
  }
  if (values.salt === null && sodiumG !== null) {
    values.salt = Math.round(sodiumG * SALT_PER_SODIUM * 1000) / 1000;
    derived.saltFromSodium = true;
  }

  // Exactly what the database refuses (per100_valid), so a row that would be refused is never sent.
  if (values.sugar !== null && values.carbs !== null && values.sugar > values.carbs + 0.5) problems.push({ field: 'sugar', kind: 'inconsistent' });
  if (values.satFat !== null && values.fat !== null && values.satFat > values.fat + 0.5) problems.push({ field: 'satFat', kind: 'inconsistent' });
  if ((values.protein ?? 0) + (values.fat ?? 0) + (values.carbs ?? 0) > 100.5) problems.push({ field: 'macros', kind: 'inconsistent' });
  if (problems.length > 0) return { status: 'conflict', problems };

  if (FIELDS.every((f) => values[f] === null)) return { status: 'empty' };

  const marks: OffMarks = {};
  for (const f of FIELDS) {
    const m = raw.marks?.[f];
    if (values[f] !== null && m && (OFF_MARKS as readonly string[]).includes(m)) marks[f] = m;
  }
  const okMark = (m: unknown): m is OffMark => typeof m === 'string' && (OFF_MARKS as readonly string[]).includes(m);
  if (derived.kcalFromKj) {
    marks.kcal = 'from_kj';
    if (okMark(raw.marks?.kj)) marks.kcal_qualifier = raw.marks.kj;
  }
  if (derived.saltFromSodium) {
    marks.salt = 'from_sodium';
    if (okMark(raw.marks?.sodium)) marks.salt_qualifier = raw.marks.sodium;
  }
  return { status: 'ok', values, derived, marks };
}
