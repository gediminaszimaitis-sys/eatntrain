// "Aprašyti tekstu": a meal written in words. The AI gives products and grams, and may suggest a day and a meal; both are only
// suggestions on the review screen. This file groups the review lines by day and meal and plans one log_meal per group.
// No React and no Supabase here.
import { addDays, isIsoDate } from './dates';
import { isMealId, type MealId } from './meals';
import { adoptDishes, linesFromResponse, parsePhotoResponse, activeLines, isLocked, rekey, type Ids, type Line, type PhotoResponse } from './photo';

/** The longest text the person may send (the function checks the same limit). */
export const TEXT_MAX = 1000;
/** A suggested day is accepted from this many days before to this many days after today (the function checks the same). */
export const DAYS_BACK = 30;
export const DAYS_AHEAD = 14;

export type TextSuggestion = { day: string | null; meal: MealId | null };
export type TextResponse = PhotoResponse & { today: string; suggestions: Record<string, TextSuggestion> };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The text a person typed, as it is sent: blanks collapsed, nothing usable = null. */
export function cleanText(input: string): string | null {
  const t = input.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return t === '' || t.length > TEXT_MAX ? null : t;
}

/** A day the function suggested: only a real day near today, else null (the person then sees the day that was open). */
export function suggestedDay(v: unknown, today: string): string | null {
  if (typeof v !== 'string' || !isIsoDate(v)) return null;
  return v >= addDays(today, -DAYS_BACK) && v <= addDays(today, DAYS_AHEAD) ? v : null;
}

/** The function's answer for a text, checked again: the base is the photo answer, plus a day and a meal per item (null when unclear). */
export function parseTextResponse(raw: unknown): TextResponse | null {
  const base = parsePhotoResponse(raw);
  if (!base || !isObj(raw) || raw.mode !== 'text') return null;
  const today = typeof raw.today === 'string' && isIsoDate(raw.today) ? raw.today : null;
  if (!today) return null;
  const suggestions: Record<string, TextSuggestion> = {};
  for (const it of raw.items as unknown[]) {
    if (!isObj(it) || typeof it.key !== 'string') continue;
    suggestions[it.key] = { day: suggestedDay(it.day, today), meal: isMealId(it.meal) ? it.meal : null };
  }
  return { ...base, today, suggestions };
}

/** A review line with the AI's suggested day and meal (null = the text did not say). */
export type TextLine = Line & { day: string | null; meal: MealId | null };

export function linesFromTextResponse(resp: TextResponse, newId: Ids): TextLine[] {
  const ids = new Map<string, string>();
  return linesFromResponse(resp, newId).map((l) => {
    const day = resp.suggestions[l.key]?.day ?? null;
    const meal = resp.suggestions[l.key]?.meal ?? null;
    // the same dish on another day or meal is another dish
    const dishKey = l.dishKey ? `${l.dishKey}|${groupKey(day, meal)}` : null;
    if (dishKey && !ids.has(dishKey)) ids.set(dishKey, newId());
    return { ...l, day, meal, dishKey, dishId: dishKey ? ids.get(dishKey)! : null };
  });
}

/** A day and a meal of a group: what the person sees and what is logged. */
export type Choice = { day: string; meal: MealId };
export type Defaults = Choice;

/** The group a line starts in: the day and meal from the text, "-" where the text did not say. */
export const groupKey = (day: string | null, meal: MealId | null): string => `${day ?? '-'}|${meal ?? '-'}`;
export const lineGroupKey = (l: Pick<TextLine, 'day' | 'meal'>): string => groupKey(l.day, l.meal);

export type Group = { key: string; day: string | null; meal: MealId | null; lines: TextLine[] };

/** Lines that are still shown (not removed), in groups, in the order of the text. */
export function groupLines(lines: TextLine[]): Group[] {
  const groups: Group[] = [];
  for (const l of lines) {
    if (l.removed) continue;
    const key = lineGroupKey(l);
    const g = groups.find((x) => x.key === key);
    if (g) g.lines.push(l);
    else groups.push({ key, day: l.day, meal: l.meal, lines: [l] });
  }
  return groups;
}

/** What a group is logged as: the person's change, else the AI's suggestion, else the day and meal that were open. */
export const choiceOf = (g: Pick<Group, 'key' | 'day' | 'meal'>, overrides: Record<string, Partial<Choice>>, defaults: Defaults): Choice => ({
  day: overrides[g.key]?.day ?? g.day ?? defaults.day,
  meal: overrides[g.key]?.meal ?? g.meal ?? defaults.meal,
});

export type Planned = { key: string; day: string; meal: MealId; lines: TextLine[] };

/**
 * One log_meal per day and meal. Two groups that ended on the same day and meal (after a change) are one. Lines that were
 * already logged are left out (a retry after a half-done log must not write them twice).
 */
export function planLogs(lines: TextLine[], overrides: Record<string, Partial<Choice>>, defaults: Defaults, logged: ReadonlySet<string> = new Set()): Planned[] {
  const out: Planned[] = [];
  for (const g of groupLines(lines)) {
    const { day, meal } = choiceOf(g, overrides, defaults);
    const mine = activeLines(g.lines).filter((l) => !logged.has(l.clientId)) as TextLine[];
    if (mine.length === 0) continue;
    const key = `${day}|${meal}`;
    const hit = out.find((p) => p.key === key);
    if (hit) hit.lines.push(...mine);
    else out.push({ key, day, meal, lines: mine });
  }
  return out;
}

/** Lines that are not a product yet and only have the AI's guess (shown as "Neaišku"): the label button is offered for them. */
export const estimateOnly = (l: Line): boolean => l.foodId === null && l.match === 'none';

/**
 * The review after a refinement of a text: lines the person changed, and every line of a group whose day or meal the person changed,
 * stay as they are; the others are replaced by the new answer. A new line whose group is a changed one joins it (the person's day and meal win).
 */
export function mergeRefinedText(lines: TextLine[], overrides: Record<string, Partial<Choice>>, resp: TextResponse, newId: Ids, prefix: string): TextLine[] {
  const forced = (l: TextLine) => overrides[lineGroupKey(l)] !== undefined;
  const kept = lines.filter((l) => isLocked(l, forced(l)));
  return [...kept, ...adoptDishes(kept, linesFromTextResponse(rekey(resp, prefix), newId))];
}

/** The lines of a text for the function: the day and meal are what the person sees now (their change, else the AI's suggestion). */
export const textPlace = (overrides: Record<string, Partial<Choice>>) => (l: Line) => {
  const t = l as TextLine;
  const o = overrides[lineGroupKey(t)];
  return { day: o?.day ?? t.day ?? null, meal: o?.meal ?? t.meal ?? null };
};
