import { createDiaryApi, type DiaryClient } from '@/data/diary';
import { withOwnFoods } from '@/data/combined-foods';
import { createPhotoApi } from '@/data/photo';
import { createOwnFoodsApi, OwnFoodsError, type OwnFoodInput, type OwnFoodsClient } from '@/data/own-foods';
import type { FoodsApi } from '@/data/foods';
import { emptyText, parseOwnFoodForm, type OwnFoodRow, toOwnFood } from '@/domain/own-food';
import type { ReferenceFood } from '@/domain/reference-food';

const ID = '22222222-2222-4222-8222-222222222222';
const row = (over: Partial<OwnFoodRow> = {}): OwnFoodRow => ({
  id: ID, name: 'Mano jogurtas', brand: null, verification: 'unverified', value_origin: 'label', form: null, label_checked_at: null,
  kcal_per100: '60', protein_g_per100: '4', fat_g_per100: '3', carbs_g_per100: '5', fiber_g_per100: null, sugar_g_per100: '4',
  sat_fat_g_per100: '2', salt_g_per100: '0.1', extra_nutrients: {}, deleted_at: null, ...over,
});

type Call = { op: string; args: unknown[] };
/** A fake client for the foods table: records the calls; `replies` are used one after another. */
function fake(replies: Array<{ data?: unknown; error?: { message?: string; code?: string } | null; status?: number } | Error>) {
  const calls: Call[] = [];
  let i = 0;
  const next = () => {
    const r = replies[Math.min(i++, replies.length - 1)];
    return r instanceof Error ? Promise.reject(r) : Promise.resolve({ data: r.data ?? null, error: r.error ?? null, status: r.status });
  };
  const chain = (op: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const m of ['eq', 'is', 'ilike', 'order', 'limit', 'retry', 'select', 'maybeSingle']) c[m] = (...args: unknown[]) => (calls.push({ op: `${op}.${m}`, args }), c);
    c.then = (a: never, b: never) => next().then(a, b);
    return c;
  };
  const client = {
    from: () => ({
      select: (...a: unknown[]) => (calls.push({ op: 'select', args: a }), chain('select')),
      insert: (...a: unknown[]) => (calls.push({ op: 'insert', args: a }), chain('insert')),
      update: (...a: unknown[]) => (calls.push({ op: 'update', args: a }), chain('update')),
    }),
  } as unknown as OwnFoodsClient;
  return { client, calls };
}

const values = (over: Partial<Record<string, string>> = {}) => {
  const t = { ...emptyText(), kcal: '60', protein: '4', fat: '3', carbs: '5', ...over };
  const p = parseOwnFoodForm('Mano jogurtas', '', t);
  if (!p.ok) throw new Error('bad test form');
  return p.values;
};
const input = (over: Partial<OwnFoodInput> = {}): OwnFoodInput => ({ name: 'Mano jogurtas', brand: null, values: values(), origin: 'label', form: null, tick: false, ...over });
const api = (c: OwnFoodsClient) => createOwnFoodsApi(c, async () => 'user-1');

describe('own products: reading', () => {
  it('turns a row into a product marked as own, with unknown values kept as null', () => {
    const f = toOwnFood(row({ fiber_g_per100: null, kcal_per100: '60.0' }));
    expect(f.source).toBe('own');
    expect(f.per100.kcal).toBe(60);
    expect(f.per100.fiber).toBeNull();
    expect(f.own).toMatchObject({ origin: 'label', verified: false, deleted: false });
  });
  it('lists only products that are not deleted', async () => {
    const { client, calls } = fake([{ data: [row()] }]);
    expect(await api(client).list()).toHaveLength(1);
    expect(calls.some((c) => c.op === 'select.is' && c.args[0] === 'deleted_at' && c.args[1] === null)).toBe(true);
  });
  it('a malformed id is "no such product"', async () => {
    const { client } = fake([{ error: { code: '22P02' } }]);
    expect(await api(client).get('x')).toBeNull();
  });
  it('explains offline and sign-in failures', async () => {
    await expect(api(fake([new TypeError('Failed to fetch')]).client).list()).rejects.toMatchObject({ kind: 'offline' });
    await expect(api(fake([{ error: { message: 'JWT expired' }, status: 401 }]).client).list()).rejects.toBeInstanceOf(OwnFoodsError);
  });
});

describe('own products: saving', () => {
  it('creates the product unchecked with the id made by the screen, and never ticks values that are not from a label', async () => {
    const { client, calls } = fake([{ data: [row({ value_origin: 'manual' })] }]);
    await api(client).create(ID, input({ origin: 'manual', tick: true }));
    const ins = calls.find((c) => c.op === 'insert')!.args[0] as Record<string, unknown>;
    expect(ins).toMatchObject({ id: ID, user_id: 'user-1', verification: 'unverified', value_origin: 'manual', kcal_per100: 60 });
    expect(calls.filter((c) => c.op === 'update')).toHaveLength(0);
  });
  it('ticks as a SECOND step after the values are saved', async () => {
    const { client, calls } = fake([{ data: [row()] }, { data: [row({ verification: 'verified' })] }]);
    const out = await api(client).create(ID, input({ tick: true }));
    expect(calls.map((c) => c.op).filter((o) => o === 'insert' || o === 'update')).toEqual(['insert', 'update']);
    expect(calls.find((c) => c.op === 'update')!.args[0]).toEqual({ verification: 'verified' });
    expect(out.own.verified).toBe(true);
  });
  it('a double tap (the same id again) gives the same product, not a second one', async () => {
    const { client } = fake([{ error: { code: '23505', message: 'duplicate key' } }, { data: row() }]);
    const out = await api(client).create(ID, input({ values: values({ sugar: '4', satFat: '2', salt: '0,1' }) }));
    expect(out.id).toBe(ID);
  });
  it('an update sends the new values; a changed product is ticked again only when asked', async () => {
    const { client, calls } = fake([{ data: [row({ kcal_per100: '70' })] }]);
    await api(client).update(ID, input({ values: values({ kcal: '70' }) }));
    expect(calls.filter((c) => c.op === 'update')).toHaveLength(1);
    expect(calls.find((c) => c.op === 'update')!.args[0]).toMatchObject({ kcal_per100: 70 });
  });
  it('taking the tick away from an unchanged product sets it back to unchecked', async () => {
    const { client, calls } = fake([{ data: [row({ verification: 'verified' })] }, { data: [row()] }]);
    const out = await api(client).update(ID, input({ tick: false }));
    expect(calls.filter((c) => c.op === 'update').map((c) => c.args[0])).toContainEqual({ verification: 'unverified' });
    expect(out.own.verified).toBe(false);
  });
  it('delete only sets deleted_at (nothing is removed) and can be undone', async () => {
    const { client, calls } = fake([{ data: [row({ deleted_at: '2026-12-20T10:00:00Z' })] }, { data: [row()] }]);
    const a = api(client);
    expect((await a.setDeleted(ID, true)).own.deleted).toBe(true);
    expect(((calls.find((c) => c.op === 'update')!.args[0]) as { deleted_at: string | null }).deleted_at).toEqual(expect.any(String));
    expect((await a.setDeleted(ID, false)).own.deleted).toBe(false);
  });
});

describe('own products: a lost answer and a second save', () => {
  const full = (over: Partial<Record<string, string>> = {}) => values({ sugar: '4', satFat: '2', salt: '0,1', ...over });
  const ops = (calls: Call[]) => calls.filter((c) => c.op === 'insert' || c.op === 'update').map((c) => (c.op === 'insert' ? 'insert' : 'verification' in (c.args[0] as object) ? 'tick' : 'values'));
  it('the first insert was stored but its answer lost; the person then CHANGED a value and ticked: the new value is saved first, then ticked', async () => {
    const stored = row({ kcal_per100: '350' });
    const { client, calls } = fake([
      { error: { code: '23505', message: 'duplicate' } }, // insert: the id exists already
      { data: stored }, // get: the OLD row (350)
      { data: [row({ kcal_per100: '35' })] }, // update with the new values
      { data: [row({ kcal_per100: '35', verification: 'verified' })] }, // tick
    ]);
    const out = await api(client).create(ID, input({ values: full({ kcal: '35' }), tick: true }));
    expect(ops(calls)).toEqual(['insert', 'values', 'tick']);
    const upd = calls.filter((c) => c.op === 'update');
    expect(upd[0].args[0]).toMatchObject({ kcal_per100: 35 });
    expect(out.per100.kcal).toBe(35);
    expect(out.own.verified).toBe(true);
  });
  it('lost answer, nothing changed: no values are written again, only the tick', async () => {
    const { client, calls } = fake([{ error: { code: '23505' } }, { data: row() }, { data: [row({ verification: 'verified' })] }]);
    const out = await api(client).create(ID, input({ values: full(), tick: true }));
    expect(ops(calls)).toEqual(['insert', 'tick']);
    expect(out.own.verified).toBe(true);
  });
  it('a changed name, brand, origin or form also counts as a change', async () => {
    for (const change of [{ name: 'Kitas' }, { brand: 'Pienas' }, { origin: 'manual' as const }, { form: 'dry' as const }]) {
      const { client, calls } = fake([{ error: { code: '23505' } }, { data: row() }, { data: [row()] }]);
      await api(client).create(ID, input({ values: full(), ...change }));
      expect(ops(calls)).toEqual(['insert', 'values']);
    }
  });
  it('the tick step failed: the product stays unchecked, and the retry only ticks (the values were saved before)', async () => {
    const a = fake([{ data: [row()] }, { error: { message: 'boom', code: 'XX000' }, status: 500 }]);
    await expect(api(a.client).create(ID, input({ values: full(), tick: true }))).rejects.toBeInstanceOf(OwnFoodsError);
    const b = fake([{ error: { code: '23505' } }, { data: row() }, { data: [row({ verification: 'verified' })] }]);
    const out = await api(b.client).create(ID, input({ values: full(), tick: true }));
    expect(ops(b.calls)).toEqual(['insert', 'tick']);
    expect(out.own.verified).toBe(true);
  });
  it('without a tick nothing is ticked after a second save', async () => {
    const { client, calls } = fake([{ error: { code: '23505' } }, { data: row() }]);
    await api(client).create(ID, input({ values: full(), tick: false }));
    expect(ops(calls)).toEqual(['insert']);
  });
});

describe('own products: search ignores accents and word order', () => {
  const names = ['Varškė 5 %', 'Graikiškas jogurtas', 'Kefyras'];
  const listFake = () => fake([{ data: names.map((n, i) => row({ id: `id${i}`, name: n })) }, { data: names.map((n, i) => row({ id: `id${i}`, name: n })) }]);
  it('"varske" finds "Varškė"', async () => {
    const { client, calls } = listFake();
    expect((await api(client).search('varske')).map((f) => f.name)).toEqual(['Varškė 5 %']);
    expect(calls.some((c) => c.op === 'select.ilike')).toBe(false); // the database does not tell š from s: it is not asked to
  });
  it('"jogurtas graikiškas" finds "Graikiškas jogurtas"; every word must match', async () => {
    const a = listFake();
    expect((await api(a.client).search('jogurtas graikiskas')).map((f) => f.name)).toEqual(['Graikiškas jogurtas']);
    const b = listFake();
    expect(await api(b.client).search('jogurtas varske')).toEqual([]);
  });
  it('an empty query finds nothing', async () => {
    expect(await api(listFake().client).search('  ')).toEqual([]);
  });
});

describe('own products next to the USDA table', () => {
  const usda: ReferenceFood = { id: 'u1', name: 'Jogurtas', source: 'usda', sourceVersion: 'v', note: null, doubtful: false, per100: { kcal: 61, protein: 3.5, fat: 3.3, carbs: 4.7, fiber: null, sugar: null, satFat: null, salt: null } };
  const own = toOwnFood(row());
  const ref: FoodsApi = { search: async () => [usda], get: async (id) => (id === 'u1' ? usda : null) };
  const mine = (over: Partial<ReturnType<typeof createOwnFoodsApi>> = {}) => ({ ...api(fake([{ data: [] }]).client), search: async () => [own], get: async (id: string) => (id === own.id ? own : null), ...over });
  it('search shows own products first', async () => {
    expect((await withOwnFoods(ref, mine()).search('jog')).map((f) => f.source)).toEqual(['own', 'usda']);
  });
  it('a failing own search does not hide the USDA results', async () => {
    const f = withOwnFoods(ref, mine({ search: async () => { throw new OwnFoodsError('failed'); } }));
    expect((await f.search('jog')).map((x) => x.id)).toEqual(['u1']);
  });
  it('opens either kind by id', async () => {
    const f = withOwnFoods(ref, mine());
    expect((await f.get('u1'))?.source).toBe('usda');
    expect((await f.get(own.id))?.source).toBe('own');
    expect(await f.get('nope')).toBeNull();
  });
});

describe('logging an own product', () => {
  const ENTRY = { id: 'e1', client_id: 'c1', batch_id: 'b1', local_date: '2026-12-16', meal: 'pusryciai', name: 'Mano jogurtas', reference_food_id: null, food_id: ID, confidence: 'estimated', note: null, grams: '150', portion_label: null, portion_count: null, kcal: '90', protein_g: null, fat_g: null, carbs_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null };
  it('goes to log_meal as food_id with grams, NEVER as reference_food_id', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [ENTRY], error: null, status: 200 });
    const client = { rpc, from: jest.fn() } as unknown as DiaryClient;
    const out = await createDiaryApi(client).logMeal({ batchId: 'b1', localDate: '2026-12-16', meal: 'pusryciai', items: [{ clientId: 'c1', foodId: ID, grams: 150, confidence: 'estimated' }] });
    const item = (rpc.mock.calls[0][1] as { p_items: Array<Record<string, unknown>> }).p_items[0];
    expect(item).toEqual({ client_id: 'c1', food_id: ID, confidence: 'estimated', grams: 150 });
    expect(item).not.toHaveProperty('reference_food_id');
    expect(out[0].foodId).toBe(ID);
  });
});

describe('reading a label', () => {
  it('posts mode "label" and gives back the printed numbers, with "less than" marked', async () => {
    const body = { mode: 'label', request_id: 'r', dropped: 0, label: { name: 'Jogurtas', brand: null, variants: [{ form: 'as_sold', per_100g: { kcal: 60, protein_g: 4, fat_g: 0.5, less_than: ['fat_g'] }, per_100ml: null, per_portion: null, portion_g: null, portion_ml: null }] } };
    const f = jest.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    const out = await createPhotoApi({ url: 'https://p.example.test/', getToken: async () => 'tok', fetchImpl: f }).readLabel({ requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', imageBase64: 'AAAA', mediaType: 'image/jpeg' });
    expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ mode: 'label', media_type: 'image/jpeg' });
    expect(out.label.variants[0].per_100g?.fat_g).toBe(0.5);
    expect(out.label.variants[0].per_100g?.less_than).toEqual(['fat_g']);
  });
});

describe('own products: barcode', () => {
  const CODE = '5901234123457';
  const clash = { error: { code: '23505', message: 'duplicate key value violates unique constraint "foods_user_barcode_idx"' } };
  it('reads the code of a stored product (null when there is none)', () => {
    expect(toOwnFood(row({ barcode: CODE })).own.barcode).toBe(CODE);
    expect(toOwnFood(row()).own.barcode).toBeNull();
  });
  it('finds a not deleted product by its code', async () => {
    const { client, calls } = fake([{ data: [row({ barcode: CODE })] }]);
    expect((await api(client).findByBarcode(CODE))?.own.barcode).toBe(CODE);
    expect(calls.some((c) => c.op === 'select.eq' && c.args[0] === 'barcode' && c.args[1] === CODE)).toBe(true);
    expect(calls.some((c) => c.op === 'select.is' && c.args[0] === 'deleted_at' && c.args[1] === null)).toBe(true);
    expect(await api(fake([{ data: [] }]).client).findByBarcode(CODE)).toBeNull();
  });
  it('a failed search is an error, never "not found" (a lost connection must not look like a new product)', async () => {
    await expect(api(fake([new TypeError('Failed to fetch')]).client).findByBarcode(CODE)).rejects.toMatchObject({ kind: 'offline' });
    await expect(api(fake([{ error: { message: 'boom' }, status: 500 }]).client).findByBarcode(CODE)).rejects.toMatchObject({ kind: 'failed' });
  });
  it('puts and removes a code', async () => {
    const put = fake([{ data: [row({ barcode: CODE })] }]);
    expect((await api(put.client).setBarcode(ID, CODE)).own.barcode).toBe(CODE);
    expect(put.calls.find((c) => c.op === 'update')?.args[0]).toEqual({ barcode: CODE });
    const del = fake([{ data: [row()] }]);
    expect((await api(del.client).setBarcode(ID, null)).own.barcode).toBeNull();
    expect(del.calls.find((c) => c.op === 'update')?.args[0]).toEqual({ barcode: null });
  });
  it('a code another product has is refused with that product named, and nothing is moved', async () => {
    const holder = row({ id: '33333333-3333-4333-8333-333333333333', name: 'Kitas', barcode: CODE });
    const { client, calls } = fake([clash, { data: [holder] }]);
    const e = await api(client).setBarcode(ID, CODE).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(OwnFoodsError);
    expect((e as OwnFoodsError).kind).toBe('barcode-taken');
    expect((e as OwnFoodsError).holder?.name).toBe('Kitas');
    expect(calls.filter((c) => c.op === 'update')).toHaveLength(1);
  });
  it('a code clash is told apart from the same product id saved twice (also 23505)', async () => {
    // creating with a code that is taken: not treated as "the same id again"
    const holder = row({ id: '33333333-3333-4333-8333-333333333333', name: 'Kitas', barcode: CODE });
    const { client, calls } = fake([clash, { data: [holder] }]);
    await expect(api(client).create(ID, input({ barcode: CODE }))).rejects.toMatchObject({ kind: 'barcode-taken' });
    expect(calls.filter((c) => c.op === 'insert')).toHaveLength(1);
    expect(calls.find((c) => c.op === 'insert')?.args[0]).toMatchObject({ barcode: CODE });
    // the same id again (primary key) still goes the old way
    const again = fake([{ error: { code: '23505', message: 'duplicate key value violates unique constraint "foods_pkey"' } }, { data: row({ value_origin: 'label', sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null }) }]);
    expect((await api(again.client).create(ID, input({ barcode: CODE }))).id).toBe(ID);
  });
  it('a change of values leaves the code alone; a new product may carry one', async () => {
    const u = fake([{ data: [row({ barcode: CODE })] }]);
    await api(u.client).update(ID, input());
    expect(u.calls.find((c) => c.op === 'update')?.args[0]).not.toHaveProperty('barcode');
    const c = fake([{ data: [row({ barcode: CODE })] }]);
    await api(c.client).create(ID, input({ barcode: CODE }));
    expect(c.calls.find((x) => x.op === 'insert')?.args[0]).toMatchObject({ barcode: CODE });
    const n = fake([{ data: [row()] }]);
    await api(n.client).create(ID, input());
    expect(n.calls.find((x) => x.op === 'insert')?.args[0]).not.toHaveProperty('barcode');
  });
  it('bringing back a deleted product whose code was given away: refused with the holder named; "without the code" brings it back', async () => {
    const holder = row({ id: '33333333-3333-4333-8333-333333333333', name: 'Naujas', barcode: CODE });
    const deleted = row({ barcode: CODE, deleted_at: '2026-12-01T10:00:00Z' });
    const refused = fake([clash, { data: deleted }, { data: [holder] }]);
    const e = await api(refused.client).setDeleted(ID, false).catch((x: unknown) => x);
    expect((e as OwnFoodsError).kind).toBe('barcode-taken');
    expect((e as OwnFoodsError).holder?.name).toBe('Naujas');
    const ok = fake([{ data: [row({ barcode: null })] }]);
    const back = await api(ok.client).setDeleted(ID, false, { clearBarcode: true });
    expect(back.own.barcode).toBeNull();
    expect(ok.calls.find((c) => c.op === 'update')?.args[0]).toMatchObject({ deleted_at: null, barcode: null });
    // deleting never touches the code (so the product can come back with it)
    const del = fake([{ data: [row({ barcode: CODE, deleted_at: 'x' })] }]);
    await api(del.client).setDeleted(ID, true);
    expect(del.calls.find((c) => c.op === 'update')?.args[0]).not.toHaveProperty('barcode');
  });
});
