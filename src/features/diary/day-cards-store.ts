// "Tvarkyti korteles" memory: kept on THIS device only (localStorage; nothing is sent to the database), like the advisor's "Atmesti".
import { useCallback, useState } from 'react';

import { defaultCards, moveCard, parseDayCards, serializeDayCards, toggleHidden, type DayCardId, type DayCards } from '@/domain/day-cards';

export const DAY_CARDS_KEY = 'eat.day-cards.v1';

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage can be blocked (private mode)
  }
};

export function loadDayCards(): DayCards {
  try {
    return parseDayCards(store()?.getItem(DAY_CARDS_KEY));
  } catch {
    return defaultCards();
  }
}

function saveDayCards(cards: DayCards): void {
  try {
    store()?.setItem(DAY_CARDS_KEY, serializeDayCards(cards));
  } catch {
    // without storage the choice lasts until the page is reloaded
  }
}

/** The cards' choice for this screen: read once, written on every change. */
export function useDayCards() {
  const [cards, setCards] = useState<DayCards>(loadDayCards);
  const change = useCallback((fn: (c: DayCards) => DayCards) => {
    setCards((old) => {
      const next = fn(old);
      saveDayCards(next);
      return next;
    });
  }, []);
  return {
    cards,
    move: (id: DayCardId, dir: 'up' | 'down') => change((c) => ({ ...c, order: moveCard(c.order, id, dir) })),
    toggle: (id: DayCardId) => change((c) => ({ ...c, hidden: toggleHidden(c.hidden, id) })),
    reset: () => change(() => defaultCards()),
  };
}
