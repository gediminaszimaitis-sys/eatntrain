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
 * Value of `grams` of a food with `per100` of a nutrient in 100 g, rounded to 2 decimals (half up).
 * Per 100 g and grams have one decimal (as in the database), so integer arithmetic makes it exact.
 * Unknown per100 or unknown grams -> null.
 */
export function scalePer100g(per100: number | null, grams: number | null): number | null {
  if (per100 === null || grams === null) return null;
  const tenthsPer100 = Math.round(per100 * 10);
  const tenthsGrams = Math.round(grams * 10);
  const hundredths = Math.floor((tenthsPer100 * tenthsGrams + 50) / 100);
  return hundredths / 100;
}

/**
 * Whole-portion values of an entry. When grams are known, every value that can be computed from a value per
 * 100 g is computed (and replaces what was given); the rest stays as given (e.g. "about 650 kcal").
 * When grams are unknown, the given values are the answer.
 */
export function entryTotals(per100: NutrientValues, grams: number | null, given: NutrientValues = UNKNOWN_VALUES): NutrientValues {
  const out = { ...UNKNOWN_VALUES } as NutrientValues;
  for (const key of NUTRIENT_KEYS) {
    const computed = grams === null ? null : scalePer100g(per100[key], grams);
    out[key] = computed ?? given[key];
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
    let hundredths = 0;
    let known = 0;
    for (const e of live) {
      const v = e.totals[key];
      if (v !== null) {
        hundredths += Math.round(v * 100);
        known += 1;
      }
    }
    values[key] = { sum: known === 0 ? null : hundredths / 100, known };
  }
  return { entries: live.length, values };
}
