// Values of a diary entry and of a day. ONE formula, mirrored exactly by the database
// (public.scale_per_100g and the trigger on log_entries); supabase/tests compare the two.
// Unknown values are null, never 0. Self-contained on purpose (no imports): the database test
// in supabase/tests runs this file directly with Node.

export const NUTRIENT_KEYS = ['kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'salt_g'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];
export type NutrientValues = Record<NutrientKey, number | null>;

export const UNKNOWN_VALUES: Readonly<NutrientValues> = Object.freeze({
  kcal: null, protein_g: null, fat_g: null, carbs_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null,
});

/**
 * Value of `grams` of a food with `per100` of a nutrient in 100 g: per100 x grams / 100, EXACT.
 * Per 100 g has at most 3 decimals (kcal: 1) and grams 1 decimal, so the result has at most 6 decimals;
 * integer arithmetic keeps it exact (the database gives the same digits). Nothing is rounded here:
 * rounding is for display only (see formatAmount in src/i18n/format.ts).
 * Unknown per100 or unknown grams -> null.
 */
export function scalePer100g(per100: number | null, grams: number | null): number | null {
  if (per100 === null || grams === null) return null;
  const thousandthsPer100 = Math.round(per100 * 1000);
  const tenthsGrams = Math.round(grams * 10);
  return (thousandthsPer100 * tenthsGrams) / 1_000_000;
}

/**
 * Whole-portion values of a NEW entry. Every value that can be computed (value per 100 g and grams both known)
 * is computed and replaces what was given; the rest stays as given (e.g. "about 650 kcal").
 * When grams are unknown, the given values are the answer.
 */
export function entryTotals(per100: NutrientValues, grams: number | null, given: NutrientValues = UNKNOWN_VALUES): NutrientValues {
  return totalsAfterChange(null, { per100, grams, totals: given });
}

export type EntryState = { per100: NutrientValues; grams: number | null; totals: NutrientValues };

/**
 * The stored whole-portion values after an entry is written (before = null) or changed. Mirrors the database
 * function public.entry_total and its trigger on log_entries, value by value:
 *  - value per 100 g and grams both known: computed (the formula always wins; this also covers "grams were unknown,
 *    now known": a typed value is replaced by the computed one);
 *  - else, if it was computed before (both known in `before`) and `after.totals` still holds the same number
 *    (nothing new was given): null, because its basis is no longer known;
 *  - else `after.totals` is kept: a typed value ("650 kcal" without value per 100 g) stays, and a different value
 *    given together with the change is the new typed value.
 * Limit: a new typed value that equals the old computed one cannot be told from "nothing given".
 */
export function totalsAfterChange(before: EntryState | null, after: EntryState): NutrientValues {
  const out = { ...UNKNOWN_VALUES } as NutrientValues;
  for (const key of NUTRIENT_KEYS) {
    if (after.per100[key] !== null && after.grams !== null) {
      out[key] = scalePer100g(after.per100[key], after.grams);
    } else if (before && before.per100[key] !== null && before.grams !== null && after.totals[key] === before.totals[key]) {
      out[key] = null;
    } else {
      out[key] = after.totals[key];
    }
  }
  return out;
}

export type DayEntry = { deleted?: boolean; totals: NutrientValues };
export type DayTotals = {
  /** Entries of the day that are not deleted. */
  entries: number;
  /** Sum of the known values (null when no entry knows it) and how many entries knew it. */
  values: Record<NutrientKey, { sum: number | null; known: number }>;
};

/** Sums of a day: only known values are added, deleted entries are ignored, "nobody knows" is null (not 0). */
export function dayTotals(entries: readonly DayEntry[]): DayTotals {
  const live = entries.filter((e) => !e.deleted);
  const values = {} as DayTotals['values'];
  for (const key of NUTRIENT_KEYS) {
    let micros = 0;
    let known = 0;
    for (const e of live) {
      const v = e.totals[key];
      if (v !== null) {
        micros += Math.round(v * 1_000_000);
        known += 1;
      }
    }
    values[key] = { sum: known === 0 ? null : micros / 1_000_000, known };
  }
  return { entries: live.length, values };
}
