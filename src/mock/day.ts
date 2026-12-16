// TIK ESKIZAMS: išgalvoti dienos duomenys.
import type { MealId } from '@/domain/meals';
import { scalePer100g, sumKnown, type Nullable } from '@/domain/nutrition';
import type { EntryStatus, Per100 } from '@/domain/types';
import { getFood } from './foods';

export type MockEntry = { id: string; meal: MealId; foodId: string; grams: number; status: EntryStatus };

export const TARGETS = { kcal: 2300, protein: 150, fat: 75, carbs: 250, waterMl: 2000 } as const;

let counter = 0;
export const newEntryId = () => `e${++counter}`;

const e = (meal: MealId, foodId: string, grams: number, status?: EntryStatus): MockEntry => ({
  id: newEntryId(),
  meal,
  foodId,
  grams,
  status: status ?? getFood(foodId)!.status,
});

export const todayEntries = (): MockEntry[] => [
  e('pusryciai', 'aviju-dribsniai', 60),
  e('pusryciai', 'bananas', 120),
  e('pusryciai', 'kefyras-25', 250),
  e('pietus', 'vistienos-krutinele', 150),
  e('pietus', 'ryziai-virti', 180),
  e('pietus', 'mano-barsciai', 300),
  e('uzkandziai', 'obuolys', 180),
  e('uzkandziai', 'rieshutu-sviestas', 20),
];

export const yesterdayEntries = (): MockEntry[] => [
  e('pusryciai', 'kiausinis-virtas', 120),
  e('pusryciai', 'juoda-duona', 60),
  e('pietus', 'cepelinai', 300, 'unclear'),
  e('vakariene', 'lasisa-kepta', 150),
  e('vakariene', 'ryziai-virti', 160),
  e('vakariene', 'varske-5', 200),
];

export function entryValue(entry: MockEntry, key: keyof Per100): Nullable {
  return scalePer100g(getFood(entry.foodId)!.per100[key], entry.grams);
}

export const entryKcal = (entry: MockEntry): number => entryValue(entry, 'kcal') ?? 0;

export function dayTotals(entries: readonly MockEntry[]) {
  const sum = (key: keyof Per100) => sumKnown(entries.map((x) => entryValue(x, key)));
  return {
    kcal: sum('kcal').sum ?? 0,
    protein: sum('protein').sum ?? 0,
    fat: sum('fat').sum ?? 0,
    carbs: sum('carbs').sum ?? 0,
    /** How much of each macro's data is known (unknown values are not counted as 0). */
    fatKnown: sum('fat'),
    carbsKnown: sum('carbs'),
    fiber: sum('fiber'),
    sugar: sum('sugar'),
    satFat: sum('satFat'),
    salt: sum('salt'),
    unverifiedKcal: entries.filter((x) => x.status !== 'verified').reduce((a, x) => a + entryKcal(x), 0),
  };
}
