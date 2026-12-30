// The server's second check on the AI's choice of a list food: "bulvytės fri" must never become boiled potatoes.
// The AI is told the same rule in the prompt (same food AND same preparation); this file does not trust it to obey.
// Words are compared without diacritics and in lower case ("traškučiai" -> "traskuciai"), whole words only
// (a word is a run of letters), so "fryers" in a food name is not "fry" and "traškus" (crunchy) is not "traškučiai".
import { FRIED_PREPS, foodState, type CatalogFood } from './catalog.ts';

/**
 * FRYING / DEEP-FRYING / BREADED / CRISPS words. An item named with one of them is NOT matched to a list food that is
 * raw or cooked (boiled, roasted) unless that food's own name has such a word too (then the list itself says it is fried).
 */
export const FRYING_WORDS = {
  /** the whole word: fri, fries, frites (bulvytės fri), fry, fried (english), chips, crisps, breaded, battered */
  exact: ['fri', 'fries', 'frites', 'fry', 'fried', 'chips', 'crisps', 'breaded', 'battered'],
  /** the beginning of a word: gruzd- (gruzdinta, gruzdintos), kepint- (kepintos), panier- / paniruot- (paniruota), traškuč- (traškučiai), fritiūr- (fritiūra) */
  prefix: ['gruzd', 'kepint', 'panier', 'paniruot', 'traskuc', 'fritiur'],
} as const;

/**
 * Plain "baked / fried" words (keptas, kepta, kepti, keptos ...): too general to block a cooked food (a chicken breast
 * "kepta orkaitėje" matches the list's roasted chicken), so they block ONLY a raw list food (a raw potato is not "keptos bulvės").
 * Whole words only, so "keptuvė" (a pan) is not one of them.
 */
export const PLAIN_FRIED_WORDS = ['keptas', 'kepta', 'kepti', 'keptos', 'keptus', 'kepto', 'keptu', 'keptom'] as const;

/** Lower case, no diacritics, split into words (letters only). */
export function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const hasFrying = (ws: string[]): boolean => ws.some((w) => (FRYING_WORDS.exact as readonly string[]).includes(w) || FRYING_WORDS.prefix.some((p) => w.startsWith(p)));
const hasPlainFried = (ws: string[]): boolean => ws.some((w) => (PLAIN_FRIED_WORDS as readonly string[]).includes(w));

/**
 * True when the item's name says it was fried / breaded / crisps and the list food is only raw or boiled / roasted (so it cannot be the same food),
 * or when the name says "kepta" and the list food is raw. Such a match is dropped: the item counts as "not found" (estimate only, "Neaišku").
 * Foods of state "asis" or "unknown" (oil, bread, fruit ...) are never blocked.
 */
export function blockedByCookingMethod(itemName: string, food: Pick<CatalogFood, 'name' | 'nameEn' | 'sourceId' | 'state' | 'prep'>): boolean {
  const state = foodState(food);
  if (state !== 'raw' && state !== 'cooked') return false;
  const item = words(itemName);
  const own = words(`${food.name} ${food.nameEn ?? ''}`);
  // a food with a prep value says by itself whether it is fried; only a food without one is judged by the words of its name
  const ownFrying = food.prep ? FRIED_PREPS.includes(food.prep) : hasFrying(own);
  if (hasFrying(item) && !ownFrying) return true;
  return state === 'raw' && hasPlainFried(item) && !hasPlainFried(own) && !ownFrying;
}
