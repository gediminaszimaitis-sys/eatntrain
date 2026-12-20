import type { OffApi } from './off-foods';
import type { OwnFoodsApi } from './own-foods';
import { REFERENCE_FOOD_COLUMNS, toReferenceFood, type ReferenceFood, type ReferenceFoodRow } from '@/domain/reference-food';

/** Why a request failed. The screen shows a different message for each. */
export type FoodsErrorKind = 'offline' | 'auth' | 'failed';

export class FoodsError extends Error {
  constructor(readonly kind: FoodsErrorKind) {
    super(kind);
    this.name = 'FoodsError';
  }
}

export type FoodsApi = {
  /** Searches the USDA reference foods. Throws FoodsError. */
  search(query: string, signal?: AbortSignal): Promise<ReferenceFood[]>;
  /** One reference food, or null when there is none with this id. Throws FoodsError. */
  get(id: string): Promise<ReferenceFood | null>;
  /** The person's own products, when the app has them (a live, signed-in app). Search and get above then include them. */
  own?: OwnFoodsApi;
  /** Open Food Facts (barcode lookup, stored copies). `get` above then also finds those; search never includes them. */
  off?: OffApi;
};

type Reply<T> = { data: T | null; error: { message?: string; code?: string } | null; status?: number };
type Thenable<T> = PromiseLike<Reply<T>>;

/** The small part of the Supabase client used here; tests give a fake one. */
export type FoodsClient = {
  rpc(name: 'search_reference_foods', args: { q: string; max_rows: number }): Thenable<ReferenceFoodRow[]>;
  from(table: 'reference_foods'): {
    select(columns: string): {
      eq(column: 'id', value: string): { retry(enabled: boolean): { maybeSingle(): Thenable<ReferenceFoodRow> } };
    };
  };
};

export const SEARCH_LIMIT = 30;

export function classifyFailure(error: { message?: string; code?: string }, status?: number): FoodsErrorKind {
  if (status === 401 || status === 403) return 'auth';
  const code = error.code ?? '';
  if (code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303' || code === '42501') return 'auth';
  if (/\bjwt\b/i.test(error.message ?? '')) return 'auth';
  if (status === 0 || /failed to fetch|network|load failed|fetch/i.test(error.message ?? '')) return 'offline';
  return 'failed';
}

function fromThrown(e: unknown): FoodsError {
  if (e instanceof FoodsError) return e;
  const offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError;
  return new FoodsError(offline ? 'offline' : 'failed');
}

/** An empty or whitespace-only query is never sent. */
export const isSearchable = (query: string) => query.trim().length > 0;

export function createFoodsApi(client: FoodsClient): FoodsApi {
  return {
    async search(query) {
      if (!isSearchable(query)) return [];
      try {
        const { data, error, status } = await client.rpc('search_reference_foods', { q: query.trim(), max_rows: SEARCH_LIMIT });
        if (error) throw new FoodsError(classifyFailure(error, status));
        return (data ?? []).map(toReferenceFood);
      } catch (e) {
        throw fromThrown(e);
      }
    },
    async get(id) {
      try {
        const { data, error, status } = await client.from('reference_foods').select(REFERENCE_FOOD_COLUMNS).eq('id', id).retry(false).maybeSingle();
        // (no automatic retries: with no internet the message must come at once, not after several seconds)
        if (error) {
          // A malformed id (not a uuid) is the same as "no such product".
          if (error.code === '22P02') return null;
          throw new FoodsError(classifyFailure(error, status));
        }
        return data ? toReferenceFood(data) : null;
      } catch (e) {
        throw fromThrown(e);
      }
    },
  };
}
