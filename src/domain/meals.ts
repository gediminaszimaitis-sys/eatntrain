export const MEAL_IDS = ['pusryciai', 'pietus', 'vakariene', 'uzkandziai'] as const;
export type MealId = (typeof MEAL_IDS)[number];

export function isMealId(value: unknown): value is MealId {
  return typeof value === 'string' && (MEAL_IDS as readonly string[]).includes(value);
}

/** Meal suggested by local hour of day. */
export function defaultMealForHour(hour: number): MealId {
  if (hour < 11) return 'pusryciai';
  if (hour < 16) return 'pietus';
  if (hour < 21) return 'vakariene';
  return 'uzkandziai';
}
