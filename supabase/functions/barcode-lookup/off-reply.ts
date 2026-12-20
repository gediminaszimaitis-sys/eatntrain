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
  for (const s of inputSets) {
    if (isObj(s) && s.source !== 'estimate' && (s.per === '100ml' || s.per_unit === 'ml')) return 'a per 100 ml set exists';
  }
  if (typeof p.quantity === 'string' && VOLUME.test(p.quantity)) return 'quantity in ml / l';
  if (typeof p.serving_size === 'string' && VOLUME.test(p.serving_size)) return 'serving in ml / l';
  return null;
}

const SOURCES = new Set(['manufacturer', 'packaging']);

type Grab = { value: number; mark: OffMark | null } | null;

export function readOffReply(json: unknown, requestedCode: string): OffRead {
  if (!isObj(json)) return { kind: 'bad_reply', why: 'not an object' };
  const result = isObj(json.result) ? json.result : null;
  if (result?.id === 'product_not_found') return { kind: 'not_found' };
  if (json.status !== 'success') return { kind: 'bad_reply', why: 'status' };
  const p = json.product;
  if (!isObj(p)) return { kind: 'bad_reply', why: 'no product' };
  if (typeof json.code !== 'string' || bare(json.code) !== bare(requestedCode)) return { kind: 'bad_reply', why: 'other code' };
  if (typeof p.schema_version !== 'number' || !KNOWN_SCHEMA_VERSIONS.includes(p.schema_version)) {
    return { kind: 'bad_reply', why: `schema_version ${typeof p.schema_version === 'number' ? p.schema_version : 'missing'}` };
  }
  const nutrition = p.nutrition;
  if (!isObj(nutrition) || !isObj(nutrition.aggregated_set) || !isObj(nutrition.aggregated_set.nutrients) || !Array.isArray(nutrition.input_sets)) {
    return { kind: 'bad_reply', why: 'nutrition structure' };
  }
  const agg = nutrition.aggregated_set;
  const nutrients = agg.nutrients as Record<string, unknown>;
  const ignored: Ignored = { estimated: 0, per: 0, unit: 0, source: 0, modifier: 0 };

  const liquid = liquidReason(p, agg, nutrition.input_sets);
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

  return { kind: 'product', name: pickName(p), brand: pickBrand(p), servingG, raw, liquid, ignored };
}
