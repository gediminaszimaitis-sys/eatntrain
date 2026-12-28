// Made-up data for the weekly recalculation (A2) tests: a man, 180 cm, born 1990, 80 kg. Not anybody's real data.
import type { AdaptInput, CurrentTarget } from '@/domain/adapt';
import { addDays } from '@/domain/dates';
import type { IntakeEntry } from '@/domain/intake-days';
import type { Measurement } from '@/domain/measurements';
import type { WeekInput } from '@/domain/week-review';

/** A Monday; the 28-day window ends yesterday, 2027-02-28. */
export const A_TODAY = '2027-03-01';
export const A_END = '2027-02-28';
export const windowStart = (n: number): string => addDays(A_END, -(n - 1));
export const dayList = (n: number): string[] => Array.from({ length: n }, (_, i) => addDays(windowStart(n), i));

/** Three entries a day that add up to `kcal`. */
export const dayEntries = (date: string, kcal: number): IntakeEntry[] => {
  const a = Math.round(kcal / 3);
  return [{ localDate: date, kcal: a }, { localDate: date, kcal: a }, { localDate: date, kcal: kcal - 2 * a }];
};
/** `n` days up to yesterday; `logged(i)` says which of them (i = 0 is the first day) have entries. */
export const intake = (avg: number, n = 28, logged: (i: number) => boolean = () => true): IntakeEntry[] =>
  dayList(n).flatMap((d, i) => (logged(i) ? dayEntries(d, avg) : []));

let seq = 0;
export const weigh = (date: string, kg: number): Measurement => ({
  id: `w${++seq}`, kind: 'weight', amount: Math.round(kg * 1000), localDate: date, measuredAt: `${date}T07:00:00.000Z`, clientId: `c${seq}`, source: 'manual',
});
/** Weigh-ins whose smoothed trend goes in a straight line from `startKg` (the day before the window) to `endKg` (its last day). */
export const linearWeights = (startKg: number, endKg: number, n = 28): Measurement[] => {
  const out: Measurement[] = [];
  const first = addDays(windowStart(n), -31);
  for (let d = first; d < windowStart(n); d = addDays(d, 1)) out.push(weigh(d, startKg));
  let prev = startKg;
  dayList(n).forEach((d, i) => {
    const t = startKg + ((endKg - startKg) * (i + 1)) / n;
    out.push(weigh(d, (t - 0.8 * prev) / 0.2));
    prev = t;
  });
  return out;
};

export const aTarget = (over: Partial<CurrentTarget> = {}): CurrentTarget => ({
  validFrom: '2027-02-01', kcal: 2000, proteinG: 160, fatG: 55.6, carbsG: 200, waterMl: 2400, source: 'auto', ...over,
});

/** Average 2 300 kcal and a trend of −1.0 kg over 28 days: the measured energy use is 2 575 and the target 2 000 becomes 2 135. */
export const suggestInput = (over: Partial<AdaptInput> = {}): AdaptInput => ({
  today: A_TODAY,
  entries: intake(2300),
  weights: linearWeights(81, 80),
  profile: { heightCm: 180, birthYear: 1990, sex: 'male', goal: 'lose', ratePct: 0.5 },
  target: aTarget(),
  ...over,
});

// ---- the weekly review (A5): made-up weeks; A_TODAY is a Monday, so the last completed week is 2027-02-22 … 2027-02-28 ----
export const WEEK_DAYS: string[] = Array.from({ length: 7 }, (_, i) => addDays('2027-02-22', i));
/** Three entries a day with `kcal` in total and `protein` g in total (null = unknown), on the given days. */
export const weekDay = (date: string, kcal: number, protein: number | null = 150): IntakeEntry[] => {
  const k = Math.round(kcal / 3);
  const p = protein === null ? null : Math.round(protein / 3);
  return [
    { localDate: date, kcal: k, proteinG: p },
    { localDate: date, kcal: k, proteinG: p },
    { localDate: date, kcal: kcal - 2 * k, proteinG: protein === null ? null : protein - 2 * (p as number) },
  ];
};
export const weekEntries = (kcal: number, protein: number | null = 150, days: string[] = WEEK_DAYS): IntakeEntry[] => days.flatMap((d) => weekDay(d, kcal, protein));
/** A flat 80 kg week (a weighing every day) with the 20 days before it. */
export const flatWeek = (): Measurement[] => [...Array.from({ length: 20 }, (_, i) => weigh(addDays('2027-02-01', i), 80)), ...WEEK_DAYS.map((d) => weigh(d, 80))];
export const weekInput = (over: Partial<WeekInput> = {}): WeekInput => ({
  today: A_TODAY,
  entries: weekEntries(2200),
  measurements: flatWeek(),
  profile: { goal: 'lose', ratePct: 0.5 },
  targets: [{ validFrom: '2027-01-01', kcal: 2200, proteinG: 150, waterMl: 2400 }],
  ...over,
});
