// Reads a volume written on a pack ("330 ml", "33 cl", "1,5 l", "6 x 330 ml") as millilitres. Used for the "whole pack" button.
// Self-contained on purpose: the Edge Function barcode-lookup keeps a byte-identical copy of this file (a test compares them).
// A multi-pack ("6 x 330 ml") means the size of ONE unit (330), never the sum (1980). Text that has no volume gives null.

export type Volume = {
  /** One unit, in millilitres (0.1 precision). */
  ml: number;
  /** How many units the text says the pack has ("6 x 330 ml" -> 6), or null for a single one. */
  count: number | null;
};

const MAX_ML = 20000;
const FACTOR: Record<string, number> = { ml: 1, cl: 10, dl: 100, l: 1000, ltr: 1000, litre: 1000, liter: 1000, litras: 1000 };
const UNIT = '(ml|cl|dl|ltr|litres?|liters?|litras|l)';
const NUM = '(\\d+(?:[.,]\\d+)?)';

const toMl = (value: string, unit: string): number | null => {
  const n = Number(value.replace(',', '.'));
  const key = unit.toLowerCase();
  const f = FACTOR[key] ?? FACTOR[key.replace(/s$/, '')];
  if (!Number.isFinite(n) || f === undefined) return null;
  const ml = Math.round(n * f * 10) / 10;
  return ml > 0 && ml <= MAX_ML ? ml : null;
};

export function parseVolume(text: unknown): Volume | null {
  if (typeof text !== 'string') return null;
  const t = text.toLowerCase().replace(/\u00d7/g, 'x').replace(/\s+/g, ' ');
  // "6 x 330 ml", "6x330ml", "6 * 330 ml"
  let m = new RegExp(`(?<![\\d.,])(\\d{1,3})\\s*[x*]\\s*${NUM}\\s*${UNIT}(?![a-z])`).exec(t);
  if (m) {
    const ml = toMl(m[2], m[3]);
    const count = Number(m[1]);
    return ml === null || count < 1 ? null : { ml, count: count === 1 ? null : count };
  }
  // "330 ml x 6"
  m = new RegExp(`${NUM}\\s*${UNIT}\\s*[x*]\\s*(\\d{1,3})(?![\\d.,])`).exec(t);
  if (m) {
    const ml = toMl(m[1], m[2]);
    const count = Number(m[3]);
    return ml === null || count < 1 ? null : { ml, count: count === 1 ? null : count };
  }
  // "330 ml", "0,5 l", "33cl"
  m = new RegExp(`(?<![\\d.,])${NUM}\\s*${UNIT}(?![a-z])`).exec(t);
  if (m) {
    const ml = toMl(m[1], m[2]);
    return ml === null ? null : { ml, count: null };
  }
  return null;
}

/** One pack or serving in ml, or null when the text says no volume. */
export const volumeMl = (text: unknown): number | null => parseVolume(text)?.ml ?? null;
