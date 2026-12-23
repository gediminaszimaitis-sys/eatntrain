// "Fotografuoti": what the function sends back, and the lines of the review screen. No React and no Supabase here.
// The AI gives only products and grams. Every nutrition value is counted by the app from the product table; the only
// values that do not come from the table are the AI's per 100 g guesses for a line with no product, which always stay "Neaišku".
import { parseDecimal } from '../i18n/format';
import { scalePer100g, sumKnown, type KnownSum } from './nutrition';
import type { ReferenceFood } from './reference-food';

export type Prepared = 'raw' | 'cooked' | 'dry' | 'processed' | 'unknown';
export type Match = 'matched' | 'choose' | 'none';
export type Warning = 'state_mismatch' | 'state_unclear';
export type Estimate = { kcal: number; protein_g: number; fat_g: number; carbs_g: number };
/** 'own' = the person's own product (log_meal food_id); 'reference' = the product table (reference_food_id). */
export type FoodSource = 'reference' | 'own';
/** unit = what the product's values are per. The AI's grams are NEVER ml: an 'ml' product's amount is typed by the person. */
export type Candidate = { food_id: string; name: string; state: string; source: FoodSource; unit?: 'g' | 'ml' };

export type PhotoItem = {
  key: string;
  name: string;
  grams: number;
  kind: 'food' | 'hidden_fat';
  include_by_default: boolean;
  prepared: Prepared;
  match: Match;
  food_id: string | null;
  food_source: FoodSource | null;
  suggested_food_id: string | null;
  candidates: Candidate[];
  warning: Warning | null;
  estimate: Estimate | null;
  /** The prepared dish this item is a part of (R2 2d); null = a separate food. Older saved answers have none. */
  dish?: string | null;
};
export type PhotoResponse = { request_id: string; model: string; items: PhotoItem[]; dropped: number };

export const GRAMS_MAX = 5000;
export const DISH_NAME_MAX = 60;
const PREPARED: readonly string[] = ['raw', 'cooked', 'dry', 'processed', 'unknown'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const fin = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A dish name as the app keeps it: control characters and angle brackets gone, blanks collapsed, cut to its limit. null = none. */
export function dishName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, DISH_NAME_MAX).trim();
  return t === '' ? null : t;
}

/** The function's answer is checked again here: anything that does not fit is dropped, never guessed. null = not an answer at all. */
export function parsePhotoResponse(raw: unknown): PhotoResponse | null {
  if (!isObj(raw) || !Array.isArray(raw.items)) return null;
  const items: PhotoItem[] = [];
  let dropped = typeof raw.dropped === 'number' && raw.dropped > 0 ? Math.floor(raw.dropped) : 0;
  for (const it of raw.items) {
    if (!isObj(it)) { dropped++; continue; }
    const name = str(it.name);
    const grams = fin(it.grams);
    const key = str(it.key);
    if (!name || !key || grams === null || grams <= 0 || grams > GRAMS_MAX) { dropped++; continue; }
    const kind = it.kind === 'hidden_fat' ? 'hidden_fat' : 'food';
    const prepared = PREPARED.includes(it.prepared as string) ? (it.prepared as Prepared) : 'unknown';
    const candidates: Candidate[] = Array.isArray(it.candidates)
      ? it.candidates.flatMap((c) => (isObj(c) && str(c.food_id) && str(c.name) ? [{ food_id: c.food_id as string, name: c.name as string, state: typeof c.state === 'string' ? c.state : '', source: (c.source === 'own' ? 'own' : 'reference') as FoodSource, unit: (c.unit === 'ml' ? 'ml' : 'g') as 'g' | 'ml' }] : []))
      : [];
    let match: Match = it.match === 'matched' || it.match === 'choose' ? it.match : 'none';
    const foodId = str(it.food_id);
    // "matched" without a product, or "choose" with nothing to choose from, is not trusted as it is
    if (match === 'matched' && (!foodId || !candidates.some((c) => c.food_id === foodId))) match = candidates.length > 0 ? 'choose' : 'none';
    if (match === 'choose' && candidates.length === 0) match = 'none';
    let estimate: Estimate | null = null;
    if (match === 'none' && isObj(it.estimate)) {
      const e = it.estimate;
      const kcal = fin(e.kcal), p = fin(e.protein_g), f = fin(e.fat_g), c = fin(e.carbs_g);
      if (kcal !== null && p !== null && f !== null && c !== null && kcal >= 0 && kcal <= 900 && [p, f, c].every((x) => x >= 0 && x <= 100)) estimate = { kcal, protein_g: p, fat_g: f, carbs_g: c };
    }
    items.push({
      key, name, grams, kind, include_by_default: kind === 'hidden_fat' ? false : it.include_by_default !== false, prepared, match,
      food_id: match === 'matched' ? foodId : null, food_source: match === 'matched' ? (candidates.find((c) => c.food_id === foodId)?.source ?? 'reference') : null, suggested_food_id: match === 'none' ? null : str(it.suggested_food_id), candidates: match === 'none' ? [] : candidates,
      dish: dishName(it.dish),
      warning: match === 'choose' && (it.warning === 'state_mismatch' || it.warning === 'state_unclear') ? it.warning : null, estimate,
    });
  }
  return { request_id: str(raw.request_id) ?? '', model: str(raw.model) ?? '', items, dropped };
}

// ---------------------------------------------------------------------------------------------------------------------
// Review lines

export type Line = {
  key: string;
  /** Id sent to log_meal for this line (new for every line; the same until the meal is logged, so a retry never doubles it). */
  clientId: string;
  origin: 'ai' | 'manual';
  /** What the AI called it ("virti ryžiai"); for a line added by hand, the product's name. */
  name: string;
  kind: 'food' | 'hidden_fat';
  /** Hidden fats are NOT counted until "Pridėti". */
  included: boolean;
  removed: boolean;
  prepared: Prepared;
  match: Match;
  warning: Warning | null;
  candidates: Candidate[];
  /** The product the AI suggests among the candidates (shown first, tagged "Siūloma", never chosen for the person). */
  suggestedFoodId: string | null;
  /** The chosen product. null while a "choose" line is not chosen yet, and for a line with no product. */
  foodId: string | null;
  /** Where foodId lives: the product table or the person's own products. */
  foodSource: FoodSource;
  foodName: string | null;
  /** The unit of the chosen product: 'ml' = a drink, whose amount is the `ml` field (the AI's grams are only a hint). */
  foodUnit: 'g' | 'ml';
  /** The ml field as typed (drinks only). Starts EMPTY: nothing is carried over from the AI's grams. */
  ml: string;
  /** The AI's per 100 g guess: only for a line with no product; gone as soon as a product is chosen. */
  estimate: Estimate | null;
  /** The AI's first gram estimate. Never changes (it is saved with the entry to measure the AI). */
  aiGrams: number | null;
  /**
   * The whole visible portion in grams (what the plate showed): the AI's estimate at first. The grams field is what was EATEN =
   * portion x the chosen share. null for a product added by hand (the share does not apply to it).
   */
  portion: number | null;
  /** The grams field as typed: what was eaten. */
  grams: string;
  /** The person confirmed the product: picked it himself or ticked "Produktas teisingas". */
  confirmed: boolean;
  weighed: boolean;
  weighedGrams: string;
  /** The person changed this line by hand (amount, product, weighing, removal, "Pridėti" of a hidden fat). "Patikslinti" never replaces it. */
  locked?: boolean;
  /** R2 2d: the prepared dish this line is a part of. dishKey says which lines belong together (the same key), dishName is what the person sees and may edit, dishId is sent to log_meal (made once, so a retry never makes a second dish). */
  dishKey?: string | null;
  dishName?: string | null;
  dishId?: string | null;
};

export type Ids = () => string;

/** "Kiek suvalgiau": the share of the photographed meal that was eaten. */
export const FRACTIONS = [1, 0.75, 0.5, 0.25] as const;
export type Fraction = (typeof FRACTIONS)[number];

/** Share applies to a line the AI made (also a hidden fat added later) that was not weighed. Not to a product added by hand. */
const takesFraction = (l: Line): boolean => l.origin === 'ai' && l.portion !== null && !l.weighed && l.foodUnit === 'g';

/** The line's eaten grams for a share, from the whole portion (never from the current grams, so repeating a share changes nothing). */
export const withFraction = (l: Line, f: number): Line => (takesFraction(l) ? { ...l, grams: gramsText(l.portion! * f) } : l);
export const applyFraction = (lines: Line[], f: number): Line[] => lines.map((l) => withFraction(l, f));

/**
 * The person types the grams: that IS what was eaten. With a share chosen, the whole portion follows (120 g at 1/2 = a 240 g
 * portion), so "Viskas" gives 240 and 1/4 gives 60. An unreadable text changes only the text.
 */
export function typeGrams(l: Line, text: string, f: number): Line {
  const g = parseGrams(text);
  if (!takesFraction(l) || g === null) return { ...l, grams: text };
  return { ...l, grams: text, portion: g / f };
}

const gramsText = (g: number): string => String(Math.round(g * 10) / 10).replace('.', ',');

export function linesFromResponse(resp: PhotoResponse, newId: Ids): Line[] {
  const dishIds = new Map<string, string>();
  const dishIdOf = (key: string | null): string | null => (key === null ? null : (dishIds.get(key) ?? (dishIds.set(key, newId()), dishIds.get(key)!)));
  return resp.items.map((it) => ({
    dishKey: it.dish ? `d:${it.dish.toLowerCase()}` : null,
    dishName: it.dish ?? null,
    dishId: dishIdOf(it.dish ? `d:${it.dish.toLowerCase()}` : null),
    key: it.key,
    clientId: newId(),
    origin: 'ai',
    name: it.name,
    kind: it.kind,
    included: it.include_by_default,
    removed: false,
    prepared: it.prepared,
    match: it.match,
    warning: it.warning,
    candidates: it.candidates,
    suggestedFoodId: it.match === 'choose' && it.candidates.some((c) => c.food_id === it.suggested_food_id) ? it.suggested_food_id : null,
    foodId: it.match === 'matched' ? it.food_id : null,
    foodSource: it.food_source ?? 'reference',
    foodName: it.match === 'matched' ? (it.candidates.find((c) => c.food_id === it.food_id)?.name ?? null) : null,
    foodUnit: it.match === 'matched' ? (it.candidates.find((c) => c.food_id === it.food_id)?.unit ?? 'g') : 'g',
    ml: '',
    estimate: it.match === 'none' ? it.estimate : null,
    aiGrams: it.grams,
    portion: it.grams,
    grams: gramsText(it.grams),
    confirmed: false,
    weighed: false,
    weighedGrams: '',
  }));
}

/** A product added by hand: no AI guess, grams still to be typed. */
export function manualLine(food: { id: string; name: string; source?: 'usda' | 'own' | 'off'; basis?: 'g' | 'ml' }, key: string, clientId: string): Line {
  return {
    key, clientId, origin: 'manual', name: food.name, kind: 'food', included: true, removed: false, prepared: 'unknown', match: 'matched', warning: null,
    candidates: [], suggestedFoodId: null, foodId: food.id, foodSource: food.source === 'own' ? 'own' : 'reference', foodName: food.name, foodUnit: food.basis === 'ml' ? 'ml' : 'g', ml: '', estimate: null, aiGrams: null, portion: null, grams: '', confirmed: true, weighed: false, weighedGrams: '',
  };
}

/** The person picked a product (from the candidates or from the search). The old AI values and the warning are gone. */
export function chooseFood(line: Line, food: { id: string; name: string; source?: 'usda' | 'own' | 'off' | FoodSource; basis?: 'g' | 'ml'; unit?: 'g' | 'ml' }): Line {
  const changed = line.foodId !== food.id;
  return {
    ...line, foodId: food.id, foodSource: food.source === 'own' ? 'own' : 'reference', foodName: food.name, confirmed: true,
    // a drink starts with an EMPTY ml field (the AI's grams are not ml); another product never inherits the old ml
    foodUnit: (food.basis ?? food.unit) === 'ml' ? 'ml' : 'g', ml: changed ? '' : line.ml, warning: null, estimate: null, match: 'matched',
    // another product: a weighing made for the old one is not carried over
    weighed: changed ? false : line.weighed, weighedGrams: changed ? '' : line.weighedGrams,
  };
}

export const parseGrams = (text: string): number | null => {
  const n = parseDecimal(text);
  return n !== null && n > 0 && n <= GRAMS_MAX ? n : null;
};

export const parseMl = (text: string): number | null => {
  const n = parseDecimal(text);
  return n !== null && n > 0 && n <= ML_MAX ? n : null;
};
export const ML_MAX = 5000;

/** The grams the entry gets: the weighed grams when "Pasvėriau" is on, else the grams field. */
export const lineGrams = (line: Line): number | null => (line.foodUnit === 'ml' ? null : parseGrams(line.weighed ? line.weighedGrams : line.grams));
/** The ml of a drink line (null for food, and for a drink whose ml is not typed yet). */
export const lineMl = (line: Line): number | null => (line.foodUnit === 'ml' ? parseMl(line.ml) : null);
/** The amount of the line in its own unit. */
export const lineAmount = (line: Line): number | null => (line.foodUnit === 'ml' ? lineMl(line) : lineGrams(line));

export type EntryStatus = 'verified' | 'estimated' | 'unclear';

/** "Patikrinta" only: product confirmed + "Pasvėriau" + typed grams. A guess by eye stays "Įvertinta"; no product is "Neaišku". */
export function lineStatus(line: Line): EntryStatus {
  if (!line.foodId) return 'unclear';
  if (line.foodUnit === 'ml') return 'estimated'; // a drink's amount is typed, not weighed
  return line.confirmed && line.weighed && parseGrams(line.weighedGrams) !== null ? 'verified' : 'estimated';
}

export type Readiness = 'ok' | 'needs_choice' | 'needs_grams' | 'needs_ml';
/** Whether the line may be logged. A "choose" line without a pick can only be removed. */
export function readiness(line: Line): Readiness {
  if (line.foodId === null && line.match === 'choose') return 'needs_choice';
  if (line.foodUnit === 'ml') return lineMl(line) === null ? 'needs_ml' : 'ok';
  if (lineGrams(line) === null) return 'needs_grams';
  return 'ok';
}

export const activeLines = (lines: Line[]): Line[] => lines.filter((l) => l.included && !l.removed);
export const hiddenFatLines = (lines: Line[]): Line[] => lines.filter((l) => !l.included && !l.removed && l.kind === 'hidden_fat');
export const blockers = (lines: Line[]): { choice: number; grams: number; ml: number } => {
  const active = activeLines(lines);
  return { choice: active.filter((l) => readiness(l) === 'needs_choice').length, grams: active.filter((l) => readiness(l) === 'needs_grams').length, ml: active.filter((l) => readiness(l) === 'needs_ml').length };
};
export const canLog = (lines: Line[]): boolean => activeLines(lines).length > 0 && activeLines(lines).every((l) => readiness(l) === 'ok');

export type LineValues = { kcal: number | null; protein: number | null; fat: number | null; carbs: number | null; fromGuess: boolean };
const NONE: LineValues = { kcal: null, protein: null, fat: null, carbs: null, fromGuess: false };

/** The values of one line for its grams: from the product table; the AI's guess only for a line with no product. */
export function lineValues(line: Line, food: ReferenceFood | null): LineValues {
  const g = lineAmount(line); // grams for food, ml for a drink (values are per 100 of the product's own unit)
  if (g === null) return NONE;
  if (line.foodId) {
    if (!food || food.id !== line.foodId) return NONE;
    const p = food.per100;
    return { kcal: scalePer100g(p.kcal, g), protein: scalePer100g(p.protein, g), fat: scalePer100g(p.fat, g), carbs: scalePer100g(p.carbs, g), fromGuess: false };
  }
  if (line.estimate) {
    const e = line.estimate;
    return { kcal: scalePer100g(e.kcal, g), protein: scalePer100g(e.protein_g, g), fat: scalePer100g(e.fat_g, g), carbs: scalePer100g(e.carbs_g, g), fromGuess: true };
  }
  return NONE;
}

export type MealSums = { kcal: KnownSum; protein: KnownSum; fat: KnownSum; carbs: KnownSum };
/** Sums only what is known and says how much of the data that is. `foods` is the loaded product table, by id. */
export function mealSums(lines: Line[], foods: Record<string, ReferenceFood | undefined>): MealSums {
  const values = activeLines(lines).map((l) => lineValues(l, l.foodId ? (foods[l.foodId] ?? null) : null));
  return {
    kcal: sumKnown(values.map((v) => v.kcal)),
    protein: sumKnown(values.map((v) => v.protein)),
    fat: sumKnown(values.map((v) => v.fat)),
    carbs: sumKnown(values.map((v) => v.carbs)),
  };
}

/** What log_meal gets for one line. With a product only the product, grams and confidence go; the values come from the table. */
export type PhotoLogItem =
  | { clientId: string; foodId: string; grams: number; confidence: 'verified' | 'estimated'; aiGramsEstimate: number | null; eatenFraction: number | null }
  | { clientId: string; foodId: string; ml: number; confidence: 'estimated'; aiGramsEstimate: null; eatenFraction: null }
  | { clientId: string; referenceFoodId: string; grams: number; confidence: 'verified' | 'estimated'; aiGramsEstimate: number | null; eatenFraction: number | null }
  | { clientId: string; referenceFoodId: null; name: string; grams: number; confidence: 'unclear'; aiGramsEstimate: number | null; eatenFraction: number | null; estimate: Estimate | null };

export function logItems(lines: Line[], fraction: number = 1): PhotoLogItem[] {
  return activeLines(lines).map((l) => {
    if (readiness(l) !== 'ok') throw new Error('line_not_ready');
    // a drink: its own ml. The AI's grams are not ml, so no AI estimate is saved with it.
    if (l.foodUnit === 'ml') return { clientId: l.clientId, foodId: l.foodId as string, ml: lineMl(l) as number, confidence: 'estimated', aiGramsEstimate: null, eatenFraction: null };
    const grams = lineGrams(l);
    if (grams === null) throw new Error('line_not_ready');
    const aiGramsEstimate = l.aiGrams;
    // the share is kept next to the AI's whole-portion estimate (also "Viskas" = 1), so the AI can be judged fairly later
    const eatenFraction = aiGramsEstimate !== null && l.origin === 'ai' ? fraction : null;
    const status = lineStatus(l);
    // the person's own product goes by food_id, never by reference_food_id (the server checks that it is theirs)
    if (l.foodId && l.foodSource === 'own') return { clientId: l.clientId, foodId: l.foodId, grams, confidence: status === 'verified' ? 'verified' : 'estimated', aiGramsEstimate, eatenFraction };
    if (l.foodId) return { clientId: l.clientId, referenceFoodId: l.foodId, grams, confidence: status === 'verified' ? 'verified' : 'estimated', aiGramsEstimate, eatenFraction };
    return { clientId: l.clientId, referenceFoodId: null, name: l.name, grams, confidence: 'unclear', aiGramsEstimate, eatenFraction, estimate: l.estimate };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Fast "Pridėti": a line that still waits for a choice does not stop the meal. It is logged as it stands, with its own tag.

/** A usable AI suggestion: the product is among the candidates and nothing says the state of preparation does not fit. */
const usableSuggestion = (l: Line): Candidate | null => (l.warning === null ? (l.candidates.find((c) => c.food_id === l.suggestedFoodId && c.unit !== 'ml') ?? null) : null); // a drink's amount is never taken from the AI's grams

/**
 * What "Pridėti" does with a line that waits for a choice: the AI's suggested product is taken (tag "Įvertinta", never "Patikrinta"),
 * but only when nothing warns about it; otherwise the line is logged with only its name and grams as "Neaišku" (its values stay unknown).
 * A line that is already settled is returned as it is.
 */
export function settleChoice(l: Line): Line {
  if (readiness(l) !== 'needs_choice') return l;
  const c = usableSuggestion(l);
  if (c) return { ...chooseFood(l, { id: c.food_id, name: c.name, source: c.source, unit: c.unit }), confirmed: false };
  return { ...l, match: 'none', estimate: null, candidates: [], suggestedFoodId: null, warning: null };
}
export const settleChoices = (lines: Line[]): Line[] => lines.map((l) => (l.included && !l.removed ? settleChoice(l) : l));

/** The lines "Pridėti" settles: how many go in with the AI's suggestion ("Įvertinta") and how many without a product ("Neaišku"). */
export function pendingChoices(lines: Line[]): { suggested: number; unclear: number } {
  const open = activeLines(lines).filter((l) => readiness(l) === 'needs_choice');
  const suggested = open.filter((l) => usableSuggestion(l) !== null).length;
  return { suggested, unclear: open.length - suggested };
}

/** What stops a line in the fast path: only a missing amount (a line that waits for a choice is settled, but its grams must be readable). */
export function fastReadiness(l: Line): Readiness {
  const r = readiness(l);
  return r === 'needs_choice' ? (lineGrams(l) === null ? 'needs_grams' : 'ok') : r;
}
/** "Pridėti" is allowed when only what truly cannot be logged is missing: no lines, or an amount that is not typed (grams, ml). */
export const canLogFast = (lines: Line[]): boolean => activeLines(lines).length > 0 && activeLines(lines).every((l) => fastReadiness(l) === 'ok');
export const fastBlockers = (lines: Line[]): { grams: number; ml: number } => {
  const active = activeLines(lines);
  return { grams: active.filter((l) => fastReadiness(l) === 'needs_grams').length, ml: active.filter((l) => fastReadiness(l) === 'needs_ml').length };
};

// ---------------------------------------------------------------------------------------------------------------------
// "Patikslinti": a short correction of an answer that was shown. Lines the person changed by hand are LOCKED: they go to the
// function as fixed context and stay exactly as they are; only the other lines are replaced by the new answer.

/** The longest correction (the function checks the same limit). */
export const CORRECTION_MAX = 300;

/** The correction as it is sent: control characters and angle brackets gone, blanks collapsed. null = nothing usable or too long. */
export function cleanCorrection(input: string): string | null {
  const t = input.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return t === '' || t.length > CORRECTION_MAX ? null : t;
}

/** One line of the previous answer as the function takes it (data for the AI, never instructions). */
export type PreviousPayload = { name: string; grams?: number; ml?: number; locked: boolean; removed?: boolean; product?: string; day?: string; meal?: string };

/** Changed by hand (or added by hand, or removed): not replaced by a new answer. `forced`: the line's group was changed by the person. */
export const isLocked = (l: Line, forced = false): boolean => forced || l.locked === true || l.origin === 'manual' || l.removed;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The lines for the function: what the person sees now (typed amounts), which are fixed, and the day / meal of a text line. */
export function previousItems(lines: Line[], opts: { forced?: (l: Line) => boolean; place?: (l: Line) => { day: string | null; meal: string | null } } = {}): PreviousPayload[] {
  return lines.map((l) => {
    const locked = isLocked(l, opts.forced?.(l) ?? false);
    const amount = l.foodUnit === 'ml' ? lineMl(l) : (lineGrams(l) ?? l.aiGrams);
    const where = opts.place?.(l);
    return {
      name: l.name,
      ...(amount !== null && amount > 0 && amount <= GRAMS_MAX ? (l.foodUnit === 'ml' ? { ml: round1(amount) } : { grams: round1(amount) }) : {}),
      locked,
      ...(l.removed ? { removed: true } : {}),
      ...(l.foodName ? { product: l.foodName } : {}),
      ...(where?.day ? { day: where.day } : {}),
      ...(where?.meal ? { meal: where.meal } : {}),
    };
  });
}

/** The new answer's keys get a prefix, so they never meet the keys of the lines that were kept. */
export function rekey<T extends PhotoResponse>(resp: T, prefix: string): T {
  const out = { ...resp, items: resp.items.map((i) => ({ ...i, key: prefix + i.key })) } as T & { suggestions?: Record<string, unknown> };
  if (out.suggestions) out.suggestions = Object.fromEntries(Object.entries(out.suggestions).map(([k, v]) => [prefix + k, v]));
  return out;
}

/** The review after a refinement: the locked lines as they were, then the lines of the new answer (the old unlocked lines are gone). */
export function mergeRefined(lines: Line[], resp: PhotoResponse, newId: Ids, prefix: string): Line[] {
  const kept = lines.filter((l) => isLocked(l));
  return [...kept, ...adoptDishes(kept, linesFromResponse(rekey(resp, prefix), newId))];
}

/** A new line of a dish that a kept line already belongs to joins that dish (same id and name); a retry or a correction never makes a second dish of the same name. */
export function adoptDishes<T extends Line>(kept: Line[], fresh: T[]): T[] {
  return fresh.map((l) => {
    const same = l.dishKey ? kept.find((k) => k.dishKey === l.dishKey && !k.removed && k.dishId) : undefined;
    return same ? { ...l, dishId: same.dishId, dishName: same.dishName } : l;
  });
}

/** The two state words the server puts on candidates (supabase/functions/photo-log/catalog.ts; a test keeps them in step). */
export const STATE_RAW = 'žalias / sausas';
export const STATE_COOKED = 'paruoštas / virtas';

/** The candidates hold both a raw/dry and a cooked variant: the person must say which one is on the plate. */
export const hasBothStates = (candidates: Candidate[]): boolean => candidates.some((c) => c.state === STATE_RAW) && candidates.some((c) => c.state === STATE_COOKED);

/** Candidates with the AI's suggestion first; the order of the rest is kept. */
export function orderedCandidates(line: Pick<Line, 'candidates' | 'suggestedFoodId'>): Candidate[] {
  const first = line.candidates.filter((c) => c.food_id === line.suggestedFoodId);
  return [...first, ...line.candidates.filter((c) => c.food_id !== line.suggestedFoodId)];
}
