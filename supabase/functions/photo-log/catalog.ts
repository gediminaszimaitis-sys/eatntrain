// The list of foods the AI may choose from. The AI sees only a short number, the name and the state of preparation;
// the real id of a food is looked up by the SERVER from the number. The AI never sees (and cannot invent) an id.

import { FOOD_STATES, type FoodState } from './food-states.ts';

export type { FoodState };
export type CatalogFood = {
  id: string;
  name: string;
  nameEn: string | null;
  sourceId?: string | null;
  /** One of the caller's OWN foods (not a USDA food). Its id is a foods.id, not a reference_foods.id. */
  own?: boolean;
  /** Own foods have no USDA number: their state comes from the person's own "dry / prepared" choice. */
  state?: FoodState;
  /** What its values are per: 100 g (default) or 100 ml. A drink in ml is offered only to an app that said it can handle ml. */
  basis?: 'g' | 'ml';
  /** reference_foods.prep (how the food was prepared). Absent (null / undefined) when the column is not there or empty: then food-states.ts decides. */
  prep?: string | null;
};

/** prep column -> state shown to the AI. Everything not listed (unknown, processed, cured) is "unknown" (nenurodyta). */
export const PREP_STATE: Record<string, FoodState> = {
  raw: 'raw', dry: 'raw',
  boiled: 'cooked', stewed: 'cooked', baked: 'cooked', grilled: 'cooked', pan_fried: 'cooked', deep_fried: 'cooked', breaded_fried: 'cooked',
  asis: 'asis',
};
/** prep values that mean the food itself is fried in fat / breaded (what the frying guard looks for). */
export const FRIED_PREPS: readonly string[] = ['deep_fried', 'breaded_fried'];

/** The state of a food: from the prep column when the food has one; else (own state, or no prep) from the written list by USDA number. Never guessed from the words of a name. */
export function foodState(food: Pick<CatalogFood, 'sourceId' | 'state'> & { prep?: string | null }): FoodState {
  if (food.state) return food.state;
  if (food.prep) return PREP_STATE[food.prep] ?? 'unknown';
  return ((food.sourceId && FOOD_STATES[food.sourceId]) || 'unknown');
}

export const stateLabel = (s: FoodState): string =>
  s === 'raw' ? 'žalias / sausas' : s === 'cooked' ? 'paruoštas / virtas' : s === 'asis' ? 'valgomas žalias' : 'nenurodyta';

export type Catalog = {
  /** Text for the AI: one line per food, "number | name | state". */
  text: string;
  size: number;
  byNumber: (n: number) => CatalogFood | null;
};

/** Numbers 1..N in a fixed order (by name, then id), so the same list gives the same numbers every time. */
export function buildCatalog(foods: CatalogFood[]): Catalog {
  const sorted = [...foods].sort((a, b) => a.name.localeCompare(b.name, 'lt') || a.id.localeCompare(b.id));
  const lines = sorted.map((f, i) => `${i + 1} | ${f.name} | ${stateLabel(foodState(f))}${f.own ? ' | mano' : ''}`);
  return {
    text: lines.join('\n'),
    size: sorted.length,
    byNumber: (n) => (Number.isInteger(n) && n >= 1 && n <= sorted.length ? sorted[n - 1] : null),
  };
}
