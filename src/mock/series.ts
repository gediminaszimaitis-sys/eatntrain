// TIK ESKIZAMS: išgalvoti svorio ir kalorijų dienų eilutės (be atsitiktinumo, kad ekranvaizdžiai būtų stabilūs).
import { TARGETS } from './day';

export const SERIES_DAYS = 90;

/** Index 0 is the oldest day, the last index is today. `null` = no weigh-in that day. */
export const weights: (number | null)[] = Array.from({ length: SERIES_DAYS }, (_, i) =>
  i % 5 === 3 ? null : Math.round((86.2 - 0.045 * i + 0.35 * Math.sin(i * 1.7)) * 10) / 10,
);

export type KcalDay = { kcal: number; full: boolean };

export const kcalDays: KcalDay[] = Array.from({ length: SERIES_DAYS }, (_, i) => {
  const partial = i % 9 === 4 || i === SERIES_DAYS - 1;
  const full = 2150 + 260 * Math.sin(i * 1.3);
  return partial ? { kcal: Math.round(full * 0.4), full: false } : { kcal: Math.round(full), full: true };
});

export const KCAL_TARGET = TARGETS.kcal;
