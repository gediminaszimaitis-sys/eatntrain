// Price of one translation, estimated from the tokens (a copy of the rule in photo-log/cost.ts: every function stays self-contained).
// Prices per 1 million tokens in US dollars, checked against the Anthropic price list on 2027-01-01.
export type Price = { input: number; output: number; checked: string };
export const PRICES: Record<string, Price> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, checked: '2027-01-01' },
};

/** Dollars, 6 decimals. Unknown model: null (the cost is then written as unknown, never as 0). */
export function costUsd(model: string, t: { input: number; output: number }): number | null {
  const p = PRICES[model];
  if (!p) return null;
  const usd = (t.input * p.input + t.output * p.output) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}
