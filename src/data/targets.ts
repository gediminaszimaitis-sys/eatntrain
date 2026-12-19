// (Plain TypeScript without enums or constructor shortcuts, so the database test can run this file as it is.)
import { classifyFailure } from './diary.ts';
import { toTarget, TARGET_COLUMNS, type Target, type TargetInput, type TargetRow } from '../domain/targets.ts';

export type TargetsErrorKind = 'offline' | 'auth' | 'failed';
export class TargetsError extends Error {
  kind: TargetsErrorKind;
  constructor(kind: TargetsErrorKind) {
    super(kind);
    this.name = 'TargetsError';
    this.kind = kind;
  }
}

export type TargetsApi = {
  /** The target that applies on this day: the latest one that started on or before it. null when none was ever set. */
  forDay(day: string): Promise<Target | null>;
  /**
   * Sets kcal and protein from `today` on. Earlier days keep the target they had. Fat, carbs and water are carried over from
   * the target that applied until now. The same day twice (also two taps at once) updates the same row: never an error.
   */
  save(input: TargetInput, today: string): Promise<Target>;
};

type Reply<T> = { data: T | null; error: { message?: string; code?: string } | null; status?: number };
type Query = PromiseLike<Reply<unknown>> & {
  eq(column: string, value: string): Query;
  lte(column: string, value: string): Query;
  order(column: string, options?: { ascending: boolean }): Query;
  limit(count: number): Query;
  retry(enabled: boolean): Query;
  select(columns?: string): Query;
};
/** The small part of the Supabase client used here; tests give a fake one. */
export type TargetsClient = {
  from(table: 'targets'): {
    select(columns: string): Query;
    insert(values: Record<string, unknown>): Query;
    update(values: Record<string, unknown>): Query;
  };
};

const UNIQUE_VIOLATION = '23505';

export function createTargetsApi(client: TargetsClient, getUserId: () => Promise<string | null>): TargetsApi {
  async function run(q: () => Query): Promise<Reply<unknown>> {
    try {
      return await q();
    } catch (e) {
      throw new TargetsError((typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError ? 'offline' : 'failed');
    }
  }
  const fail = (r: Reply<unknown>): never => {
    const kind = classifyFailure(r.error ?? {}, r.status);
    throw new TargetsError(kind === 'conflict' ? 'failed' : kind);
  };

  async function forDay(day: string): Promise<Target | null> {
    const r = await run(() => client.from('targets').select(TARGET_COLUMNS).lte('valid_from', day).order('valid_from', { ascending: false }).limit(1).retry(false));
    if (r.error) return fail(r);
    const rows = (r.data ?? []) as TargetRow[];
    return rows[0] ? toTarget(rows[0]) : null;
  }

  async function update(id: string, input: TargetInput): Promise<Target> {
    const r = await run(() => client.from('targets').update({ kcal: input.kcal, protein_g: input.proteinG, reason: 'ranka' }).eq('id', id).select(TARGET_COLUMNS));
    if (r.error) return fail(r);
    const rows = (r.data ?? []) as TargetRow[];
    if (!rows[0]) throw new TargetsError('failed'); // nothing was updated (the row is not there or not ours)
    return toTarget(rows[0]);
  }

  return {
    forDay,
    async save(input, today) {
      const current = await forDay(today);
      if (current && current.validFrom === today) return update(current.id, input);
      const userId = await getUserId();
      if (!userId) throw new TargetsError('auth');
      const r = await run(() =>
        client.from('targets').insert({
          user_id: userId, valid_from: today, kcal: input.kcal, protein_g: input.proteinG,
          fat_g: current?.fatG ?? null, carbs_g: current?.carbsG ?? null, water_ml: current?.waterMl ?? null, reason: 'ranka',
        }).select(TARGET_COLUMNS),
      );
      if (r.error?.code === UNIQUE_VIOLATION) {
        // a second tap (or another tab) made today's row a moment ago: change that one
        const now = await forDay(today);
        if (now && now.validFrom === today) return update(now.id, input);
      }
      if (r.error) return fail(r);
      const rows = (r.data ?? []) as TargetRow[];
      if (!rows[0]) throw new TargetsError('failed');
      return toTarget(rows[0]);
    },
  };
}
