import type { Nullable } from './nutrition';

/** Values per 100 g. `null` = unknown (never 0). */
export type Per100 = {
  kcal: number;
  protein: Nullable;
  fat: Nullable;
  carbs: Nullable;
  fiber: Nullable;
  sugar: Nullable;
  satFat: Nullable;
  salt: Nullable;
};

export type EntryStatus = 'verified' | 'estimated' | 'unclear';
export type FoodSource = 'own' | 'usda' | 'off';
