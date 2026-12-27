// A2/A5: which diary days count as "a really logged day", and what a day adds up to. Pure code (no React, no Supabase).
//
// The rule of the owner (2026-12-27), the same for the weekly recalculation (A2) and the weekly review (A5):
//   - a day with NO entries is not counted ("no_entries");
//   - a day where MORE than 10 % of the entries have no kcal is not counted ("unknown_kcal"): its sum would be too low;
//   - a day with exactly ONE entry and under 500 kcal is obviously not logged ("not_logged");
//   - a day whose known kcal add up to under 200 (any number of entries, e.g. coffee and tea) is obviously not logged either ("tiny_day"; owner 2026-12-27);
//   - everything else counts, INCLUDING a real low-intake day with a few small entries (a minimum number of entries or kcal would throw
//     real low-intake days out, raise the average and make the estimated energy use too high).
// The kcal of a counted day is the sum of its KNOWN entries. An unknown kcal is never 0: when up to 10 % of a counted day's entries
// have no kcal, the day still counts with the known sum (it is slightly too low) and is reported in `someUnknown`.
import { addDays, daysBetween } from './dates.ts';

/** One diary entry that is not deleted: its day and its values (null = unknown, never 0). */
export type IntakeEntry = { localDate: string; kcal: number | null; proteinG?: number | null };

export type DayStatus = 'counted' | 'unknown_kcal' | 'not_logged' | 'tiny_day' | 'no_entries';

/** More than this share of the entries without kcal: the day is not counted. */
export const MAX_UNKNOWN_SHARE = 0.1;
/** One lonely entry under this many kcal: the day is not counted. */
export const LONELY_ENTRY_KCAL = 500;
/** A whole day with fewer known kcal than this is not a logged day (exactly this many still counts). */
export const TINY_DAY_KCAL = 200;

export type IntakeDay = {
  date: string;
  status: DayStatus;
  entries: number;
  /** Entries without kcal. */
  unknown: number;
  /** The sum of the known kcal when the day counts, else null. */
  kcal: number | null;
  /** The protein of the day when the day counts and EVERY entry has protein (a partial sum would be too low), else null. */
  proteinG: number | null;
};

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** One day's status and sums from that day's entries. */
export function classifyDay(date: string, entries: readonly IntakeEntry[]): IntakeDay {
  const n = entries.length;
  const unknown = entries.filter((e) => !isNum(e.kcal)).length;
  const base = { date, entries: n, unknown, kcal: null, proteinG: null };
  if (n === 0) return { ...base, status: 'no_entries' };
  // integer arithmetic: "unknown / n > 10 %" is "unknown × 10 > n" (exactly 10 % still counts)
  if (unknown * 10 > n) return { ...base, status: 'unknown_kcal' };
  const kcal = entries.reduce((s, e) => s + (isNum(e.kcal) ? e.kcal : 0), 0);
  if (n === 1 && kcal < LONELY_ENTRY_KCAL) return { ...base, status: 'not_logged' };
  if (kcal < TINY_DAY_KCAL) return { ...base, status: 'tiny_day' };
  const allProtein = entries.every((e) => isNum(e.proteinG));
  const proteinG = allProtein ? entries.reduce((s, e) => s + (e.proteinG as number), 0) : null;
  return { ...base, status: 'counted', kcal, proteinG };
}

/** Every day from `from` to `to` (both included), each classified. Entries outside the range are ignored. */
export function intakeDays(entries: readonly IntakeEntry[], from: string, to: string): IntakeDay[] {
  const byDay = new Map<string, IntakeEntry[]>();
  for (const e of entries) {
    if (e.localDate < from || e.localDate > to) continue;
    const list = byDay.get(e.localDate);
    if (list) list.push(e);
    else byDay.set(e.localDate, [e]);
  }
  const out: IntakeDay[] = [];
  const total = daysBetween(from, to) + 1;
  for (let i = 0; i < total; i++) {
    const d = addDays(from, i);
    out.push(classifyDay(d, byDay.get(d) ?? []));
  }
  return out;
}

export type IntakeSummary = {
  days: number;
  counted: number;
  /** Not counted days by reason. */
  excluded: { days: number; unknownKcal: number; notLogged: number; tinyDay: number; noEntries: number };
  /** Counted days that still had some entries without kcal (their sum is slightly too low). */
  someUnknown: number;
  /** Average of the counted days' kcal, or null when no day counts. Not rounded. */
  avgKcal: number | null;
};

export function summarize(days: readonly IntakeDay[]): IntakeSummary {
  const counted = days.filter((d) => d.status === 'counted');
  const unknownKcal = days.filter((d) => d.status === 'unknown_kcal').length;
  const notLogged = days.filter((d) => d.status === 'not_logged').length;
  const tinyDay = days.filter((d) => d.status === 'tiny_day').length;
  const noEntries = days.filter((d) => d.status === 'no_entries').length;
  const sum = counted.reduce((s, d) => s + (d.kcal as number), 0);
  return {
    days: days.length,
    counted: counted.length,
    excluded: { days: days.length - counted.length, unknownKcal, notLogged, tinyDay, noEntries },
    someUnknown: counted.filter((d) => d.unknown > 0).length,
    avgKcal: counted.length > 0 ? sum / counted.length : null,
  };
}
