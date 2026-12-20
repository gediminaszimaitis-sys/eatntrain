// The person's own products (public.foods): the form, a label read by the AI turned into form values, checks that catch a
// misread number, and how far a product can be trusted. No React and no Supabase here.
// Rules (CLAUDE.md): unknown is null, never 0; the AI only copies label numbers - every conversion below is ours and is shown.
import { parseNutrientInput } from './nutrient-input.ts';
import type { Nullable } from './nutrition.ts';
import type { Basis } from './diary.ts';
import type { ReferenceFood } from './reference-food.ts';
import { toNumberOrNull } from './reference-food.ts';

export type Origin = 'label' | 'manual' | 'ai_guess';
export type FoodForm = 'dry' | 'prepared';

/** The values the form has, per 100 g. */
export const VALUE_FIELDS = ['kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'satFat', 'salt', 'alcohol'] as const;
export type ValueField = (typeof VALUE_FIELDS)[number];
export type Values = Record<ValueField, Nullable>;
/** What is typed: text per field. Empty = unknown. */
export type FormText = Record<ValueField, string>;
export const emptyText = (): FormText => ({ kcal: '', protein: '', fat: '', carbs: '', fiber: '', sugar: '', satFat: '', salt: '', alcohol: '' });

export const KCAL_PER_KJ = 1 / 4.184;
/** Salt = sodium x 2.5 (sodium in mg -> salt in g). */
export const SALT_PER_SODIUM = 2.5;

/** Limits equal to the database (public.per100_valid) and extra_nutrient_limits. */
const MAX: Record<ValueField, number> = { kcal: 1000, protein: 100, fat: 100, carbs: 100, fiber: 100, sugar: 100, satFat: 100, salt: 100, alcohol: 100 };
const DECIMALS: Record<ValueField, number> = { kcal: 1, protein: 3, fat: 3, carbs: 3, fiber: 3, sugar: 3, satFat: 3, salt: 3, alcohol: 3 };

export type Problem = 'invalid' | 'range' | 'too-small' | 'required' | 'sugar-over-carbs' | 'sat-over-fat' | 'macros-over-100' | 'name-long';
export type FormProblems = Partial<Record<ValueField | 'name' | 'brand' | 'sum', Problem>>;

export type ParsedForm =
  | { ok: true; name: string; brand: string | null; values: Values }
  | { ok: false; problems: FormProblems };

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** Hard problems only (what the database would refuse). Warnings are `warnings()`. */
export function parseOwnFoodForm(name: string, brand: string, text: FormText): ParsedForm {
  const problems: FormProblems = {};
  const nm = name.replace(/\s+/g, ' ').trim();
  if (!nm) problems.name = 'required';
  else if (nm.length > 200) problems.name = 'name-long';
  const br = brand.replace(/\s+/g, ' ').trim();
  if (br.length > 200) problems.brand = 'name-long';
  const values = {} as Values;
  for (const f of VALUE_FIELDS) {
    const r = parseNutrientInput(text[f], { max: MAX[f], decimals: DECIMALS[f] });
    if (r.ok) values[f] = r.value;
    else {
      problems[f] = r.reason === 'too-large' ? 'range' : r.reason === 'too-small' ? 'too-small' : 'invalid';
      values[f] = null;
    }
  }
  if (!problems.sugar && values.sugar !== null && values.carbs !== null && values.sugar > values.carbs + 0.5) problems.sugar = 'sugar-over-carbs';
  if (!problems.satFat && values.satFat !== null && values.fat !== null && values.satFat > values.fat + 0.5) problems.satFat = 'sat-over-fat';
  const macros = (values.protein ?? 0) + (values.fat ?? 0) + (values.carbs ?? 0);
  if (!problems.protein && !problems.fat && !problems.carbs && macros > 100.5) problems.sum = 'macros-over-100';
  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return { ok: true, name: nm, brand: br || null, values };
}

// ---------------------------------------------------------------------------------------------------------------------
// Warnings (the person may still save: the label may really say so)

export type Warning =
  | { kind: 'kcal-mismatch'; kcal: number; expectedLow: number; expectedHigh: number }
  | { kind: 'sugar-over-carbs' }
  | { kind: 'sat-over-fat' };

/** kcal that protein, fat, carbohydrate (without fibre), fibre and alcohol give (4 / 9 / 4 / 2 / 7 kcal per g). */
export function expectedKcal(v: Values): { low: number; high: number } | null {
  if (v.protein === null || v.fat === null || v.carbs === null) return null;
  const base = 4 * v.protein + 9 * v.fat + 4 * v.carbs + 7 * (v.alcohol ?? 0);
  // fibre adds about 2 kcal per g. Unknown fibre: anything from none to a plausible amount (at most 15 g, never more than is left of the 100 g)
  const fiberMax = v.fiber !== null ? v.fiber : Math.max(0, Math.min(15, 100 - v.protein - v.fat - v.carbs));
  const fiberMin = v.fiber !== null ? v.fiber : 0;
  return { low: base + 2 * fiberMin, high: base + 2 * fiberMax };
}

/** kcal against the macros (more than 15 % off, and more than 10 kcal off, so tiny values do not warn), sugar > carbs, saturates > fat. */
export function warnings(v: Values): Warning[] {
  const out: Warning[] = [];
  const e = expectedKcal(v);
  if (e && v.kcal !== null) {
    const tol = Math.max(0.15 * e.high, 10);
    const tolLow = Math.max(0.15 * e.low, 10);
    if (v.kcal > e.high + tol || v.kcal < e.low - tolLow) out.push({ kind: 'kcal-mismatch', kcal: v.kcal, expectedLow: Math.round(e.low), expectedHigh: Math.round(e.high) });
  }
  if (v.sugar !== null && v.carbs !== null && v.sugar > v.carbs) out.push({ kind: 'sugar-over-carbs' });
  if (v.satFat !== null && v.fat !== null && v.satFat > v.fat) out.push({ kind: 'sat-over-fat' });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// The label the function read (its answer is checked again here)

export type LabelKey = 'kj' | 'kcal' | 'protein_g' | 'fat_g' | 'carbs_g' | 'sugar_g' | 'sat_fat_g' | 'fiber_g' | 'salt_g' | 'sodium_mg';
const LABEL_KEYS: readonly LabelKey[] = ['kj', 'kcal', 'protein_g', 'fat_g', 'carbs_g', 'sugar_g', 'sat_fat_g', 'fiber_g', 'salt_g', 'sodium_mg'];
export type LabelNutrients = Record<LabelKey, number | null> & { less_than: LabelKey[] };
export type LabelVariant = {
  form: 'as_sold' | 'dry' | 'prepared';
  per_100g: LabelNutrients | null;
  per_100ml: LabelNutrients | null;
  per_portion: LabelNutrients | null;
  portion_g: number | null;
  portion_ml: number | null;
};
export type LabelResult = { name: string | null; brand: string | null; variants: LabelVariant[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function parseNutrients(v: unknown): LabelNutrients | null {
  if (!isObj(v)) return null;
  const out = { less_than: [] } as unknown as LabelNutrients;
  let any = false;
  for (const k of LABEL_KEYS) {
    const n = typeof v[k] === 'number' && Number.isFinite(v[k]) && (v[k] as number) >= 0 ? (v[k] as number) : null;
    out[k] = n;
    if (n !== null) any = true;
  }
  if (Array.isArray(v.less_than)) out.less_than = LABEL_KEYS.filter((k) => (v.less_than as unknown[]).includes(k) && out[k] !== null);
  return any ? out : null;
}
const pos = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** The function's answer for a label; null when it is not one. */
export function parseLabelResponse(raw: unknown): { label: LabelResult; dropped: number } | null {
  if (!isObj(raw) || raw.mode !== 'label' || !isObj(raw.label) || !Array.isArray(raw.label.variants)) return null;
  const variants: LabelVariant[] = [];
  for (const it of raw.label.variants.slice(0, 2)) {
    if (!isObj(it)) continue;
    const v: LabelVariant = {
      form: it.form === 'dry' || it.form === 'prepared' ? it.form : 'as_sold',
      per_100g: parseNutrients(it.per_100g),
      per_100ml: parseNutrients(it.per_100ml),
      per_portion: parseNutrients(it.per_portion),
      portion_g: pos(it.portion_g),
      portion_ml: pos(it.portion_ml),
    };
    if (v.per_100g || v.per_100ml || v.per_portion) variants.push(v);
  }
  const s = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, 200) : null);
  return { label: { name: s(raw.label.name), brand: s(raw.label.brand), variants }, dropped: typeof raw.dropped === 'number' ? raw.dropped : 0 };
}

export type Column = 'per_100g' | 'per_portion' | 'per_100ml';

/** How the form values came out of the label: which column, what was converted. Shown to the person next to the values. */
export type Provenance = {
  column: Column;
  /** per_portion: the portion's weight the values were scaled from (x 100 / grams). */
  portionG: number | null;
  /** per_100ml / a portion given in ml: the weight of 100 ml the person gave. */
  gramsPer100ml: number | null;
  /** Portion given in ml and turned into grams with `gramsPer100ml`. */
  portionMl: number | null;
  kcalFromKj: number | null;
  saltFromSodium: number | null;
  /** The label printed "< x": the number is an upper limit. */
  upper: ValueField[];
  /** Set by draftFromLabelUnit: the unit the values are per (100 g or 100 ml). */
  unit?: Basis;
  /** Per portion: values were multiplied by 100 / portion size (x k), shown as "iš porcijos X (×k)". */
  portionFactor?: number | null;
};

export type Draft = { text: FormText; provenance: Provenance; name: string | null; brand: string | null };
export type DraftResult =
  | { status: 'ok'; draft: Draft }
  /** Only a per 100 ml (or ml portion) column: the person must say how much 100 ml weighs. */
  | { status: 'needs-density'; basis: 'per_100ml' | 'per_portion_ml' }
  | { status: 'none' };

const FIELD_OF: Partial<Record<LabelKey, ValueField>> = { kcal: 'kcal', protein_g: 'protein', fat_g: 'fat', carbs_g: 'carbs', fiber_g: 'fiber', sugar_g: 'sugar', sat_fat_g: 'satFat', salt_g: 'salt' };

const fmt = (n: number, d: number) => String(round(n, d)).replace('.', ',');

/**
 * Label variant -> form values per 100 g. Preference: the 100 g column; else the portion column when its weight in grams is known
 * (x 100 / grams); a per 100 ml column is never taken as 100 g - the weight of 100 ml is needed (`gramsPer100ml`).
 * Only kJ -> kcal (/ 4.184) and sodium -> salt (x 2.5), and only when the label did not print kcal / salt itself.
 */
export function draftFromLabel(variant: LabelVariant, label: { name: string | null; brand: string | null }, opts: { gramsPer100ml?: number | null } = {}): DraftResult {
  let n: LabelNutrients | null = null;
  let column: Column = 'per_100g';
  let factor = 1;
  let portionG: number | null = null;
  let portionMl: number | null = null;
  const g100ml = opts.gramsPer100ml && opts.gramsPer100ml > 0 ? opts.gramsPer100ml : null;
  if (variant.per_100g) {
    n = variant.per_100g;
  } else if (variant.per_portion && variant.portion_g) {
    n = variant.per_portion;
    column = 'per_portion';
    portionG = variant.portion_g;
    factor = 100 / variant.portion_g;
  } else if (variant.per_100ml) {
    if (!g100ml) return { status: 'needs-density', basis: 'per_100ml' };
    n = variant.per_100ml;
    column = 'per_100ml';
    factor = 100 / g100ml; // per 100 ml -> per 100 g: x 100 / (grams in 100 ml)
  } else if (variant.per_portion && variant.portion_ml) {
    if (!g100ml) return { status: 'needs-density', basis: 'per_portion_ml' };
    n = variant.per_portion;
    column = 'per_portion';
    portionMl = variant.portion_ml;
    portionG = (variant.portion_ml * g100ml) / 100;
    factor = 100 / portionG;
  } else {
    return { status: 'none' };
  }
  const text = emptyText();
  const upper: ValueField[] = [];
  for (const k of LABEL_KEYS) {
    const f = FIELD_OF[k];
    const v = n[k];
    if (!f || v === null) continue;
    text[f] = fmt(v * factor, f === 'kcal' ? 1 : 3);
    if (n.less_than.includes(k)) upper.push(f);
  }
  let kcalFromKj: number | null = null;
  if (n.kcal === null && n.kj !== null) {
    kcalFromKj = n.kj * factor;
    text.kcal = fmt(kcalFromKj * KCAL_PER_KJ, 1);
  }
  let saltFromSodium: number | null = null;
  if (n.salt_g === null && n.sodium_mg !== null) {
    saltFromSodium = n.sodium_mg * factor;
    text.salt = fmt((saltFromSodium / 1000) * SALT_PER_SODIUM, 3);
    if (n.less_than.includes('sodium_mg')) upper.push('salt');
  }
  return {
    status: 'ok',
    draft: { text, name: label.name, brand: label.brand, provenance: { column, portionG, gramsPer100ml: column === 'per_100g' ? null : g100ml, portionMl, kcalFromKj, saltFromSodium, upper } },
  };
}

/** Mass of 1 ml of pure ethanol (g): the same number the barcode function uses for OFF drinks. */
export const ETHANOL_G_PER_ML = 0.789;
/** Alcohol label % vol -> grams of alcohol per 100 ml: % x 0.789 (density of ethanol). Shown with its formula, never hidden. */
export const alcoholGPer100ml = (abvPercent: number): number => round(abvPercent * ETHANOL_G_PER_ML, 3);

export type UnitDraftResult =
  | { status: 'ok'; unit: Basis; draft: Draft }
  /** The label gives both a per 100 g and a per 100 ml (or portion) column: one tap decides which. */
  | { status: 'choose-unit'; units: Basis[] }
  | { status: 'none' };

/**
 * Label variant -> form values per 100 g OR per 100 ml, whichever unit the label has. NO density: 1 ml is never 1 g, so a
 * per 100 ml column is saved as 100 ml. A portion given only in ml is scaled to 100 ml (x 100 / ml) and the provenance says so.
 * Both a gram and a ml column -> `choose-unit` unless `opts.unit` says which one.
 */
export function draftFromLabelUnit(variant: LabelVariant, label: { name: string | null; brand: string | null }, opts: { unit?: Basis } = {}): UnitDraftResult {
  const hasG = variant.per_100g !== null || (variant.per_portion !== null && variant.portion_g !== null);
  const hasMl = variant.per_100ml !== null || (variant.per_portion !== null && variant.portion_ml !== null);
  if (!hasG && !hasMl) return { status: 'none' };
  const units: Basis[] = [...(hasG ? (['g'] as const) : []), ...(hasMl ? (['ml'] as const) : [])];
  const unit: Basis | null = opts.unit && units.includes(opts.unit) ? opts.unit : units.length === 1 ? units[0] : null;
  if (unit === null) return { status: 'choose-unit', units };
  let n: LabelNutrients;
  let column: Column;
  let factor = 1;
  let portionG: number | null = null;
  let portionMl: number | null = null;
  let portionFactor: number | null = null;
  if (unit === 'g') {
    if (variant.per_100g) {
      n = variant.per_100g; column = 'per_100g';
    } else {
      n = variant.per_portion as LabelNutrients; column = 'per_portion'; portionG = variant.portion_g as number; factor = 100 / portionG; portionFactor = factor;
    }
  } else if (variant.per_100ml) {
    n = variant.per_100ml; column = 'per_100ml';
  } else {
    n = variant.per_portion as LabelNutrients; column = 'per_portion'; portionMl = variant.portion_ml as number; factor = 100 / portionMl; portionFactor = factor;
  }
  const text = emptyText();
  const upper: ValueField[] = [];
  for (const k of LABEL_KEYS) {
    const f = FIELD_OF[k];
    const v = n[k];
    if (!f || v === null) continue;
    text[f] = fmt(v * factor, f === 'kcal' ? 1 : 3);
    if (n.less_than.includes(k)) upper.push(f);
  }
  let kcalFromKj: number | null = null;
  if (n.kcal === null && n.kj !== null) {
    kcalFromKj = n.kj * factor;
    text.kcal = fmt(kcalFromKj * KCAL_PER_KJ, 1);
  }
  let saltFromSodium: number | null = null;
  if (n.salt_g === null && n.sodium_mg !== null) {
    saltFromSodium = n.sodium_mg * factor;
    text.salt = fmt((saltFromSodium / 1000) * SALT_PER_SODIUM, 3);
    if (n.less_than.includes('sodium_mg')) upper.push('salt');
  }
  return {
    status: 'ok',
    unit,
    draft: { text, name: label.name, brand: label.brand, provenance: { column, portionG, gramsPer100ml: null, portionMl, kcalFromKj, saltFromSodium, upper, unit, portionFactor } },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The stored product

export type OwnFoodRow = {
  id: string;
  name: string;
  brand: string | null;
  verification: string;
  value_origin: string | null;
  form: string | null;
  barcode?: string | null;
  /** Added by migration A; an older answer lacks them (then the product is in grams). */
  basis?: string | null;
  package_ml?: number | string | null;
  serving_ml?: number | string | null;
  label_checked_at: string | null;
  kcal_per100: number | string | null;
  protein_g_per100: number | string | null;
  fat_g_per100: number | string | null;
  carbs_g_per100: number | string | null;
  fiber_g_per100: number | string | null;
  sugar_g_per100: number | string | null;
  sat_fat_g_per100: number | string | null;
  salt_g_per100: number | string | null;
  extra_nutrients: Record<string, unknown> | null;
  deleted_at: string | null;
};

export const OWN_FOOD_COLUMNS =
  'id,name,brand,barcode,basis,package_ml,serving_ml,verification,value_origin,form,label_checked_at,kcal_per100,protein_g_per100,fat_g_per100,carbs_g_per100,fiber_g_per100,sugar_g_per100,sat_fat_g_per100,salt_g_per100,extra_nutrients,deleted_at';

export type OwnMeta = {
  brand: string | null;
  origin: Origin | null;
  form: FoodForm | null;
  /** "Patikrinta": label values AND the person's tick. */
  verified: boolean;
  alcohol: Nullable;
  deleted: boolean;
  /** The product's barcode as stored (EAN-8, or 13 digits), or null. */
  barcode: string | null;
  /** Whole package / one serving in ml (drinks only). */
  packageMl: number | null;
  servingMl: number | null;
};

export function toOwnFood(r: OwnFoodRow): ReferenceFood & { own: OwnMeta } {
  const origin: Origin | null = r.value_origin === 'label' || r.value_origin === 'manual' || r.value_origin === 'ai_guess' ? r.value_origin : null;
  const alcohol = toNumberOrNull(r.extra_nutrients && typeof r.extra_nutrients === 'object' ? (r.extra_nutrients.alcohol_g as number | null | undefined) : null);
  return {
    id: r.id,
    name: r.name,
    source: 'own',
    sourceVersion: '',
    note: null,
    doubtful: false,
    per100: {
      kcal: toNumberOrNull(r.kcal_per100),
      protein: toNumberOrNull(r.protein_g_per100),
      fat: toNumberOrNull(r.fat_g_per100),
      carbs: toNumberOrNull(r.carbs_g_per100),
      fiber: toNumberOrNull(r.fiber_g_per100),
      sugar: toNumberOrNull(r.sugar_g_per100),
      satFat: toNumberOrNull(r.sat_fat_g_per100),
      salt: toNumberOrNull(r.salt_g_per100),
    },
    basis: r.basis === 'ml' ? 'ml' : 'g',
    own: { brand: r.brand, packageMl: toNumberOrNull(r.package_ml), servingMl: toNumberOrNull(r.serving_ml), origin, form: r.form === 'dry' || r.form === 'prepared' ? r.form : null, verified: r.verification === 'verified', alcohol, deleted: r.deleted_at !== null && r.deleted_at !== undefined, barcode: r.barcode ?? null },
  };
}

export type OwnFood = ReturnType<typeof toOwnFood>;

/** The values the form shows for a stored product. */
export function textFromFood(food: OwnFood): FormText {
  const t = emptyText();
  const p = food.per100;
  const set = (f: ValueField, v: Nullable) => { t[f] = v === null ? '' : fmt(v, 3); };
  set('kcal', p.kcal); set('protein', p.protein); set('fat', p.fat); set('carbs', p.carbs); set('fiber', p.fiber);
  set('sugar', p.sugar); set('satFat', p.satFat); set('salt', p.salt); set('alcohol', food.own.alcohol);
  return t;
}

/** The columns of foods that hold the values, from a parsed form (extra_nutrients keeps only what is known). */
export function valueColumns(v: Values): Record<string, unknown> {
  return {
    kcal_per100: v.kcal, protein_g_per100: v.protein, fat_g_per100: v.fat, carbs_g_per100: v.carbs, fiber_g_per100: v.fiber,
    sugar_g_per100: v.sugar, sat_fat_g_per100: v.satFat, salt_g_per100: v.salt,
    extra_nutrients: v.alcohol === null ? {} : { alcohol_g: v.alcohol },
  };
}

/** Trust of a product, for the status of an entry made from it (the server caps the claim the same way). */
export function trustCap(food: { source: 'usda' | 'own' | 'off'; own?: OwnMeta }): 'verified' | 'estimated' | 'unclear' {
  // Open Food Facts values are somebody else's entry: at most "Įvertinta", never "Patikrinta"
  if (food.source === 'off') return 'estimated';
  if (food.source !== 'own' || !food.own) return 'verified';
  if (food.own.verified) return 'verified';
  return food.own.origin === 'ai_guess' ? 'unclear' : 'estimated';
}

// ---------------------------------------------------------------------------------------------------------------------
// Names

/** The same name as another, for "this product already exists": case, accents, spaces and punctuation do not matter. */
export function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const findSameName = <T extends { name: string; id: string }>(foods: readonly T[], name: string, exceptId?: string): T | null => {
  const k = nameKey(name);
  if (!k) return null;
  return foods.find((f) => f.id !== exceptId && nameKey(f.name) === k) ?? null;
};

/** Search by name among the person's own products: every word of the query is in the name (same folding as nameKey), any order. */
export const matchesName = (name: string, query: string): boolean => {
  const words = nameKey(query).split(' ').filter(Boolean);
  if (words.length === 0) return false;
  const n = nameKey(name);
  return words.every((w) => n.includes(w));
};
