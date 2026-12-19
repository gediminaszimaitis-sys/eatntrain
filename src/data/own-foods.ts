// The person's own products (public.foods), through Supabase with the person's own sign-in (row level security shows only their rows).
// Nothing is ever removed: "delete" sets deleted_at, and old diary entries keep their copy of the values.
// A product is "verified" only with label values AND the person's tick; changing values takes the tick away (the database does it
// too), so a changed product is saved first and ticked again as a separate step.
// (Plain TypeScript without enums or constructor shortcuts, so the database test can run this file as it is.)
import { classifyFailure } from './diary.ts';
import { OWN_FOOD_COLUMNS, toOwnFood, valueColumns, type FoodForm, type Origin, type OwnFood, type OwnFoodRow, type Values } from '../domain/own-food.ts';

export type OwnFoodsErrorKind = 'offline' | 'auth' | 'failed';
export class OwnFoodsError extends Error {
  kind: OwnFoodsErrorKind;
  constructor(kind: OwnFoodsErrorKind) {
    super(kind);
    this.name = 'OwnFoodsError';
    this.kind = kind;
  }
}

/** What is saved. `tick` = "Patikrinau pagal etiketę" (only for label values). */
export type OwnFoodInput = { name: string; brand: string | null; values: Values; origin: Origin; form: FoodForm | null; tick: boolean };

export type OwnFoodsApi = {
  /** All not deleted products, by name. */
  list(): Promise<OwnFood[]>;
  /** By name (accents and case ignored), not deleted ones only. */
  search(query: string): Promise<OwnFood[]>;
  /** One product (also a deleted one: an entry may point to it), or null. */
  get(id: string): Promise<OwnFood | null>;
  /** New product. `id` is made by the screen, so pressing twice (or a retry) makes one product: the same id is the same product. */
  create(id: string, input: OwnFoodInput): Promise<OwnFood>;
  /** Changed values/name; the tick is given afterwards when asked for. */
  update(id: string, input: OwnFoodInput): Promise<OwnFood>;
  /** Delete (true) or bring back (false). */
  setDeleted(id: string, deleted: boolean): Promise<OwnFood>;
};

type Reply<T> = { data: T | null; error: { message?: string; code?: string } | null; status?: number };
type Query = PromiseLike<Reply<unknown>> & {
  eq(column: string, value: string): Query;
  is(column: string, value: null): Query;
  ilike(column: string, pattern: string): Query;
  order(column: string, options?: { ascending: boolean }): Query;
  limit(count: number): Query;
  retry(enabled: boolean): Query;
  select(columns?: string): Query;
  maybeSingle(): PromiseLike<Reply<unknown>>;
};
export type OwnFoodsClient = {
  from(table: 'foods'): {
    select(columns: string): Query;
    insert(values: Record<string, unknown>): Query;
    update(values: Record<string, unknown>): Query;
  };
};

const UNIQUE_VIOLATION = '23505';
export const OWN_FOODS_LIMIT = 500;

export function createOwnFoodsApi(client: OwnFoodsClient, getUserId: () => Promise<string | null>): OwnFoodsApi {
  async function run(q: () => PromiseLike<Reply<unknown>>): Promise<Reply<unknown>> {
    try {
      return await q();
    } catch (e) {
      throw new OwnFoodsError((typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError ? 'offline' : 'failed');
    }
  }
  const fail = (r: Reply<unknown>): never => {
    const kind = classifyFailure(r.error ?? {}, r.status);
    throw new OwnFoodsError(kind === 'conflict' ? 'failed' : kind);
  };
  const rows = (r: Reply<unknown>) => (Array.isArray(r.data) ? (r.data as OwnFoodRow[]) : []);

  async function get(id: string): Promise<OwnFood | null> {
    const r = await run(() => client.from('foods').select(OWN_FOOD_COLUMNS).eq('id', id).retry(false).maybeSingle());
    if (r.error) {
      if (r.error.code === '22P02') return null; // not a uuid: no such product
      return fail(r);
    }
    return r.data ? toOwnFood(r.data as OwnFoodRow) : null;
  }

  const columns = (input: OwnFoodInput) => ({
    name: input.name, brand: input.brand, value_origin: input.origin, form: input.form, ...valueColumns(input.values),
  });

  /** The tick, as its own step after the values are saved. Only label values can be ticked (the database refuses anything else). */
  async function tick(id: string): Promise<OwnFood> {
    const r = await run(() => client.from('foods').update({ verification: 'verified' }).eq('id', id).select(OWN_FOOD_COLUMNS));
    if (r.error) return fail(r);
    const one = rows(r)[0];
    if (!one) throw new OwnFoodsError('failed');
    return toOwnFood(one);
  }

  return {
    async list() {
      const r = await run(() => client.from('foods').select(OWN_FOOD_COLUMNS).is('deleted_at', null).order('name', { ascending: true }).limit(OWN_FOODS_LIMIT).retry(false));
      if (r.error) return fail(r);
      return rows(r).map(toOwnFood);
    },
    async search(query) {
      const q = query.trim().replace(/[%_\\,()]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!q) return [];
      const r = await run(() => client.from('foods').select(OWN_FOOD_COLUMNS).is('deleted_at', null).ilike('name', `%${q}%`).order('name', { ascending: true }).limit(30).retry(false));
      if (r.error) return fail(r);
      return rows(r).map(toOwnFood);
    },
    get,
    async create(id, input) {
      const userId = await getUserId();
      if (!userId) throw new OwnFoodsError('auth');
      // created unchecked; the tick is a second step (so "verified" is never claimed together with the values)
      const r = await run(() => client.from('foods').insert({ id, user_id: userId, verification: 'unverified', ...columns(input) }).select(OWN_FOOD_COLUMNS));
      let food: OwnFood | null = null;
      if (r.error?.code === UNIQUE_VIOLATION) {
        // the same id again (a second tap, a retry after a lost answer): that product is the one meant
        food = await get(id);
        if (!food) return fail(r);
      } else if (r.error) {
        return fail(r);
      } else {
        const one = rows(r)[0];
        if (!one) throw new OwnFoodsError('failed');
        food = toOwnFood(one);
      }
      return input.tick && input.origin === 'label' && !food.own.verified ? tick(id) : food;
    },
    async update(id, input) {
      const r = await run(() => client.from('foods').update(columns(input)).eq('id', id).select(OWN_FOOD_COLUMNS));
      if (r.error) return fail(r);
      const one = rows(r)[0];
      if (!one) throw new OwnFoodsError('failed');
      const food = toOwnFood(one);
      if (input.tick && input.origin === 'label' && !food.own.verified) return tick(id);
      // the person took the tick away and the values stayed the same: the database kept "verified", so it is taken back here
      if (!input.tick && food.own.verified) {
        const back = await run(() => client.from('foods').update({ verification: 'unverified' }).eq('id', id).select(OWN_FOOD_COLUMNS));
        if (back.error) return fail(back);
        const row = rows(back)[0];
        return row ? toOwnFood(row) : food;
      }
      return food;
    },
    async setDeleted(id, deleted) {
      const r = await run(() => client.from('foods').update({ deleted_at: deleted ? new Date().toISOString() : null }).eq('id', id).select(OWN_FOOD_COLUMNS));
      if (r.error) return fail(r);
      const one = rows(r)[0];
      if (!one) throw new OwnFoodsError('failed');
      return toOwnFood(one);
    },
  };
}
