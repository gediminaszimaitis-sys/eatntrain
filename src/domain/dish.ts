// R2 2d: a prepared dish ("Cezario salotos su vištiena") is a few review lines that belong together. Its card shows the sums of its
// parts and nothing else: every value still comes from the product table per part. No React and no Supabase here.
// Unknown stays unknown: a part without a known value is NOT counted as 0, and the card says how many parts know it.
import { sumKnown, type KnownSum } from './nutrition';
import { activeLines, lineAmount, lineGrams, lineMl, lineValues, type EntryStatus, type Line } from './photo';
import type { ReferenceFood } from './reference-food';

/** What the review shows for a list of lines: a whole dish (its lines are shown under its card) or a single line. */
export type Block<L extends Line = Line> = { kind: 'dish'; key: string; name: string; lines: L[] } | { kind: 'line'; line: L };

/** The lines in order; the lines of one dish come together at the place of its first line. A "dish" of one shown line is a plain line. */
export function blocks<L extends Line>(lines: L[]): Block<L>[] {
  const count = new Map<string, number>();
  for (const l of lines) if (l.dishKey) count.set(l.dishKey, (count.get(l.dishKey) ?? 0) + 1);
  const out: Block<L>[] = [];
  for (const l of lines) {
    if (!l.dishKey || (count.get(l.dishKey) ?? 0) < 2) {
      out.push({ kind: 'line', line: l });
      continue;
    }
    const hit = out.find((b): b is Extract<Block<L>, { kind: 'dish' }> => b.kind === 'dish' && b.key === l.dishKey);
    if (hit) hit.lines.push(l);
    else out.push({ kind: 'dish', key: l.dishKey, name: l.dishName ?? '', lines: [l] });
  }
  return out;
}

export type DishTotals = {
  /** Sum of the parts counted in grams (a part in ml is not counted as grams). */
  grams: KnownSum;
  /** The parts in ml (drinks): their ml, never added to the grams. null when there are none. */
  ml: number | null;
  kcal: KnownSum;
  protein: KnownSum;
  fat: KnownSum;
  carbs: KnownSum;
  /** The worst tag among the parts: "Neaišku" < "Įvertinta" < "Patikrinta". */
  status: EntryStatus;
  parts: number;
};

const ORDER: EntryStatus[] = ['unclear', 'estimated', 'verified'];
/** The weakest of the tags (an empty list is "Neaišku": nothing is known). */
export const worstStatus = (statuses: EntryStatus[]): EntryStatus => statuses.reduce<EntryStatus>((w, s) => (ORDER.indexOf(s) < ORDER.indexOf(w) ? s : w), statuses.length === 0 ? 'unclear' : 'verified');

/**
 * The card of a dish: sums of its parts that are logged (active lines). `statusOf` gives the tag of a part as the review shows it
 * (an own product's cap included).
 */
export function dishTotals(lines: Line[], foods: Record<string, ReferenceFood | undefined>, statusOf: (l: Line) => EntryStatus): DishTotals {
  const parts = activeLines(lines);
  const vals = parts.map((l) => lineValues(l, l.foodId ? (foods[l.foodId] ?? null) : null));
  const mls = parts.map(lineMl).filter((m): m is number => m !== null);
  return {
    grams: sumKnown(parts.filter((l) => l.foodUnit !== 'ml').map(lineGrams)),
    ml: parts.some((l) => l.foodUnit === 'ml') ? mls.reduce((a, b) => a + b, 0) : null,
    kcal: sumKnown(vals.map((v) => v.kcal)),
    protein: sumKnown(vals.map((v) => v.protein)),
    fat: sumKnown(vals.map((v) => v.fat)),
    carbs: sumKnown(vals.map((v) => v.carbs)),
    status: worstStatus(parts.map(statusOf)),
    parts: parts.length,
  };
}

/** The dish part of a log_meal item: the same dish id and name on every part (never for a dish with a single part left). */
export type DishMark = { dishId: string; dishName: string };

/** For the lines that are logged together: which line goes with which dish. A dish needs two parts in this very log (else its parts are plain foods). */
export function dishMarks(lines: Line[]): Map<string, DishMark> {
  const byKey = new Map<string, Line[]>();
  for (const l of activeLines(lines)) if (l.dishKey && l.dishId && l.dishName?.trim()) byKey.set(l.dishKey, [...(byKey.get(l.dishKey) ?? []), l]);
  const out = new Map<string, DishMark>();
  for (const parts of byKey.values()) {
    if (parts.length < 2) continue;
    // the name is the one the person sees on the card (the first part carries it; renaming changes all parts)
    for (const p of parts) out.set(p.clientId, { dishId: parts[0].dishId as string, dishName: (parts[0].dishName as string).trim() });
  }
  return out;
}

/** Renames a dish: every part of it (the card edits the name once). A blank name changes nothing here (the card shows the error). */
export const renameDish = <L extends Line>(lines: L[], dishKey: string, name: string): L[] => lines.map((l) => (l.dishKey === dishKey ? { ...l, dishName: name } : l));

/** The longest dish name the person may type (the database limit is checked by log_meal as dish_name_invalid). */
export const DISH_NAME_LIMIT = 60;
export const validDishName = (name: string): boolean => name.trim() !== '' && name.trim().length <= DISH_NAME_LIMIT;

/** A part's amount in its own unit, for a part of a dish (null = not typed yet). */
export const partAmount = lineAmount;

/** Every dish that will be logged has a usable name (the card shows the error; "Pridėti" waits). */
export const dishNamesOk = (lines: Line[]): boolean => blocks(activeLines(lines)).every((b) => b.kind === 'line' || validDishName(b.name));
