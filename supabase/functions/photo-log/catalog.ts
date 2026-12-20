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
};

/** The state of a food: from the written list (by USDA number), never guessed from the words of its name. */
export function foodState(food: Pick<CatalogFood, 'sourceId' | 'state'>): FoodState {
  return food.state ?? ((food.sourceId && FOOD_STATES[food.sourceId]) || 'unknown');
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
