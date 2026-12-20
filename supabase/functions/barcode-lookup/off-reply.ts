// Reads the Open Food Facts API v3.6 product answer (schema_version 1004; checked on real products on 2026-12-20, see docs/SPRENDIMAI.md).
// It decides only what the answer SAYS; what the numbers may become is decided by off-values.ts. Pure functions, no network.
//
// The format (docs: openfoodfacts-server docs/api/ref/schemas/product_nutrition_v3.yaml, nutrients_v3_with_source.yaml):
//   product.nutrition.aggregated_set = { per, preparation, nutrients: { "<key>": { value, unit, modifier?, source, source_per, ... } } }
//   product.nutrition.input_sets     = [ { per: "100g" | "100ml" | "serving", per_unit, preparation, source, ... } ]
// An unknown schema_version or a missing / odd structure is "not understood" (never empty values).
import { OFF_MARKS, type OffMark, type OffRaw } from './off-values.ts';

export const KNOWN_SCHEMA_VERSIONS: readonly number[] = [1004];

export type Ignored = { estimated: number; per: number; unit: number; source: number; modifier: number };

export type OffRead =
  | { kind: 'not_found' }
  | { kind: 'bad_reply'; why: string }
  | {
      kind: 'product';
      name: string | null;
      brand: string | null;
      servingG: number | null;
      raw: OffRaw;
      /** Why the numbers are not per 100 g, when they are not (the aggregated set says 100g even for a drink: see below). */
      liquid: string | null;
      /** Numbers left out and why (counts only, for the log). */
      ignored: Ignored;
      /** True when the product has no nutrition data at all (the block, the aggregated set or its numbers are missing). */
      noNutrition?: boolean;
      /** OFF's own state of the reply and how many warnings it carried. */
      replyStatus: 'success' | 'success_with_warnings';
      warnings: number;
    };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Digits of a code without leading zeros: OFF pads codes with zeros (EAN-8 -> 8, 9-12 digits -> 13), so only this is compared. */
const bare = (code: string): string => code.replace(/^0+/, '');

/** Text from OFF made safe to show and to store: no control, zero-width or direction-changing characters, one line, limited length. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text === '') return null;
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join('').trim() : text;
}

/** Lithuanian name if there is one, then the product's own, then English, then the generic name. */
function pickName(p: Record<string, unknown>): string | null {
  for (const key of ['product_name_lt', 'product_name', 'product_name_en', 'generic_name']) {
    const t = cleanText(p[key], 200);
    if (t) return t;
  }
  return null;
}

function pickBrand(p: Record<string, unknown>): string | null {
  const first = typeof p.brands === 'string' ? p.brands.split(',')[0] : null;
  return cleanText(first, 200);
}

/** "1 l", "330 ml", "2 x 250ml", "1,5 L": a quantity in volume units. */
const VOLUME = /(?:^|[^a-z])\d+(?:[.,]\d+)?\s*(?:ml|cl|dl|l|ltr|litre|litres|liter|liters|litras|litrai)s?(?![a-z])/i;

function liquidReason(p: Record<string, unknown>, aggregated: Record<string, unknown>, inputSets: unknown[]): string | null {
  // OFF normalises a drink to "per 100g" in the aggregated set (checked with a cola and an almond drink), so that set cannot tell.
  if (aggregated.per === '100ml') return 'aggregated per 100ml';
  // A set in ml that the maker or the packaging gave is the strongest sign of a drink (the cola and the almond drink both have one,
  // next to a "100g" set OFF added itself, so the existence of a 100 g set tells nothing).
  const real = inputSets.filter((s): s is Record<string, unknown> => isObj(s) && SOURCES.has(String(s.source)));
  for (const s of inputSets) {
    if (isObj(s) && s.source !== 'estimate' && (s.per === '100ml' || s.per_unit === 'ml')) return 'a per 100 ml set exists';
  }
  const volumeText = typeof p.quantity === 'string' && VOLUME.test(p.quantity) ? 'quantity in ml / l'
    : typeof p.serving_size === 'string' && VOLUME.test(p.serving_size) ? 'serving in ml / l' : null;
  if (!volumeText) return null;
  // A volume only in the text (ice cream "500 ml", a serving in ml) does not make a food a drink when the maker or the packaging
  // plainly gave values per 100 g, as sold, and nothing at all in ml.
  if (real.some((s) => s.per === '100g' && s.preparation === 'as_sold')) return null;
  return volumeText;
}

const SOURCES = new Set(['manufacturer', 'packaging']);

type Grab = { value: number; mark: OffMark | null } | null;

export function readOffReply(json: unknown, requestedCode: string): OffRead {
  if (!isObj(json)) return { kind: 'bad_reply', why: 'not an object' };
  const result = isObj(json.result) ? json.result : null;
  if (result?.id === 'product_not_found') return { kind: 'not_found' };
  // OFF's states (API.pm, determine_response_result): success, success_with_warnings, success_with_errors, failure. Only the first two are used.
  if (json.status !== 'success' && json.status !== 'success_with_warnings') return { kind: 'bad_reply', why: 'status' };
  const warnings = Array.isArray(json.warnings) ? json.warnings.length : 0;
  const replyStatus: 'success' | 'success_with_warnings' = json.status;
  const p = json.product;
  if (!isObj(p)) return { kind: 'bad_reply', why: 'no product' };
  if (typeof json.code !== 'string' || bare(json.code) !== bare(requestedCode)) return { kind: 'bad_reply', why: 'other code' };
  if (typeof p.schema_version !== 'number' || !KNOWN_SCHEMA_VERSIONS.includes(p.schema_version)) {
    return { kind: 'bad_reply', why: `schema_version ${typeof p.schema_version === 'number' ? p.schema_version : 'missing'}` };
  }
  // A field that is not there (or empty) means "this product has no numbers": a known product without values. A field that is there
  // with an unexpected type means the format is not what we know: not understood.
  const absent = (v: unknown): boolean => v === undefined || v === null || (isObj(v) && Object.keys(v).length === 0);
  const nutrition = p.nutrition;
  const noValues = (): OffRead => ({ kind: 'product', name: pickName(p), brand: pickBrand(p), servingG: null, raw: { basis: 'unknown' }, liquid: null, noNutrition: true, ignored: { estimated: 0, per: 0, unit: 0, source: 0, modifier: 0 }, replyStatus, warnings });
  if (absent(nutrition)) return noValues();
  if (!isObj(nutrition)) return { kind: 'bad_reply', why: 'nutrition structure' };
  if (absent(nutrition.aggregated_set)) return noValues();
  if (!isObj(nutrition.aggregated_set)) return { kind: 'bad_reply', why: 'nutrition structure' };
  if (absent(nutrition.aggregated_set.nutrients)) return noValues();
  if (!isObj(nutrition.aggregated_set.nutrients)) return { kind: 'bad_reply', why: 'nutrition structure' };
  if (nutrition.input_sets !== undefined && nutrition.input_sets !== null && !Array.isArray(nutrition.input_sets)) return { kind: 'bad_reply', why: 'nutrition structure' };
  const inputSets: unknown[] = Array.isArray(nutrition.input_sets) ? nutrition.input_sets : [];
  const agg = nutrition.aggregated_set;
  const nutrients = agg.nutrients as Record<string, unknown>;
  const ignored: Ignored = { estimated: 0, per: 0, unit: 0, source: 0, modifier: 0 };

  const liquid = liquidReason(p, agg, inputSets);
  const basis: OffRaw['basis'] = liquid ? 'ml' : agg.per === '100g' && agg.preparation === 'as_sold' ? 'g' : 'unknown';

  const marks: NonNullable<OffRaw['marks']> = {};
  /** One number: only what the product's maker or its packaging says, per 100 g, in the unit we expect. Estimates are never used. */
  const grab = (key: string, unit: string, field: keyof NonNullable<OffRaw['marks']>): Grab => {
    const n = nutrients[key];
    if (n === undefined || n === null) return null;
    if (!isObj(n)) {
      ignored.unit++;
      return null;
    }
    if (n.source === 'estimate') {
      ignored.estimated++;
      return null;
    }
    if (typeof n.source !== 'string' || !SOURCES.has(n.source)) {
      ignored.source++;
      return null;
    }
    if (n.source_per !== '100g') {
      ignored.per++;
      return null;
    }
    if (n.unit !== unit || typeof n.value !== 'number' || !Number.isFinite(n.value)) {
      ignored.unit++;
      return null;
    }
    let mark: OffMark | null = null;
    if (n.modifier !== undefined && n.modifier !== null) {
      if (typeof n.modifier !== 'string' || !(OFF_MARKS as readonly string[]).includes(n.modifier)) {
        ignored.modifier++;
        return null;
      }
      mark = n.modifier as OffMark;
    }
    if (mark) marks[field] = mark;
    return { value: n.value, mark };
  };
  const v = (g: Grab): number | null => (g ? g.value : null);

  const kj = grab('energy-kj', 'kJ', 'kj') ?? grab('energy', 'kJ', 'kj');
  const raw: OffRaw = {
    basis,
    kcal: v(grab('energy-kcal', 'kcal', 'kcal')),
    kj: v(kj),
    protein: v(grab('proteins', 'g', 'protein')),
    fat: v(grab('fat', 'g', 'fat')),
    carbs: v(grab('carbohydrates', 'g', 'carbs')),
    fiber: v(grab('fiber', 'g', 'fiber')),
    sugar: v(grab('sugars', 'g', 'sugar')),
    satFat: v(grab('saturated-fat', 'g', 'satFat')),
    salt: v(grab('salt', 'g', 'salt')),
    sodiumG: v(grab('sodium', 'g', 'sodium')),
    marks,
  };

  // a serving in grams (never for a drink: its serving is in ml)
  let servingG: number | null = null;
  if (!liquid && typeof p.serving_quantity === 'number' && Number.isFinite(p.serving_quantity) && p.serving_quantity > 0 && p.serving_quantity <= 20000
      && typeof p.serving_size === 'string' && /\d\s*g\b/i.test(p.serving_size)) {
    servingG = Math.round(p.serving_quantity * 10) / 10;
  }

  return { kind: 'product', name: pickName(p), brand: pickBrand(p), servingG, raw, liquid, ignored, replyStatus, warnings };
}
