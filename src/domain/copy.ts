// Copying diary entries (R7): what the person is told before confirming, and the limits. No React, no Supabase.
import { addDays } from './dates';
import type { DiaryEntry, Meal } from './diary';

/** The database copies at most this many entries in one call (a whole day fits). */
export const COPY_MAX = 60;
/** How far ahead a day may be looked at and copied into (planning). */
export const PLAN_DAYS_AHEAD = 366;
/** And how far back a day may be chosen as a copy target. */
export const COPY_DAYS_BACK = 3650;

export type CopyPreviewRow = { sourceId: string; canCopy: boolean; linkCut: boolean };

export type CopySummary = {
  count: number;
  /** Sum of the kcal that are known; null when none is. Unknown is never 0. */
  kcal: number | null;
  /** How many of the entries know their kcal. */
  known: number;
  /** Entries per meal (a whole day goes meal by meal). */
  byMeal: Record<Meal, number>;
};

export function summarizeCopy(entries: readonly DiaryEntry[]): CopySummary {
  const byMeal: Record<Meal, number> = { pusryciai: 0, pietus: 0, vakariene: 0, uzkandziai: 0 };
  let kcal = 0;
  let known = 0;
  for (const e of entries) {
    byMeal[e.meal] += 1;
    if (e.kcal !== null) {
      kcal += e.kcal;
      known += 1;
    }
  }
  return { count: entries.length, kcal: known === 0 ? null : kcal, known, byMeal };
}

/** The latest day that may be looked at or copied into. */
export const lastPlanDay = (today: string): string => addDays(today, PLAN_DAYS_AHEAD);
/** The earliest day that may be chosen as a copy target. */
export const firstCopyDay = (today: string): string => addDays(today, -COPY_DAYS_BACK);
export const isFutureDay = (day: string, today: string): boolean => day > today;

/** A day from a link on the Diena screen: a valid date up to a year ahead (the future is a plan), else the fallback. */
export function clampViewDay(day: string, today: string): string {
  return day <= lastPlanDay(today) ? day : today;
}

/** "įrašas" / "įrašai" / "įrašų" for a number (1, 2–9, 10–20 …). */
export function entriesWord(n: number): string {
  const last = n % 10;
  if (last === 1 && n % 100 !== 11) return 'įrašas';
  if (last === 0 || (n % 100 >= 11 && n % 100 <= 19)) return 'įrašų';
  return 'įrašai';
}

/** Entries that can be copied together: the database takes up to COPY_MAX. */
export const canCopyTogether = (count: number): boolean => count >= 1 && count <= COPY_MAX;
