// The diary as the app sees it: entries of one day, their sums, and the recent / frequent foods.
// No React and no Supabase here. (Plain TypeScript without enums, so the database test can run it as it is.)

export const MEAL_VALUES = ['pusryciai', 'pietus', 'vakariene', 'uzkandziai'] as const;
export type Meal = (typeof MEAL_VALUES)[number];
export type Confidence = 'verified' | 'estimated' | 'unclear';
/** The one unit of a product and of its diary entries: values per 100 g or per 100 ml. 1 ml is never 1 g. */
export type Basis = 'g' | 'ml';
export const toBasis = (v: string | null | undefined): Basis => (v === 'ml' ? 'ml' : 'g');

type Num = number | string | null | undefined;

/** One row of public.log_entries, as the API sends it (numbers may arrive as strings). */
export type DiaryEntryRow = {
  id: string;
  client_id: string;
  batch_id: string | null;
  local_date: string;
  meal: string;
  name: string;
  reference_food_id: string | null;
  food_id?: string | null;
  confidence: string;
  method?: string;
  note: string | null;
  grams: Num;
  /** 'g' (default) or 'ml': the unit of the entry; an amount in ml lives in `ml`, never in `grams`. */
  basis?: string | null;
  ml?: Num;
  portion_label: string | null;
  portion_count: Num;
  kcal: Num;
  protein_g: Num;
  fat_g: Num;
  carbs_g: Num;
  fiber_g: Num;
  sugar_g: Num;
  sat_fat_g: Num;
  salt_g: Num;
  deleted_at: string | null;
  /** R2 2d: the prepared dish this entry is a part of (both or neither). */
  dish_id?: string | null;
  dish_name?: string | null;
  off_food_id?: string | null;
};

/** The columns the app asks for. */
export const DIARY_ENTRY_COLUMNS =
  'id,client_id,batch_id,local_date,meal,name,reference_food_id,food_id,confidence,note,grams,basis,ml,portion_label,portion_count,kcal,protein_g,fat_g,carbs_g,fiber_g,sugar_g,sat_fat_g,salt_g,deleted_at,dish_id,dish_name,off_food_id';

export type DiaryEntry = {
  id: string;
  clientId: string;
  batchId: string | null;
  localDate: string;
  meal: Meal;
  name: string;
  referenceFoodId: string | null;
  /** One of the person's own products (foods.id), or null. */
  foodId: string | null;
  confidence: Confidence;
  note: string | null;
  /** The unit of this entry: 'g' (food) or 'ml' (drink). Never changes after the entry is made. */
  basis: Basis;
  /** Amount eaten when basis is 'g' (null for a drink). */
  grams: number | null;
  /** Amount drunk when basis is 'ml' (null for food). */
  ml: number | null;
  portionLabel: string | null;
  portionCount: number | null;
  /** Values of the whole amount eaten. Unknown is null, never 0. */
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  fiber: number | null;
  sugar: number | null;
  satFat: number | null;
  salt: number | null;
  deleted: boolean;
  /** R2 2d: the entries of one prepared dish share dishId and dishName; null/absent = a plain entry. */
  dishId?: string | null;
  dishName?: string | null;
  /** A product copied from Open Food Facts (off_foods.id), or null. */
  offFoodId?: string | null;
};

/** null stays null (unknown); only a real finite number becomes a number. */
export function num(v: Num): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

const isMeal = (v: string): v is Meal => (MEAL_VALUES as readonly string[]).includes(v);
const toConfidence = (v: string): Confidence => (v === 'verified' || v === 'estimated' ? v : 'unclear'); // anything odd counts as the least trusted

export function toDiaryEntry(r: DiaryEntryRow): DiaryEntry {
  return {
    id: r.id,
    clientId: r.client_id,
    batchId: r.batch_id,
    localDate: r.local_date,
    meal: isMeal(r.meal) ? r.meal : 'uzkandziai',
    name: r.name,
    referenceFoodId: r.reference_food_id,
    foodId: r.food_id ?? null,
    confidence: toConfidence(r.confidence),
    note: r.note,
    basis: toBasis(r.basis),
    grams: num(r.grams),
    ml: num(r.ml),
    portionLabel: r.portion_label,
    portionCount: num(r.portion_count),
    kcal: num(r.kcal),
    protein: num(r.protein_g),
    fat: num(r.fat_g),
    carbs: num(r.carbs_g),
    fiber: num(r.fiber_g),
    sugar: num(r.sugar_g),
    satFat: num(r.sat_fat_g),
    salt: num(r.salt_g),
    deleted: r.deleted_at !== null && r.deleted_at !== undefined,
    dishId: r.dish_id && r.dish_name ? r.dish_id : null,
    dishName: r.dish_id && r.dish_name ? r.dish_name : null,
    offFoodId: r.off_food_id ?? null,
  };
}

/** A sum of known values and how many entries knew the value. `sum` is null when no entry knew it. */
export type Sum = { sum: number | null; known: number; total: number };

export type DayTotals = {
  entries: number;
  kcal: Sum;
  protein: Sum;
  fat: Sum;
  carbs: Sum;
  fiber: Sum;
  sugar: Sum;
  satFat: Sum;
  salt: Sum;
};

/** The answer of the database function day_totals. */
export type DayTotalsRow = {
  entries: number | null;
  kcal: Num; kcal_known: number | null;
  protein_g: Num; protein_g_known: number | null;
  fat_g: Num; fat_g_known: number | null;
  carbs_g: Num; carbs_g_known: number | null;
  fiber_g: Num; fiber_g_known: number | null;
  sugar_g: Num; sugar_g_known: number | null;
  sat_fat_g: Num; sat_fat_g_known: number | null;
  salt_g: Num; salt_g_known: number | null;
};

export function toDayTotals(row: DayTotalsRow | null | undefined): DayTotals {
  const total = row?.entries ?? 0;
  const s = (value: Num, known: number | null | undefined): Sum => ({ sum: num(value), known: known ?? 0, total });
  return {
    entries: total,
    kcal: s(row?.kcal, row?.kcal_known),
    protein: s(row?.protein_g, row?.protein_g_known),
    fat: s(row?.fat_g, row?.fat_g_known),
    carbs: s(row?.carbs_g, row?.carbs_g_known),
    fiber: s(row?.fiber_g, row?.fiber_g_known),
    sugar: s(row?.sugar_g, row?.sugar_g_known),
    satFat: s(row?.sat_fat_g, row?.sat_fat_g_known),
    salt: s(row?.salt_g, row?.salt_g_known),
  };
}

/** kcal of entries that are not "Patikrinta" (unknown kcal is not counted as 0; the count says how many were unknown). */
export function unverifiedKcal(entries: readonly DiaryEntry[]): { kcal: number; unknown: number } {
  let kcal = 0;
  let unknown = 0;
  for (const e of entries) {
    if (e.confidence === 'verified') continue;
    if (e.kcal === null) unknown += 1;
    else kcal += e.kcal;
  }
  return { kcal, unknown };
}

// ---------------------------------------------------------------------------------------------
// Recent and frequent foods (database functions recent_foods and frequent_foods)
// ---------------------------------------------------------------------------------------------

export type RecentFoodRow = {
  kind: string;
  product_id: string;
  name: string;
  last_grams: Num;
  /** Added by migration B; an older answer lacks them (then the food counts as grams). */
  last_ml?: Num;
  last_basis?: string | null;
  product_basis?: string | null;
  last_portion_label: string | null;
  last_portion_count: Num;
  last_meal: string | null;
  last_local_date: string | null;
  times_logged: number | null;
};

export type RecentFood = {
  kind: string;
  productId: string;
  name: string;
  lastGrams: number | null;
  /** The amount of the last entry when it was in ml. */
  lastMl: number | null;
  /** Unit of the LAST ENTRY and unit of the product NOW; "+" repeats only when they are the same. */
  lastBasis: Basis;
  productBasis: Basis;
  lastPortionLabel: string | null;
  lastPortionCount: number | null;
  timesLogged: number;
};

export const toRecentFood = (r: RecentFoodRow): RecentFood => ({
  kind: r.kind,
  productId: r.product_id,
  name: r.name,
  lastGrams: num(r.last_grams),
  lastMl: num(r.last_ml),
  lastBasis: toBasis(r.last_basis),
  productBasis: toBasis(r.product_basis),
  lastPortionLabel: r.last_portion_label,
  lastPortionCount: num(r.last_portion_count),
  timesLogged: r.times_logged ?? 0,
});

/** One shared portion of a product (public.portions with user_id null). */
export type Portion = { id: string; label: string; grams: number };
export type PortionRow = { id: string; label: string; grams: Num };
export const toPortion = (r: PortionRow): Portion => ({ id: r.id, label: r.label, grams: num(r.grams) ?? 0 });

// ---------------------------------------------------------------------------------------------
// What to log
// ---------------------------------------------------------------------------------------------

/** How much: grams typed by hand, or a portion times a count. */
export type Amount = { kind: 'grams'; grams: number } | { kind: 'portion'; portion: Portion; count: number } | { kind: 'ml'; ml: number };

/** Grams of a grams / portion amount. A drink amount has NO grams (1 ml is not 1 g): use amountMl. */
export const amountGrams = (a: Amount): number => (a.kind === 'ml' ? Number.NaN : a.kind === 'grams' ? a.grams : Math.round(a.portion.grams * a.count * 10) / 10);
export const amountMl = (a: Amount): number | null => (a.kind === 'ml' ? a.ml : null);
export const amountUnit = (a: Amount): Basis => (a.kind === 'ml' ? 'ml' : 'g');

/**
 * The amount "+" logs for a recent / frequent food: the same portion (and count) if that portion still exists with
 * the same weight, otherwise the same grams. The amount is never changed quietly: what is shown is what is logged.
 * Null when the last entry had no grams (then the form opens instead).
 */
export function repeatAmount(food: RecentFood, portions: readonly Portion[]): Amount | null {
  // The product's unit changed since the last entry (or the last entry was in the other unit): never carry the
  // number over, the amount form opens instead and nothing is written.
  if (food.lastBasis !== food.productBasis) return null;
  if (food.productBasis === 'ml') return food.lastMl === null ? null : { kind: 'ml', ml: food.lastMl };
  if (food.lastGrams === null) return null;
  if (food.lastPortionLabel !== null && food.lastPortionCount !== null) {
    const p = portions.find((x) => x.label === food.lastPortionLabel);
    if (p && Math.round(p.grams * food.lastPortionCount * 10) / 10 === food.lastGrams) {
      return { kind: 'portion', portion: p, count: food.lastPortionCount };
    }
  }
  return { kind: 'grams', grams: food.lastGrams };
}

/** "+" may write at once only when the last amount is in the product's CURRENT unit and is known; otherwise the form opens. */
export const canRepeat = (food: RecentFood): boolean =>
  food.lastBasis === food.productBasis && (food.productBasis === 'ml' ? food.lastMl !== null : food.lastGrams !== null);

/** Grams or a portion count typed in a form: a positive number with at most `decimals` decimals (never rounded quietly). */
export function parseAmountInput(text: string, max: number, decimals: number): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  // More decimals than the database keeps would be rounded quietly: refuse them instead.
  if ((t.split('.')[1] ?? '').length > decimals) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

export const GRAMS_MAX = 20000;
export const ML_MAX = 20000;
export const COUNT_MAX = 1000;

/**
 * The portion that is chosen beforehand: the usual one, never just the smallest. Egg M, banana and apple "vidutinis",
 * oil "valgomasis šaukštas", bread "riekė". Any other product: nothing is chosen, the person picks.
 */
const USUAL_PORTION = [/\bM dydis$/i, /\bvidutinis\b/i, /^valgomasis šaukštas$/i, /\briekė$/i];
export function defaultPortion(portions: Portion[]): Portion | null {
  for (const re of USUAL_PORTION) {
    const hit = portions.find((p) => re.test(p.label));
    if (hit) return hit;
  }
  return null;
}
