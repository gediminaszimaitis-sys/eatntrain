// The list of foods the AI may choose from. The AI sees only a short number, the name and the state of preparation;
// the real id of a food is looked up by the SERVER from the number. The AI never sees (and cannot invent) an id.

export type CatalogFood = { id: string; name: string; nameEn: string | null };
export type FoodState = 'raw' | 'cooked' | 'unknown';

const RAW_WORDS = /\b(raw|uncooked|dry|dried|dehydrated|fresh)\b/i;
const COOKED_WORDS = /\b(cooked|boiled|baked|roasted|fried|grilled|steamed|stewed|braised|broiled|toasted|pan-fried)\b/i;
const RAW_LT = /\b(žalias|žalia|žali|sausas|sausa|nevirtas|neišvirta)\b/i;
const COOKED_LT = /\b(virtas|virta|virti|kepta|keptas|kepti|troškinta|troškintas|ant grotelių|džiovinta duona)\b/i;

/** Raw / dry, cooked, or unknown: from the English source name first, then the Lithuanian name. */
export function foodState(food: Pick<CatalogFood, 'name' | 'nameEn'>): FoodState {
  const en = food.nameEn ?? '';
  if (COOKED_WORDS.test(en)) return 'cooked';
  if (RAW_WORDS.test(en)) return 'raw';
  if (COOKED_LT.test(food.name)) return 'cooked';
  if (RAW_LT.test(food.name)) return 'raw';
  return 'unknown';
}

export const stateLabel = (s: FoodState): string => (s === 'raw' ? 'žalias / sausas' : s === 'cooked' ? 'paruoštas / virtas' : 'nenurodyta');

export type Catalog = {
  /** Text for the AI: one line per food, "number | name | state". */
  text: string;
  size: number;
  byNumber: (n: number) => CatalogFood | null;
};

/** Numbers 1..N in a fixed order (by name, then id), so the same list gives the same numbers every time. */
export function buildCatalog(foods: CatalogFood[]): Catalog {
  const sorted = [...foods].sort((a, b) => a.name.localeCompare(b.name, 'lt') || a.id.localeCompare(b.id));
  const lines = sorted.map((f, i) => `${i + 1} | ${f.name} | ${stateLabel(foodState(f))}`);
  return {
    text: lines.join('\n'),
    size: sorted.length,
    byNumber: (n) => (Number.isInteger(n) && n >= 1 && n <= sorted.length ? sorted[n - 1] : null),
  };
}
