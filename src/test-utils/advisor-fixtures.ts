// Made-up data for the weekly recalculation (A2) tests: a man, 180 cm, born 1990, 80 kg. Not anybody's real data.
import type { AdaptInput, CurrentTarget } from '@/domain/adapt';
import { addDays } from '@/domain/dates';
import type { IntakeEntry } from '@/domain/intake-days';
import type { Measurement } from '@/domain/measurements';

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
