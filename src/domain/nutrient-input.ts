// Turns what a person typed (or what an import file contains) into a value for the database.
// The database cannot tell "unknown" from 0 by itself, so this is the one place that decides:
//   empty / missing  -> null  (unknown)
//   0, "0", "0,0"    -> 0     (a real zero)
//   negative, text, NaN, too large, or too small to keep (0,0004 with 3 decimals) -> an error, never silently null or 0
// Self-contained on purpose (no imports): the database test in supabase/tests runs this file directly with Node.

export type ParsedNutrient =
  | { ok: true; value: number | null }
  | { ok: false; reason: 'not-a-number' | 'negative' | 'too-large' | 'too-small' };

export type ParseOptions = {
  /** Largest allowed value (default 100000). */
  max?: number;
  /**
   * Decimals kept. Default 3, like the values per 100 g in the database (kcal per 100 g: pass 1; a whole-portion
   * value: up to 6). A positive value too small for them is an error ('too-small'), never a silent 0.
   */
  decimals?: number;
};

/** Rounds the decimal number as it is written (650.555 -> 650.56), not as the binary float behind it. */
function roundHalfUp(n: number, decimals: number): number {
  const text = String(n);
  if (text.includes('e')) return Math.round(n * 10 ** decimals) / 10 ** decimals;
  return Number(`${Math.round(Number(`${text}e${decimals}`))}e-${decimals}`);
}

export function parseNutrientInput(raw: unknown, options: ParseOptions = {}): ParsedNutrient {
  const max = options.max ?? 100000;
  const decimals = options.decimals ?? 3;

  if (raw === null || raw === undefined) return { ok: true, value: null };

  let n: number;
  if (typeof raw === 'number') {
    n = raw;
  } else if (typeof raw === 'string') {
    // spaces (also non-breaking) are thousands separators or padding; a comma is a decimal comma
    const text = raw.replace(/[\s\u00a0]/g, '').replace(',', '.');
    if (text === '') return { ok: true, value: null };
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) return { ok: false, reason: 'not-a-number' };
    n = Number(text);
  } else {
    return { ok: false, reason: 'not-a-number' };
  }

  if (!Number.isFinite(n)) return { ok: false, reason: 'not-a-number' };
  if (n < 0) return { ok: false, reason: 'negative' };
  if (n > max) return { ok: false, reason: 'too-large' };

  const rounded = roundHalfUp(n, decimals);
  if (n > 0 && rounded === 0) return { ok: false, reason: 'too-small' };
  return { ok: true, value: rounded === 0 ? 0 : rounded };
}

/** Same rules for a value read from an import file (Open Food Facts, USDA, a spreadsheet): missing -> null. */
export const importNutrient = parseNutrientInput;
