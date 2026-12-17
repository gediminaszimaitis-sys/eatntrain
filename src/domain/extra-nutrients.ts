// Vitamins, minerals and a few other values that may be stored besides the main eight.
// Only these keys, the unit is part of the name, each with an upper limit per 100 g.
// The same list is in the database (public.extra_nutrient_limits); a test keeps the two equal.

export const EXTRA_NUTRIENT_LIMITS = {
  vitamin_a_ug: 50000,
  vitamin_c_mg: 3000,
  vitamin_d_ug: 500,
  vitamin_e_mg: 500,
  vitamin_k_ug: 5000,
  vitamin_b1_mg: 50,
  vitamin_b2_mg: 50,
  vitamin_b3_mg: 200,
  vitamin_b6_mg: 50,
  vitamin_b12_ug: 1000,
  folate_ug: 3000,
  calcium_mg: 5000,
  iron_mg: 200,
  magnesium_mg: 1000,
  potassium_mg: 10000,
  sodium_mg: 40000,
  zinc_mg: 200,
  iodine_ug: 3000000,
  selenium_ug: 5000,
  cholesterol_mg: 5000,
  caffeine_mg: 5000,
  alcohol_g: 100,
} as const;

export type ExtraNutrientKey = keyof typeof EXTRA_NUTRIENT_LIMITS;

export function isExtraNutrientKey(key: string): key is ExtraNutrientKey {
  return Object.prototype.hasOwnProperty.call(EXTRA_NUTRIENT_LIMITS, key);
}

/** true when every key is known, every value is null (unknown) or a number from 0 to the limit. */
export function isValidExtraNutrients(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, v]) => {
    if (!isExtraNutrientKey(key)) return false;
    if (v === null) return true;
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= EXTRA_NUTRIENT_LIMITS[key];
  });
}
