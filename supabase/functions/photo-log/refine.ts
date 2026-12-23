// "Patikslinti": the person writes a short correction to an answer that was already shown, and the AI answers again. The
// correction and the previous answer are DATA: they are checked here, cleaned of anything that could close their own wrapper,
// and wrapped as <user_correction> / <previous_answer> for the AI. They never change the rules.
import { GRAMS_MAX, MAX_ITEMS } from './answer.ts';
import { TEXT_MAX_ITEMS, validateDay, validateMeal, type Meal } from './text.ts';

/** The longest correction, in characters (as long as the note of a photo). */
export const CORRECTION_MAX = 300;
/** Lines the review may hold: the answer's own limit plus what the person added by hand. */
export const PREVIOUS_EXTRA = 12;
/** The previous answer is data too: its size is capped, whatever the number of lines. */
export const PREVIOUS_JSON_MAX = 6000;

export type PreviousItem = {
  name: string;
  /** Grams eaten (food). */
  grams: number | null;
  /** Millilitres (a drink). */
  ml: number | null;
  /** The person changed this line: it stays as it is and is NOT asked again. */
  locked: boolean;
  /** The person removed this line: it must not come back. */
  removed: boolean;
  /** The product the person chose for the line (its name only). */
  product: string | null;
  day: string | null;
  meal: Meal | null;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const amount = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= GRAMS_MAX ? Math.round(v * 10) / 10 : null);

/** The correction, cleaned. null: not a string, empty after cleaning, or too long. */
export function cleanCorrection(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > CORRECTION_MAX * 4) return null;
  const t = v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return t === '' || t.length > CORRECTION_MAX ? null : t;
}

/**
 * The previous answer as the app sends it: { items: [...] }. Every line is checked like an answer line (name cleaned and
 * short, an amount within the limits); a line that does not fit makes the whole request invalid (it is not guessed).
 * null = not valid.
 */
export function validatePrevious(raw: unknown, text: { today: string } | null): PreviousItem[] | null {
  if (!isObj(raw) || !Array.isArray(raw.items)) return null;
  const max = (text ? TEXT_MAX_ITEMS : MAX_ITEMS) + PREVIOUS_EXTRA;
  if (raw.items.length === 0 || raw.items.length > max) return null;
  const out: PreviousItem[] = [];
  for (const it of raw.items) {
    if (!isObj(it)) return null;
    const name = typeof it.name === 'string' ? clean(it.name, 80) : '';
    if (!name) return null;
    if (it.locked !== undefined && typeof it.locked !== 'boolean') return null;
    if (it.removed !== undefined && typeof it.removed !== 'boolean') return null;
    const removed = it.removed === true;
    const grams = it.grams === undefined || it.grams === null ? null : amount(it.grams);
    const ml = it.ml === undefined || it.ml === null ? null : amount(it.ml);
    if ((it.grams ?? null) !== null && grams === null) return null;
    if ((it.ml ?? null) !== null && ml === null) return null;
    // an amount is needed only for a line the AI may replace; a fixed line may have none typed yet
    if (grams === null && ml === null && !removed && it.locked !== true) return null;
    let product: string | null = null;
    if (it.product !== undefined && it.product !== null) {
      if (typeof it.product !== 'string') return null;
      product = clean(it.product, 80) || null;
    }
    out.push({
      name, grams, ml, locked: it.locked === true || removed, removed, product,
      day: text ? validateDay(it.day, text.today) : null,
      meal: text ? validateMeal(it.meal) : null,
    });
  }
  if (JSON.stringify(out).length > PREVIOUS_JSON_MAX) return null;
  return out;
}
