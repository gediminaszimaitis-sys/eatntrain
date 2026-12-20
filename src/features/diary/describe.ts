import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { daysBetween, isIsoDate, localDate } from '@/domain/dates';
import type { DiaryEntry } from '@/domain/diary';
import { formatGrams, formatMl, formatNumber } from '@/i18n/format';
import { lt } from '@/i18n/lt';
import { dateLabel } from '@/features/eat/day-label';

/** Unique id for one submit. Works also where crypto.randomUUID does not exist (an address without https). */
export function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

/** Today in Europe/Vilnius, read again every 30 seconds and when the person comes back to the app (so midnight is noticed). */
export function useToday(): string {
  const [today, setToday] = useState(() => localDate(new Date()));
  useEffect(() => {
    const read = () => setToday(localDate(new Date()));
    const t = setInterval(read, 30_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && read());
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, []);
  return today;
}

/**
 * The day a screen works on. It is fixed when the screen is opened (the link's day, or today at that moment) and
 * does not move by itself at midnight: what is shown is where the entry goes. Only the person changes it.
 */
export function useOpenDay(param: unknown): { day: string; openedToday: string; setDay: (iso: string) => void } {
  const [openedToday] = useState(() => localDate(new Date()));
  const [chosen, setChosen] = useState<string | null>(null);
  const fromLink = isIsoDate(param) && param <= openedToday ? param : openedToday;
  return { day: chosen ?? fromLink, openedToday, setDay: setChosen };
}

/** "šiandien", "vakar" or "antradienis, gruodžio 15 d." */
export const dayWord = (day: string, today: string): string =>
  day === today ? lt.live.todayWord : daysBetween(day, today) === 1 ? lt.day.yesterday.toLowerCase() : dateLabel(day).toLowerCase();

/** "120 g" or "2 × M dydis · 100 g". */
export function amountText(grams: number | null, label: string | null, count: number | null): string {
  if (grams === null) return lt.live.rowAmountUnknown;
  return lt.live.entryAmount(formatGrams(grams, 1), label, count === null ? null : formatNumber(count, 2));
}

/** "330 ml" for a drink, "120 g" / "2 × M dydis · 100 g" for food: the unit of the entry, never mixed. */
export const entryAmountText = (e: Pick<DiaryEntry, 'basis' | 'grams' | 'ml' | 'portionLabel' | 'portionCount'>) =>
  e.basis === 'ml' ? (e.ml === null ? lt.live.rowAmountUnknown : formatMl1(e.ml)) : amountText(e.grams, e.portionLabel, e.portionCount);

/** ml with at most one decimal ("330 ml", "37,5 ml"). */
export const formatMl1 = (ml: number): string => `${formatNumber(ml, 1)}\u00A0ml`;
export { formatMl };
