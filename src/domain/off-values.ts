// Open Food Facts nutrition values -> the numbers per 100 g that our `off_foods` table can hold (R3).
// This file knows nothing about the shape of the OFF reply (that is read in the server function, after it has been checked
// against the API version in use); it takes plain numbers and decides what they may become. No React, no Supabase.
// Rules (CLAUDE.md): a missing value is null, never 0; a printed 0 stays 0; 100 ml is never taken for 100 g (and 100 g never for 100 ml:
// a drink is read ONLY from its own "as sold, per 100 ml" set, nothing is converted, there is no density); the same checks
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

/**
 * What the numbers are "per": 100 g; 100 ml (read from a maker's / packaging "as sold, per 100 ml" set); 'liquid' (it looks like a drink but
 * there is no such set to read); or the product says nothing / says something else (a serving).
 */
export type OffBasis = 'g' | 'ml' | 'liquid' | 'unknown';

/** Ethanol per 100 ml of a drink with the given % by volume (0.789 g/ml). */
export const ETHANOL_G_PER_ML = 0.789;
/** Two sets of one drink (per 100 ml and per 100 g) disagree about kcal: more than this share AND more than this many kcal. */
export const SETS_DIFFER_RATIO = 0.1;
export const SETS_DIFFER_KCAL = 3;
export const setsDiffer = (a: number, b: number): boolean => Math.abs(a - b) > SETS_DIFFER_KCAL && Math.abs(a - b) > SETS_DIFFER_RATIO * Math.max(a, b);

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
  /** A drink only: alcohol as OFF gives it, in % by volume. */
  alcoholVol?: number | null;
  /** A drink only: kcal of the maker's / packaging per 100 g set of the same product, if there is one (only to compare the two sets). */
  otherSetKcal?: number | null;
  /** The qualifier OFF gave to a number, by field. */
  marks?: Partial<Record<keyof OffPer100 | 'kj' | 'sodium' | 'alcohol', OffMark>>;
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
export type ValueMark = OffMark | 'from_kj' | 'from_sodium' | 'from_abv';
export type OffMarks = Partial<Record<keyof OffPer100, ValueMark>> & {
  /** The qualifier OFF gave to the kJ / sodium number a derived kcal / salt was worked out from ("~" stays with the result). */
  kcal_qualifier?: OffMark;
  salt_qualifier?: OffMark;
  /** Ethanol (g per 100 ml) worked out from % by volume: 'from_abv' (with the qualifier OFF gave to the %). */
  alcohol?: 'from_abv';
  alcohol_qualifier?: OffMark;
};

export type OffProblem =
  | { field: keyof OffPer100 | 'kj' | 'sodium' | 'alcohol'; kind: 'invalid' | 'range' }
  | { field: 'sugar' | 'satFat' | 'macros'; kind: 'inconsistent' };

export type OffResult =
  | {
      status: 'ok';
      /** What `values` are per: 100 g or 100 ml. */
      basis: 'g' | 'ml';
      values: OffPer100;
      /** Ethanol, g per 100 ml (drinks with alcohol only), worked out from % by volume. */
      alcoholG: number | null;
      /** kcal came from kJ (÷ 4.184) / salt came from sodium (× 2.5), because the product has no kcal / salt of its own. */
      derived: { kcalFromKj: boolean; saltFromSodium: boolean };
      /** Qualifiers of the stored numbers ("<", "~" ...), and which ones were worked out from kJ / sodium. Only fields that have a value. */
      marks: OffMarks;
    }
  /** A drink without a usable per 100 ml set, a drink whose two sets disagree, and products with an unclear basis: label photo or typing by hand. */
  | { status: 'needs-label'; why: 'liquid' | 'liquid-sets-differ' | 'unknown-basis' }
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
  if (raw.basis === 'liquid') return { status: 'needs-label', why: 'liquid' };
  if (raw.basis !== 'g' && raw.basis !== 'ml') return { status: 'needs-label', why: 'unknown-basis' };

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
  // alcohol (a drink only): % by volume -> g of ethanol per 100 ml
  let alcoholG: number | null = null;
  const abv = raw.basis === 'ml' ? num(raw.alcoholVol) : null;
  if (abv === 'bad') problems.push({ field: 'alcohol', kind: 'invalid' });
  else if (abv !== null) {
    if (abv < 0 || abv > 100) problems.push({ field: 'alcohol', kind: 'range' });
    else alcoholG = Math.round(abv * ETHANOL_G_PER_ML * 1000) / 1000;
  }
  if (problems.length > 0) return { status: 'conflict', problems };

  if (FIELDS.every((f) => values[f] === null) && alcoholG === null) return { status: 'empty' };

  // a drink: its two sets must tell the same story (relative AND absolute limit: a 1 and a 2 kcal drink are not "far apart")
  if (raw.basis === 'ml' && values.kcal !== null && typeof raw.otherSetKcal === 'number' && Number.isFinite(raw.otherSetKcal) && setsDiffer(values.kcal, raw.otherSetKcal)) {
    return { status: 'needs-label', why: 'liquid-sets-differ' };
  }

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
  if (alcoholG !== null) {
    marks.alcohol = 'from_abv';
    if (okMark(raw.marks?.alcohol)) marks.alcohol_qualifier = raw.marks.alcohol;
  }
  return { status: 'ok', basis: raw.basis, values, alcoholG, derived, marks };
}
