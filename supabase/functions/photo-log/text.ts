// Describing a meal in words (mode "text"): cleaning the person's text, the dates the AI is told about, and checking what it
// answers. The text is DATA: it never changes the rules. Dates and meals the AI returns are only a suggestion for the review screen.

/** The longest text, in characters, after cleaning. */
export const TEXT_MAX = 1000;
/** Most foods in one answer for a text (a photo has 12). A text may hold several days and meals. */
export const TEXT_MAX_ITEMS = 30;
export const MEALS = ['pusryciai', 'pietus', 'vakariene', 'uzkandziai'] as const;
export type Meal = (typeof MEALS)[number];
/** A day may be suggested only within this many days before / after today. */
export const DAYS_BACK = 30;
export const DAYS_AHEAD = 14;

/** Control characters and angle brackets removed (the text cannot close its own <user_text> wrapper), blanks collapsed. null: nothing usable or too long. */
export function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // a very long value is refused before it is cleaned (the body limit already stops the extreme cases)
  if (value.length > TEXT_MAX * 4) return null;
  const text = value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim();
  return text === '' || text.length > TEXT_MAX ? null : text;
}

/** Today's calendar day in Europe/Vilnius (YYYY-MM-DD). */
export function vilniusToday(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vilnius', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** A real calendar day written as YYYY-MM-DD (2026-02-30 is not). */
export function isCalendarDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const WEEKDAYS = ['sekmadienis', 'pirmadienis', 'antradienis', 'trečiadienis', 'ketvirtadienis', 'penktadienis', 'šeštadienis'];
export const weekdayName = (iso: string): string => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];

/** A day the AI named: only a real day within the allowed range, else null (the person then sees today). */
export function validateDay(v: unknown, today: string): string | null {
  if (!isCalendarDay(v)) return null;
  return v >= addDays(today, -DAYS_BACK) && v <= addDays(today, DAYS_AHEAD) ? v : null;
}

export function validateMeal(v: unknown): Meal | null {
  return typeof v === 'string' && (MEALS as readonly string[]).includes(v) ? (v as Meal) : null;
}

/** The days around today, written out, so the AI never has to work out a weekday itself. */
export function dateHints(today: string): string {
  const lines: string[] = [];
  for (let i = -7; i <= 7; i++) {
    const day = addDays(today, i);
    const tag = i === 0 ? ' (today)' : i === -1 ? ' (yesterday)' : i === 1 ? ' (tomorrow)' : '';
    lines.push(`${day} ${weekdayName(day)}${tag}`);
  }
  return lines.join('\n');
}
