const NBSP = '\u00A0';
/** Between the thousands: a narrow no-break space (U+202F), so the big mono numbers read "2 350", not "2  350". The unit joiner stays a normal NBSP. */
export const THOUSANDS = '\u202F';
const MINUS = '\u2212';

/** Lithuanian number: decimal comma, thousands separated by a narrow no-break space. */
export function formatNumber(value: number, maxDecimals = 0): string {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(Math.abs(value) * factor) / factor;
  const [intPart, frac] = rounded.toFixed(maxDecimals).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS);
  const trimmedFrac = frac ? frac.replace(/0+$/, '') : '';
  const sign = value < 0 && rounded !== 0 ? MINUS : '';
  return sign + grouped + (trimmedFrac ? ',' + trimmedFrac : '');
}

/**
 * An amount for display, rounded only here. `null` = unknown (the caller shows the "unknown" text, never 0).
 * A real 0 is "0". A positive amount that would round to 0 is "<0,01" (with 2 decimals), never a plain 0.
 */
export function formatAmount(value: number | null, maxDecimals = 2): string | null {
  if (value === null) return null;
  if (value === 0) return '0';
  const shown = formatNumber(value, maxDecimals);
  if (value > 0 && shown === '0') return `<${formatNumber(10 ** -maxDecimals, maxDecimals)}`;
  return shown;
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

/** Parses user input such as "150", "150,5" or "1 250" (comma or dot; any of the spaces: plain, U+00A0, U+202F, U+2009). Returns null if invalid. */
export function parseDecimal(input: string): number | null {
  const cleaned = input.replace(/[\s\u00A0\u202F\u2009]/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}
