// Price of one AI call, estimated from the tokens. Prices are per 1 million tokens, in US dollars, kept HERE (one place)
// and written down with the date they were checked. Cache reads are 10% of the input price.
export type Price = { input: number; output: number; checked: string };
export const PRICES: Record<string, Price> = {
  'claude-sonnet-5-5': { input: 2, output: 10, checked: '2026-11-03' },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, checked: '2026-11-03' },
  'claude-opus-5-5': { input: 4, output: 20, checked: '2026-11-03' },
};

export type Tokens = { input: number; output: number; cacheRead?: number; cacheWrite?: number };

/** Dollars, 6 decimals. Unknown model: null (the cost is then written as unknown, never as 0). */
export function costUsd(model: string, t: Tokens): number | null {
  const p = PRICES[model];
  if (!p) return null;
  const usd = (t.input * p.input + (t.cacheRead ?? 0) * p.input * 0.1 + (t.cacheWrite ?? 0) * p.input * 1.25 + t.output * p.output) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}
