// R2 2d-2: in Diena the parts of one prepared dish (entries that share dish_id and dish_name, same day and meal) are shown as ONE row.
// The row only adds up what the parts already store; nothing is calculated from products here. Unknown stays null: a part without
// a value is not counted as 0 and the row says how many parts know it. No React and no Supabase here.
import type { DiaryEntry } from './diary';
import { worstStatus } from './dish';
import { sumKnown, type KnownSum } from './nutrition';

export type DayDish = {
  kind: 'dish';
  /** dish id + day + meal: one row per this key. */
  key: string;
  dishId: string;
  name: string;
  localDate: string;
  meal: DiaryEntry['meal'];
  entries: DiaryEntry[];
  totals: DayDishTotals;
};
export type DayItem = { kind: 'entry'; entry: DiaryEntry } | DayDish;

export type DayDishTotals = {
  /** Sum of the parts counted in grams; a part in ml is never added to the grams. */
  grams: KnownSum;
  /** The ml of the parts that are drinks; null when there are none. */
  ml: number | null;
  kcal: KnownSum;
  protein: KnownSum;
  fat: KnownSum;
  carbs: KnownSum;
  /** The weakest tag of the parts. */
  status: DiaryEntry['confidence'];
  parts: number;
};

export const dishKeyOf = (e: Pick<DiaryEntry, 'dishId' | 'localDate' | 'meal'>): string => `${e.dishId}|${e.localDate}|${e.meal}`;

export function dishTotalsOf(entries: DiaryEntry[]): DayDishTotals {
  const food = entries.filter((e) => e.basis !== 'ml');
  const drinks = entries.filter((e) => e.basis === 'ml');
  return {
    grams: sumKnown(food.map((e) => e.grams)),
    ml: drinks.length === 0 ? null : drinks.reduce((a, e) => a + (e.ml ?? 0), 0),
    kcal: sumKnown(entries.map((e) => e.kcal)),
    protein: sumKnown(entries.map((e) => e.protein)),
    fat: sumKnown(entries.map((e) => e.fat)),
    carbs: sumKnown(entries.map((e) => e.carbs)),
    status: worstStatus(entries.map((e) => e.confidence)),
    parts: entries.length,
  };
}

/**
 * The entries of a day (or one meal) in the same order, the parts of a dish together at the place of the first part. A "dish"
 * with a single part left (the others were deleted or moved to another meal or day) is shown as a plain entry.
 */
export function dayItems(entries: DiaryEntry[]): DayItem[] {
  const count = new Map<string, number>();
  for (const e of entries) if (e.dishId && e.dishName) count.set(dishKeyOf(e), (count.get(dishKeyOf(e)) ?? 0) + 1);
  const out: DayItem[] = [];
  for (const e of entries) {
    const key = dishKeyOf(e);
    if (!e.dishId || !e.dishName || (count.get(key) ?? 0) < 2) {
      out.push({ kind: 'entry', entry: e });
      continue;
    }
    const hit = out.find((i): i is DayDish => i.kind === 'dish' && i.key === key);
    if (hit) hit.entries.push(e);
    else out.push({ kind: 'dish', key, dishId: e.dishId, name: e.dishName, localDate: e.localDate, meal: e.meal, entries: [e], totals: dishTotalsOf([e]) });
  }
  for (const i of out) if (i.kind === 'dish') i.totals = dishTotalsOf(i.entries);
  return out;
}
