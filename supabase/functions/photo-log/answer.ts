// What the AI says, checked strictly, and turned into what the app shows. Nothing the AI writes is trusted:
// numbers must be in range, a food number that does not exist means "no match", values per 100 g are used only for
// a food that has no match, and a cooked dish is never silently matched to a raw / dry food.
import { foodState, stateLabel, type Catalog, type CatalogFood, type FoodState } from './catalog.ts';
import { blockedByCookingMethod } from './cooking-methods.ts';
import { TEXT_MAX_ITEMS, validateDay, validateMeal, type Meal } from './text.ts';

export type Prepared = 'raw' | 'cooked' | 'dry' | 'processed' | 'unknown';
export const MAX_ITEMS = 12;
export const GRAMS_MAX = 5000;
export const DISH_NAME_MAX = 60;

/** JSON schema of the answer the AI must give (also checked again by validateAnswer). */
export const ANSWER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'summary'],
  properties: {
    // ONE short Lithuanian sentence: what the AI assumed was eaten and how much (no nutrition values); null when there is no food. Its length and content are checked in code (validateSummary), not in the schema.
    summary: { type: ['string', 'null'] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'dish_name', 'prepared', 'kind', 'grams', 'catalog_number', 'alternatives', 'estimate_per_100g'],
        properties: {
          name: { type: 'string' },
          // the name of the prepared dish this food is a part of (the same text on every part of the dish), or null for a separate food
          dish_name: { type: ['string', 'null'] },
          prepared: { type: 'string', enum: ['raw', 'cooked', 'dry', 'processed', 'unknown'] },
          kind: { type: 'string', enum: ['food', 'hidden_fat'] },
          grams: { type: 'number' },
          catalog_number: { type: ['integer', 'null'] },
          alternatives: { type: 'array', items: { type: 'integer' } },
          estimate_per_100g: {
            anyOf: [
              { type: 'null' },
              {
                type: 'object',
                additionalProperties: false,
                required: ['kcal', 'protein_g', 'fat_g', 'carbs_g'],
                properties: { kcal: { type: 'number' }, protein_g: { type: 'number' }, fat_g: { type: 'number' }, carbs_g: { type: 'number' } },
              },
            ],
          },
        },
      },
    },
  },
} as const;

/** The answer for a text: the same items, plus the day and the meal the text names (both may be null). */
export const TEXT_ANSWER_SCHEMA = {
  ...ANSWER_SCHEMA,
  properties: {
    summary: ANSWER_SCHEMA.properties.summary,
    items: {
      ...ANSWER_SCHEMA.properties.items,
      items: {
        ...ANSWER_SCHEMA.properties.items.items,
        required: [...ANSWER_SCHEMA.properties.items.items.required, 'day', 'meal'],
        properties: {
          ...ANSWER_SCHEMA.properties.items.items.properties,
          day: { type: ['string', 'null'] },
          // A nullable enum must be an anyOf of two branches: structured outputs refuse "type" list + "enum" in one object (HTTP 400).
          meal: { anyOf: [{ type: 'string', enum: ['pusryciai', 'pietus', 'vakariene', 'uzkandziai'] }, { type: 'null' }] },
        },
      },
    },
  },
} as const;

export type RawItem = {
  name: string;
  prepared: Prepared;
  kind: 'food' | 'hidden_fat';
  grams: number;
  catalogNumber: number | null;
  alternatives: number[];
  estimate: { kcal: number; protein: number; fat: number; carbs: number } | null;
  /** The prepared dish this food is a part of (the same cleaned name on every part); null = a separate food. */
  dish?: string | null;
  /** Only for a text: the day (checked, within the allowed range) and the meal the text names. */
  day?: string | null;
  meal?: Meal | null;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round1 = (n: number) => Math.round(n * 10) / 10;
const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Returns the items that are usable; anything else is dropped (and counted). Never throws on a bad item. */
/** For a text, `today` (YYYY-MM-DD, Vilnius) turns on the day / meal fields and the larger item limit. */
export function validateAnswer(raw: unknown, text?: { today: string }): { items: RawItem[]; dropped: number } | null {
  const max = text ? TEXT_MAX_ITEMS : MAX_ITEMS;
  if (!isObj(raw) || !Array.isArray(raw.items)) return null;
  const items: RawItem[] = [];
  let dropped = 0;
  for (const it of raw.items.slice(0, max + 20)) {
    if (!isObj(it)) { dropped++; continue; }
    const name = typeof it.name === 'string' ? clean(it.name, 80) : '';
    const grams = num(it.grams);
    if (!name || grams === null || grams <= 0 || grams > GRAMS_MAX) { dropped++; continue; }
    const prepared: Prepared = ['raw', 'cooked', 'dry', 'processed', 'unknown'].includes(it.prepared as string) ? (it.prepared as Prepared) : 'unknown';
    const kind = it.kind === 'hidden_fat' ? 'hidden_fat' : 'food';
    const cn = num(it.catalog_number);
    const alts = Array.isArray(it.alternatives) ? it.alternatives.map(num).filter((n): n is number => n !== null) : [];
    let estimate: RawItem['estimate'] = null;
    if (isObj(it.estimate_per_100g)) {
      const e = it.estimate_per_100g;
      const kcal = num(e.kcal), p = num(e.protein_g), f = num(e.fat_g), c = num(e.carbs_g);
      if (kcal !== null && p !== null && f !== null && c !== null && kcal >= 0 && kcal <= 900 && [p, f, c].every((x) => x >= 0 && x <= 100) && p + f + c <= 100.5) {
        estimate = { kcal: round1(kcal), protein: round1(p), fat: round1(f), carbs: round1(c) };
      }
    }
    // A hidden fat may carry the dish name of its plate: it is then an optional part (include_by_default false), never counted until the person adds it.
    // lonelyDishesOut keeps the name only when at least two FOOD parts share it.
    const dish = typeof it.dish_name === 'string' ? clean(it.dish_name, DISH_NAME_MAX) || null : null;
    items.push({
      name, dish, prepared, kind, grams: round1(grams), catalogNumber: cn !== null && Number.isInteger(cn) ? cn : null, alternatives: alts, estimate,
      ...(text ? { day: validateDay(it.day, text.today), meal: validateMeal(it.meal) } : {}),
    });
    if (items.length >= max) break;
  }
  return { items: lonelyDishesOut(items, !!text), dropped };
}

const dishKey = (it: RawItem, text: boolean): string => `${it.dish!.toLowerCase()}|${text ? `${it.day ?? '-'}|${it.meal ?? '-'}` : ''}`;

/**
 * A dish needs at least two FOOD parts that are logged together (for a text: the same day and meal); a lone food is a separate food.
 * A hidden fat never counts toward the two: it joins a dish only when the dish stands without it, and it stays optional (not included by default).
 */
function lonelyDishesOut(items: RawItem[], text: boolean): RawItem[] {
  const count = new Map<string, number>();
  const first = new Map<string, string>(); // every part gets the name of the first food part (the same text on the whole dish)
  for (const it of items) {
    if (!it.dish || it.kind !== 'food') continue;
    const k = dishKey(it, text);
    count.set(k, (count.get(k) ?? 0) + 1);
    if (!first.has(k)) first.set(k, it.dish);
  }
  return items.map((it) => {
    if (!it.dish) return it;
    const k = dishKey(it, text);
    return (count.get(k) ?? 0) < 2 ? { ...it, dish: null } : { ...it, dish: first.get(k)! };
  });
}

/** Words that mean a nutrition value. A summary that puts a number next to one of them is refused: the AI must not state nutrition values. */
const NUTRITION_WORD = '(?:kcal|kj|kalori|baltym|riebal|angliavandeni|cukr)';
const NUTRITION_CLAIM = new RegExp(`\\d[^.!?\\n]{0,10}?\\b${NUTRITION_WORD}|\\b${NUTRITION_WORD}[^.!?\\n]{0,10}?\\d`, 'i');
export const SUMMARY_MAX = 200;
export type SummaryState = 'present' | 'missing' | 'invalid';

/**
 * The one-sentence summary the AI gives: cleaned (control characters and angle brackets gone, blanks collapsed), 1 to 200 characters,
 * and without a nutrition value. Anything else is null (never an error): 'missing' = no field / null, 'invalid' = refused.
 */
export function validateSummary(v: unknown): { summary: string | null; state: SummaryState } {
  if (v === undefined || v === null) return { summary: null, state: 'missing' };
  if (typeof v !== 'string' || v.length > SUMMARY_MAX * 4) return { summary: null, state: 'invalid' };
  const text = clean(v, SUMMARY_MAX * 4);
  if (text.length < 1 || text.length > SUMMARY_MAX || NUTRITION_CLAIM.test(text)) return { summary: null, state: 'invalid' };
  return { summary: text, state: 'present' };
}

/** 'reference' = a USDA food (log_meal reference_food_id), 'own' = the person's own food (log_meal food_id). */
export type FoodSource = 'reference' | 'own';
/** unit: what the food's values are per. The AI's grams are never ml: for an 'ml' food the amount must be typed by the person. */
export type Candidate = { food_id: string; name: string; state: string; source: FoodSource; unit: 'g' | 'ml' };
export type Match = 'matched' | 'choose' | 'none';
export type ResolvedItem = {
  key: string;
  name: string;
  grams: number;
  kind: 'food' | 'hidden_fat';
  /** Hidden fats are only a guess and are NOT counted unless the person adds them. */
  include_by_default: boolean;
  prepared: Prepared;
  match: Match;
  /** matched: the food. choose: nothing is chosen until the person picks (suggested_food_id is only highlighted). */
  food_id: string | null;
  /** Where food_id comes from (null when nothing is chosen). */
  food_source: FoodSource | null;
  suggested_food_id: string | null;
  suggested_source: FoodSource | null;
  candidates: Candidate[];
  /** 'state_mismatch': the dish is cooked and the food is raw / dry (or the other way round). 'state_unclear': the food is raw / dry and the AI cannot say how the dish was prepared. */
  warning: 'state_mismatch' | 'state_unclear' | null;
  /** Estimated values per 100 g: only for an item with NO match; they always mean "Neaišku". */
  estimate: { kcal: number; protein_g: number; fat_g: number; carbs_g: number } | null;
  /** The prepared dish this line is a part of (null = a separate food). The dish's values are only the sums of its parts. */
  dish?: string | null;
  /** Only in the answer for a text: the day and meal the text names (null: it does not say). */
  day?: string | null;
  meal?: Meal | null;
};

const incompatible = (prepared: Prepared, state: FoodState): boolean => {
  if (state === 'unknown' || state === 'asis') return false;
  const wantCooked = prepared === 'cooked';
  const wantRaw = prepared === 'raw' || prepared === 'dry';
  return (wantCooked && state === 'raw') || (wantRaw && state === 'cooked');
};
/** The AI does not know how it was prepared, and the food is raw / dry: the values differ a lot (rice), so ask. */
const unclear = (prepared: Prepared, state: FoodState): boolean => state === 'raw' && (prepared === 'unknown' || prepared === 'processed');

export function resolveItems(items: RawItem[], catalog: Catalog): ResolvedItem[] {
  return items.map((it, i) => withTextFields(resolveOne(it, i, catalog), it));
}

const withTextFields = (r: ResolvedItem, it: RawItem): ResolvedItem => (it.day === undefined ? r : { ...r, day: it.day, meal: it.meal ?? null });

function resolveOne(it: RawItem, i: number, catalog: Catalog): ResolvedItem {
  return ((): ResolvedItem => {
    // A food that is only raw / boiled is not "bulvytės fri": a match that the cooking method of the name rules out counts as not found.
    const usable = (f: CatalogFood | null): CatalogFood | null => (f && !blockedByCookingMethod(it.name, f) ? f : null);
    const main = it.catalogNumber === null ? null : usable(catalog.byNumber(it.catalogNumber));
    const altFoods = it.alternatives
      .map((n) => usable(catalog.byNumber(n)))
      .filter((f): f is NonNullable<typeof f> => f !== null && f.id !== main?.id)
      .filter((f, k, a) => a.findIndex((x) => x.id === f.id) === k)
      .slice(0, 2);
    const src = (f: { own?: boolean }): FoodSource => (f.own ? 'own' : 'reference');
    const cand = (f: CatalogFood): Candidate => ({ food_id: f.id, name: f.name, state: stateLabel(foodState(f)), source: src(f), unit: f.basis === 'ml' ? 'ml' : 'g' });
    const base = { key: `i${i + 1}`, name: it.name, dish: it.dish ?? null, grams: it.grams, kind: it.kind, include_by_default: it.kind !== 'hidden_fat', prepared: it.prepared };

    if (!main && altFoods.length === 0) {
      return { ...base, match: 'none', food_id: null, food_source: null, suggested_food_id: null, suggested_source: null, candidates: [], warning: null,
        estimate: it.estimate ? { kcal: it.estimate.kcal, protein_g: it.estimate.protein, fat_g: it.estimate.fat, carbs_g: it.estimate.carbs } : null };
    }
    const all = [...(main ? [main] : []), ...altFoods];
    const mismatch = !!main && incompatible(it.prepared, foodState(main));
    if (mismatch) {
      // Never pick it quietly: show the warning and let the person choose (a compatible alternative is only suggested).
      const better = altFoods.find((f) => !incompatible(it.prepared, foodState(f))) ?? null;
      return { ...base, match: 'choose', food_id: null, food_source: null, suggested_food_id: better?.id ?? null, suggested_source: better ? src(better) : null, candidates: all.map(cand), warning: 'state_mismatch', estimate: null };
    }
    if (main && unclear(it.prepared, foodState(main))) {
      // raw / dry food but the AI cannot say how the dish was prepared: nothing is chosen quietly
      return { ...base, match: 'choose', food_id: null, food_source: null, suggested_food_id: main.id, suggested_source: src(main), candidates: all.map(cand), warning: 'state_unclear', estimate: null };
    }
    if (!main || altFoods.length > 0) {
      const sugg = main ?? altFoods[0];
      return { ...base, match: 'choose', food_id: null, food_source: null, suggested_food_id: sugg?.id ?? null, suggested_source: sugg ? src(sugg) : null, candidates: all.map(cand), warning: null, estimate: null };
    }
    return { ...base, match: 'matched', food_id: main.id, food_source: src(main), suggested_food_id: main.id, suggested_source: src(main), candidates: [cand(main)], warning: null, estimate: null };
  })();
}
