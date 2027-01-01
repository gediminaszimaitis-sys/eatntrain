/** What the AI calls (photos, name translations) cost this month, from the person's own ai_usage rows. */
export type UsageRow = { status: string; cost_usd: number | string | null; /** 'translate' = a product name translation; missing / anything else counts as before (photos). */ kind?: string | null };

export type MonthUsage = {
  /** Photos that got an answer (everything that is not a translation, as before). */
  photos: number;
  /** Product names translated automatically (answered calls of kind 'translate'): their own count, not part of `photos`. */
  translations: number;
  /** Calls that failed (timeout, AI error): they are counted separately, and their cost (if any) is in the total. */
  failed: number;
  /** Everything that cost something, failed calls included, in US dollars. */
  costUsd: number;
  /** The part of the cost that belongs to failed calls. */
  failedCostUsd: number;
  /** Answered photos whose cost is not recorded: the total is then at least this much. */
  costUnknown: number;
};

const cost = (v: number | string | null): number | null => (v === null || v === undefined ? null : Number(v));

export function summarizeUsage(rows: readonly UsageRow[]): MonthUsage {
  const out: MonthUsage = { photos: 0, translations: 0, failed: 0, costUsd: 0, failedCostUsd: 0, costUnknown: 0 };
  for (const r of rows) {
    const c = cost(r.cost_usd);
    if (r.status === 'done') {
      if (r.kind === 'translate') out.translations += 1;
      else out.photos += 1;
      if (c === null) out.costUnknown += 1;
      else out.costUsd += c;
    } else if (r.status === 'failed') {
      out.failed += 1;
      if (c !== null && c > 0) {
        out.costUsd += c;
        out.failedCostUsd += c;
      }
    }
    // "reserved": a call that is still running (or that never finished); it has cost nothing yet
  }
  return out;
}

export const firstOfMonth = (isoDay: string): string => `${isoDay.slice(0, 7)}-01`;
