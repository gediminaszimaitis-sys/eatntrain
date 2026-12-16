const NBSP = '\u00A0';
const MINUS = '\u2212';

/** Lithuanian number: decimal comma, thousands separated by a (non-breaking) space. */
export function formatNumber(value: number, maxDecimals = 0): string {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(Math.abs(value) * factor) / factor;
  const [intPart, frac] = rounded.toFixed(maxDecimals).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const trimmedFrac = frac ? frac.replace(/0+$/, '') : '';
  const sign = value < 0 && rounded !== 0 ? MINUS : '';
  return sign + grouped + (trimmedFrac ? ',' + trimmedFrac : '');
}

/** Same as formatNumber but always shows a sign for non-zero values (+0,4 / −1,2). */
export function formatSigned(value: number, maxDecimals = 0): string {
  const text = formatNumber(value, maxDecimals);
  return value > 0 && text !== '0' ? '+' + text : text;
}

export const withUnit = (value: number, unit: string, maxDecimals = 0): string =>
  `${formatNumber(value, maxDecimals)}${NBSP}${unit}`;

export const formatKcal = (v: number): string => withUnit(v, 'kcal');
export const formatGrams = (v: number, maxDecimals = 0): string => withUnit(v, 'g', maxDecimals);
export const formatMl = (v: number): string => withUnit(v, 'ml');
export const formatKg = (v: number, maxDecimals = 1): string => withUnit(v, 'kg', maxDecimals);

/** Parses user input such as "150", "150,5" or "1 250" (comma or dot). Returns null if invalid. */
export function parseDecimal(input: string): number | null {
  const cleaned = input.replace(/[\s\u00A0]/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}
