// (Plain TypeScript without enums or constructor shortcuts, like the other data files.)
import { classifyFailure } from './diary.ts';
import { summarizeUsage, type MonthUsage, type UsageRow } from '../domain/ai-usage.ts';

export type UsageErrorKind = 'offline' | 'auth' | 'failed';
export class UsageError extends Error {
  kind: UsageErrorKind;
  constructor(kind: UsageErrorKind) {
    super(kind);
    this.name = 'UsageError';
    this.kind = kind;
  }
}

export type UsageApi = {
  /** This month's photos and cost, from the person's own rows (row level security shows no one else's). `month` is its first day. */
  month(month: string): Promise<MonthUsage>;
};

type Reply = { data: unknown; error: { message?: string; code?: string } | null; status?: number };
export type UsageClient = {
  from(table: 'ai_usage'): { select(columns: string): { eq(column: string, value: string): { retry(enabled: boolean): PromiseLike<Reply> } } };
};

export function createUsageApi(client: UsageClient): UsageApi {
  return {
    async month(month) {
      let r: Reply;
      try {
        r = await client.from('ai_usage').select('status, cost_usd, kind').eq('month_start', month).retry(false);
      } catch (e) {
        throw new UsageError((typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError ? 'offline' : 'failed');
      }
      if (r.error) {
        const kind = classifyFailure(r.error, r.status);
        throw new UsageError(kind === 'conflict' ? 'failed' : kind);
      }
      return summarizeUsage((r.data ?? []) as UsageRow[]);
    },
  };
}
