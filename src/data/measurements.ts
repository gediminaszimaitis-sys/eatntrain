// G3: water and weight records. Reads the person's own rows (row level security), adds one through `log_measurement` (the same client id again
// changes nothing) and deletes / brings back by `deleted_at` (nothing is ever removed for good).
// (Plain TypeScript without enums or constructor shortcuts, like the other data files.)
import { classifyFailure } from './diary.ts';
import { MEASUREMENT_COLUMNS, toMeasurement, type Measurement, type MeasurementKind, type MeasurementRow } from '../domain/measurements.ts';

export type MeasurementsErrorKind = 'offline' | 'auth' | 'failed';
/** Why the database refused (the person can fix these): the day is too far back, the amount is out of range. */
export type MeasurementsReason = 'date_out_of_range' | 'amount_out_of_range' | null;
export class MeasurementsError extends Error {
  kind: MeasurementsErrorKind;
  reason: MeasurementsReason;
  constructor(kind: MeasurementsErrorKind, reason: MeasurementsReason = null) {
    super(reason ?? kind);
    this.name = 'MeasurementsError';
    this.kind = kind;
    this.reason = reason;
  }
}

export type LogMeasurement = { clientId: string; kind: MeasurementKind; amount: number; localDate: string };

export type MeasurementsApi = {
  /** The records of one kind whose diary day is `from`..`to` (both included), not deleted, in any order. Throws MeasurementsError. */
  list(kind: MeasurementKind, from: string, to: string): Promise<Measurement[]>;
  /** Adds a record. The same client id again returns the same record (no second one). Throws MeasurementsError. */
  log(input: LogMeasurement): Promise<Measurement>;
  /** Deletes (true) or brings back (false) a record. Doing it twice is harmless. Throws MeasurementsError. */
  setDeleted(id: string, deleted: boolean): Promise<void>;
};

type Reply = { data: unknown; error: { message?: string; code?: string; details?: string } | null; status?: number };
type Query = PromiseLike<Reply> & {
  eq(column: string, value: string): Query;
  gte(column: string, value: string): Query;
  lte(column: string, value: string): Query;
  gt(column: string, value: string): Query;
  is(column: string, value: null): Query;
  order(column: string, options?: { ascending: boolean }): Query;
  limit(count: number): Query;
  retry(enabled: boolean): Query;
  select(columns?: string): Query;
};
/** The small part of the Supabase client used here; tests give a fake one. */
export type MeasurementsClient = {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<Reply>;
  from(table: 'measurements'): {
    select(columns: string): Query;
    update(values: Record<string, unknown>): Query;
  };
};

/** Rows asked for in one request (the server's own limit is 1000). */
const PAGE = 1000;

export function createMeasurementsApi(client: MeasurementsClient): MeasurementsApi {
  async function ask(q: () => PromiseLike<Reply>): Promise<Reply> {
    try {
      return await q();
    } catch (e) {
      throw new MeasurementsError((typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError ? 'offline' : 'failed');
    }
  }
  async function run(q: () => PromiseLike<Reply>): Promise<Reply> {
    const r = await ask(q);
    if (r.error) {
      const message = r.error.message ?? '';
      if (/date_out_of_range/.test(message)) throw new MeasurementsError('failed', 'date_out_of_range');
      if (/amount_out_of_range/.test(message)) throw new MeasurementsError('failed', 'amount_out_of_range');
      const kind = classifyFailure(r.error, r.status);
      throw new MeasurementsError(kind === 'conflict' ? 'failed' : kind);
    }
    return r;
  }
  const rows = (r: Reply): MeasurementRow[] => (Array.isArray(r.data) ? (r.data as MeasurementRow[]) : []);

  return {
    async list(kind, from, to) {
      const out: Measurement[] = [];
      let last: string | null = null;
      for (;;) {
        // paged along the id (stable when a record is added meanwhile) until a page comes back empty (the server may cap a page below the size asked for)
        const page = await run(() => {
          let q = client.from('measurements').select(MEASUREMENT_COLUMNS).eq('kind', kind).gte('local_date', from).lte('local_date', to).is('deleted_at', null);
          if (last !== null) q = q.gt('id', last);
          return q.order('id', { ascending: true }).limit(PAGE).retry(false);
        });
        const got = rows(page);
        if (got.length === 0) return out;
        for (const r of got) {
          const m = toMeasurement(r);
          if (m) out.push(m);
        }
        const next = got[got.length - 1].id;
        if (typeof next !== 'string' || next === last) throw new MeasurementsError('failed'); // a page that does not move on would never end
        last = next;
      }
    },

    async log(input) {
      const r = await run(() =>
        client.rpc('log_measurement', { p_client_id: input.clientId, p_kind: input.kind, p_amount: input.amount, p_local_date: input.localDate }),
      );
      const row = (Array.isArray(r.data) ? r.data[0] : r.data) as MeasurementRow | null | undefined;
      const m = row && typeof row === 'object' ? toMeasurement(row) : null;
      if (!m) throw new MeasurementsError('failed');
      return m;
    },

    async setDeleted(id, deleted) {
      const r = await run(() => client.from('measurements').update({ deleted_at: deleted ? new Date().toISOString() : null }).eq('id', id).select('id'));
      // nothing changed: the record is not there (or not ours)
      if (rows(r).length === 0) throw new MeasurementsError('failed');
    },
  };
}
