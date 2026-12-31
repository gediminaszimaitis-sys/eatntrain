// Diena: which of the optional cards are shown and in what order ("Tvarkyti korteles"). Pure: no React, no storage.
// The header, the log buttons, the meals and every warning ("Nepatikrinta", load errors, "no goal set") are NOT here: they cannot be hidden.

export const CARD_IDS = ['water', 'weight', 'more', 'copyDay'] as const;
export type DayCardId = (typeof CARD_IDS)[number];

/** Default order (owner's choice A): meals, then water and weight, then more nutrients, then the day copy buttons. */
export const DEFAULT_ORDER: readonly DayCardId[] = ['water', 'weight', 'more', 'copyDay'];

export type DayCards = { order: DayCardId[]; hidden: DayCardId[] };

const isCardId = (v: unknown): v is DayCardId => typeof v === 'string' && (CARD_IDS as readonly string[]).includes(v);
const unique = <T,>(list: readonly T[]): T[] => list.filter((v, i) => list.indexOf(v) === i);

export const defaultCards = (): DayCards => ({ order: [...DEFAULT_ORDER], hidden: [] });

/**
 * Reads what was stored. Anything unreadable gives the default. Unknown and repeated ids are dropped; a card the stored order does not know
 * (added in a later version) is put where the default order has it: right after the card that precedes it by default (first, if none does).
 */
export function parseDayCards(stored: string | null | undefined): DayCards {
  if (!stored) return defaultCards();
  let raw: unknown;
  try {
    raw = JSON.parse(stored);
  } catch {
    return defaultCards();
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return defaultCards();
  const { order: o, hidden: h } = raw as { order?: unknown; hidden?: unknown };
  const order = unique(Array.isArray(o) ? o.filter(isCardId) : []);
  for (const id of DEFAULT_ORDER) {
    if (order.includes(id)) continue;
    const before = DEFAULT_ORDER.slice(0, DEFAULT_ORDER.indexOf(id)).filter((b) => order.includes(b));
    const at = before.length === 0 ? 0 : order.indexOf(before[before.length - 1]) + 1;
    order.splice(at, 0, id);
  }
  return { order, hidden: unique(Array.isArray(h) ? h.filter(isCardId) : []) };
}

export const serializeDayCards = (cards: DayCards): string => JSON.stringify({ order: cards.order, hidden: cards.hidden });

/** One step up or down; at the ends (or for an unknown id) the order stays as it is. */
export function moveCard(order: readonly DayCardId[], id: DayCardId, dir: 'up' | 'down'): DayCardId[] {
  const from = order.indexOf(id);
  const to = dir === 'up' ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Shown becomes hidden and the other way round. */
export const toggleHidden = (hidden: readonly DayCardId[], id: DayCardId): DayCardId[] => (hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id]);

export const isCardHidden = (cards: DayCards, id: DayCardId): boolean => cards.hidden.includes(id);
