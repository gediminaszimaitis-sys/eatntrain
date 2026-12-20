// Open Food Facts products: asked for through the Edge Function "barcode-lookup" (never directly), and read from our own copy (off_foods).
// The function checks the sign-in and the code again and keeps the limits; the app only shows what it says.
import { classifyFailure } from './diary.ts';
import { OFF_FOOD_COLUMNS, parseLookup, toOffFood, type LookupAnswer, type OffFood, type OffFoodRow } from '../domain/off-food.ts';

/** Why the question could not be answered at all (the answers "not found", "limit", "OFF is down" are answers, see LookupAnswer). */
export type OffErrorKind = 'offline' | 'auth' | 'failed';
export class OffError extends Error {
  constructor(readonly kind: OffErrorKind) {
    super(kind);
    this.name = 'OffError';
  }
}

export type OffApi = {
  /** The product with this code: our stored copy or a fresh one from Open Food Facts. Throws OffError. */
  lookup(code: string): Promise<LookupAnswer>;
  /** A stored product by its id (a diary entry or the recent list may point to it), or null. Throws OffError. */
  get(id: string): Promise<OffFood | null>;
};

type Reply<T> = { data: T | null; error: { message?: string; code?: string } | null; status?: number };
export type OffClient = {
  from(table: 'off_foods'): {
    select(columns: string): { eq(column: 'id', value: string): { retry(enabled: boolean): { maybeSingle(): PromiseLike<Reply<OffFoodRow>> } } };
  };
};

/** The wait the app allows: the function waits up to 8 s for Open Food Facts itself. */
export const LOOKUP_WAIT_MS = 15_000;

type Deps = { url: string; client: OffClient; getToken: () => Promise<string | null>; fetchImpl?: typeof fetch; waitMs?: number };

function fromThrown(e: unknown): OffError {
  if (e instanceof OffError) return e;
  const offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError;
  return new OffError(offline ? 'offline' : 'failed');
}

export function createOffApi({ url, client, getToken, fetchImpl, waitMs = LOOKUP_WAIT_MS }: Deps): OffApi {
  const endpoint = `${url.replace(/\/$/, '')}/functions/v1/barcode-lookup`;
  return {
    async lookup(code) {
      // only digits ever leave the app (the function checks them again)
      if (!/^[0-9]{6,14}$/.test(code)) throw new OffError('failed');
      const token = await getToken();
      if (!token) throw new OffError('auth');
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), waitMs);
      try {
        let res: Response;
        try {
          res = await (fetchImpl ?? fetch)(endpoint, {
            method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            // accepts_ml: this app knows drinks in ml; without it the function answers "needs_label" for a 100 ml product
            body: JSON.stringify({ code, accepts_ml: true }),
            signal: ctl.signal,
          });
        } catch (e) {
          if (ctl.signal.aborted) throw new OffError('failed');
          throw new OffError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : e instanceof TypeError ? 'offline' : 'failed');
        }
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        const answer = parseLookup(res.status, body);
        if (answer) return answer;
        throw new OffError(res.status === 401 ? 'auth' : 'failed');
      } catch (e) {
        throw fromThrown(e);
      } finally {
        clearTimeout(timer);
      }
    },
    async get(id) {
      try {
        const { data, error, status } = await client.from('off_foods').select(OFF_FOOD_COLUMNS).eq('id', id).retry(false).maybeSingle();
        if (error) {
          if (error.code === '22P02') return null; // not a uuid: no such product
          const kind = classifyFailure(error, status);
          throw new OffError(kind === 'conflict' ? 'failed' : kind);
        }
        return data ? toOffFood(data) : null;
      } catch (e) {
        throw fromThrown(e);
      }
    },
  };
}
