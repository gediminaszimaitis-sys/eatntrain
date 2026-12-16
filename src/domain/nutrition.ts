/** Unknown nutrient values are `null`, never 0. */
export type Nullable = number | null;

export type GoalStatus =
  | { status: 'left'; amount: number }
  | { status: 'met' }
  | { status: 'over'; amount: number };

/** Remaining amount toward a target; `over` carries a positive overshoot, never a negative number. */
export function goalStatus(target: number, consumed: number): GoalStatus {
  if (consumed < target) return { status: 'left', amount: target - consumed };
  if (consumed === target) return { status: 'met' };
  return { status: 'over', amount: consumed - target };
}

/** Value for `grams` of a food, given its value per 100 g. Unknown stays unknown. */
export function scalePer100g(per100: Nullable, grams: number): Nullable {
  return per100 === null ? null : (per100 * grams) / 100;
}

export type KnownSum = {
  /** Sum of known values; `null` when nothing is known. */
  sum: Nullable;
  known: number;
  total: number;
};

/** Sums only known values and reports how much of the data was known. */
export function sumKnown(values: readonly Nullable[]): KnownSum {
  let sum = 0;
  let known = 0;
  for (const v of values) {
    if (v !== null) {
      sum += v;
      known += 1;
    }
  }
  return { sum: known === 0 ? null : sum, known, total: values.length };
}
