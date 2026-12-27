// "Atmesti" of the weekly suggestion (A2): remembered on THIS device only (nothing is sent to the database), until the next Monday (Europe/Vilnius).
// The memory is the Monday of the week in which the person dismissed; it stops counting as soon as the week is a different one.
import { addDays, weekdayIndex } from '@/domain/dates';

const KEY = 'eat.advisor-dismissed.v1';

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage can be blocked (private mode)
  }
};

/** The Monday of the week that contains `day`. */
export const weekStart = (day: string): string => addDays(day, -((weekdayIndex(day) + 6) % 7));

/** True when the suggestion was dismissed in the week of `today`. */
export function isDismissed(today: string): boolean {
  try {
    return store()?.getItem(KEY) === weekStart(today);
  } catch {
    return false;
  }
}

export function dismissForThisWeek(today: string): void {
  try {
    store()?.setItem(KEY, weekStart(today));
  } catch {
    // without storage the choice is simply forgotten
  }
}

export function showAgain(): void {
  try {
    store()?.removeItem(KEY);
  } catch {
    // nothing to forget
  }
}
