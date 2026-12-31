// TIK ESKIZAMS: išgalvoti duomenys. Tikri produktai ateis iš duomenų bazės (1.2 užduotis).
import type { EntryStatus, FoodSource, Per100 } from '@/domain/types';

export type MockFood = {
  id: string;
  name: string;
  kind: 'food' | 'recipe';
  source: FoodSource;
  status: EntryStatus;
  per100: Per100;
  /** Usual amount in grams, used by the "+" button. */
  usualGrams: number;
  portions: { label: string; grams: number }[];
};

const p = (
  kcal: number, protein: number | null, fat: number | null, carbs: number | null,
  fiber: number | null, sugar: number | null, satFat: number | null, salt: number | null,
): Per100 => ({ kcal, protein, fat, carbs, fiber, sugar, satFat, salt });

export const FOODS: MockFood[] = [
  { id: 'kiausinis-virtas', name: 'Kiaušinis virtas', kind: 'food', source: 'usda', status: 'verified', per100: p(155, 12.6, 10.6, 1.1, 0, 1.1, 3.3, 0.4), usualGrams: 120, portions: [{ label: 'kiaušinis 60 g', grams: 60 }] },
  { id: 'juoda-duona', name: 'Juoda duona', kind: 'food', source: 'own', status: 'verified', per100: p(230, 7, 2, 43, 7, 3, 0.4, 1.2), usualGrams: 60, portions: [{ label: 'riekė 30 g', grams: 30 }] },
  { id: 'varske-5', name: 'Varškė 5 %', kind: 'food', source: 'off', status: 'verified', per100: p(121, 17, 5, 3, null, 3, 3.1, 0.1), usualGrams: 200, portions: [{ label: 'pakelis 180 g', grams: 180 }] },
  { id: 'vistienos-krutinele', name: 'Vištienos krūtinėlė, kepta', kind: 'food', source: 'usda', status: 'verified', per100: p(165, 31, 3.6, 0, 0, 0, 1, 0.1), usualGrams: 150, portions: [{ label: 'krūtinėlė 150 g', grams: 150 }] },
  { id: 'ryziai-virti', name: 'Ryžiai, virti', kind: 'food', source: 'usda', status: 'verified', per100: p(130, 2.7, 0.3, 28, 0.4, 0.1, 0.1, null), usualGrams: 180, portions: [{ label: 'puodelis 160 g', grams: 160 }] },
  { id: 'obuolys', name: 'Obuolys', kind: 'food', source: 'usda', status: 'verified', per100: p(52, 0.3, 0.2, 11.4, 2.4, 10, 0, null), usualGrams: 180, portions: [{ label: 'vidutinis 180 g', grams: 180 }] },
  { id: 'aviju-dribsniai', name: 'Avižų dribsniai', kind: 'food', source: 'usda', status: 'verified', per100: p(372, 13, 7, 60, 10, 1, 1.3, null), usualGrams: 60, portions: [{ label: 'šaukštas 10 g', grams: 10 }] },
  { id: 'kefyras-25', name: 'Kefyras 2,5 %', kind: 'food', source: 'off', status: 'verified', per100: p(53, 3.4, 2.5, 4, null, 4, 1.6, 0.1), usualGrams: 250, portions: [{ label: 'stiklinė 250 g', grams: 250 }] },
  { id: 'lasisa-kepta', name: 'Lašiša, kepta', kind: 'food', source: 'usda', status: 'verified', per100: p(206, 22, 12, 0, 0, 0, 2.5, 0.1), usualGrams: 150, portions: [{ label: 'gabalas 150 g', grams: 150 }] },
  { id: 'bananas', name: 'Bananas', kind: 'food', source: 'usda', status: 'verified', per100: p(89, 1.1, 0.3, 23, 2.6, 12, 0.1, null), usualGrams: 120, portions: [{ label: 'vidutinis 120 g', grams: 120 }] },
  { id: 'rieshutu-sviestas', name: 'Riešutų sviestas', kind: 'food', source: 'own', status: 'estimated', per100: p(598, 25, 50, 18, 6, 9, 10, 0.5), usualGrams: 20, portions: [{ label: 'šaukštas 16 g', grams: 16 }] },
  { id: 'mano-barsciai', name: 'Mano barščiai', kind: 'recipe', source: 'own', status: 'estimated', per100: p(45, 2, 1.5, 6, 1.5, 3, 0.5, 0.5), usualGrams: 300, portions: [{ label: 'porcija 300 g', grams: 300 }] },
  { id: 'cepelinai', name: 'Cepelinai su mėsa', kind: 'food', source: 'own', status: 'unclear', per100: p(190, 6, null, 26, null, null, null, null), usualGrams: 300, portions: [{ label: 'vienas 150 g', grams: 150 }] },
];

export const getFood = (id: string): MockFood | undefined => FOODS.find((f) => f.id === id);

/** Frequent and recent lists are fixed orderings of the same fictional foods. */
export const FREQUENT_IDS = ['kiausinis-virtas', 'juoda-duona', 'varske-5', 'vistienos-krutinele', 'obuolys', 'kefyras-25', 'aviju-dribsniai'];
export const RECENT_IDS = ['mano-barsciai', 'cepelinai', 'rieshutu-sviestas', 'lasisa-kepta', 'bananas', 'ryziai-virti'];
