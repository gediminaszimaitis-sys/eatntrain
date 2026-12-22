import { createDiaryApi, type DiaryClient } from '@/data/diary';
import { withOwnFoods } from '@/data/combined-foods';
import { FoodsError, type FoodsApi } from '@/data/foods';
import { createOffApi, OffError, type OffClient } from '@/data/off-foods';
import type { OwnFoodsApi } from '@/data/own-foods';
import { cleanMarks, markOf, parseLookup, qualifierPrefix, safeSourceUrl, toOffFood, type OffFoodRow } from '@/domain/off-food';
import { trustCap } from '@/domain/own-food';

const CODE = '5901234123457';
const ID = '33333333-3333-4333-8333-333333333333';
const publicFood = (over: Record<string, unknown> = {}) => ({
  id: ID, barcode: CODE, name: 'Makaronai', brand: 'Barilla', serving_g: null,
  per100: { kcal: 359, protein: 13, fat: 2, carbs: 70, fiber: null, sugar: 3, satFat: 0.5, salt: 0.01 },
  marks: { fat: '<' }, license: 'ODbL 1.0', source_url: `https://world.openfoodfacts.org/product/${CODE}`, source_version: 'api 3.6; product 1004', imported_at: '2026-12-10T08:00:00Z', ...over,
});

describe('parseLookup', () => {
  it('found: the product with null staying null, marks and date', () => {
    const a = parseLookup(200, { status: 'found', from: 'off', stale: false, refresh: null, food: publicFood() });
    expect(a).toMatchObject({ status: 'found', from: 'off', stale: false });
    if (a?.status !== 'found') throw new Error('x');
    expect(a.food.per100.fiber).toBeNull();
    expect(a.food.per100.kcal).toBe(359);
    expect(a.food.source).toBe('off');
    expect(a.food.off.marks).toEqual({ fat: '<' });
    expect(a.food.off.importedAt).toBe('2026-12-10T08:00:00Z');
  });
  it('an old copy keeps the reason', () => {
    const a = parseLookup(200, { status: 'found', from: 'cache', stale: true, refresh: 'off_unavailable', food: publicFood() });
    expect(a).toMatchObject({ status: 'found', stale: true, refresh: 'off_unavailable' });
    if (a?.status === 'found') expect(a.food.off).toMatchObject({ stale: true, refresh: 'off_unavailable' });
  });
  it('every other answer', () => {
    expect(parseLookup(200, { status: 'not_found' })).toEqual({ status: 'not_found' });
    expect(parseLookup(200, { status: 'needs_label', why: 'liquid', name: ' Kola ', brand: null })).toEqual({ status: 'needs_label', why: 'liquid', name: 'Kola', brand: null });
    expect(parseLookup(200, { status: 'no_values', name: 'X' })).toEqual({ status: 'no_values', name: 'X', brand: null });
    expect(parseLookup(200, { status: 'conflict', name: 'X', brand: 'Y' })).toEqual({ status: 'conflict', name: 'X', brand: 'Y' });
    expect(parseLookup(429, { status: 'rate_limited', scope: 'user', retry_after: 7 })).toEqual({ status: 'rate_limited', scope: 'user', retryAfter: 7 });
    expect(parseLookup(429, { status: 'rate_limited', scope: 'x', retry_after: 'a' })).toEqual({ status: 'rate_limited', scope: 'global', retryAfter: 60 });
    expect(parseLookup(502, { status: 'off_unavailable', reason: 'timeout' })).toEqual({ status: 'off_unavailable', reason: 'timeout' });
    expect(parseLookup(502, { status: 'bad_reply' })).toEqual({ status: 'bad_reply' });
    expect(parseLookup(503, { status: 'not_configured' })).toEqual({ status: 'not_configured' });
    expect(parseLookup(422, { status: 'internal_code' })).toEqual({ status: 'internal_code' });
  });
  it('anything unknown, or a status that does not fit the http code, is not an answer', () => {
    for (const [code, body] of [[200, null], [200, []], [200, { status: 'weird' }], [500, { status: 'found', food: publicFood() }], [200, { status: 'rate_limited' }], [200, { status: 'bad_reply' }], [200, { status: 'found' }], [200, { status: 'found', food: publicFood({ barcode: 'abc' }) }], [200, { status: 'found', food: publicFood({ name: ' ' }) }], [200, { status: 'found', food: publicFood({ imported_at: 'x' }) }], [200, { status: 'found', food: { id: ID } }]] as const) {
      expect(parseLookup(code, body)).toBeNull();
    }
  });
  it('text is cut, marks are limited to known ones, the link is always our own OFF address', () => {
    const a = parseLookup(200, { status: 'found', from: 'off', stale: false, refresh: null, food: publicFood({ name: 'n'.repeat(500), marks: { fat: '<', evil: '<script>', salt: 'x' }, source_url: 'https://evil.example.test/' }) });
    if (a?.status !== 'found') throw new Error('x');
    expect(Array.from(a.food.name)).toHaveLength(200);
    expect(a.food.off.marks).toEqual({ fat: '<' });
    expect(a.food.off.sourceUrl).toBe(`https://world.openfoodfacts.org/product/${CODE}`);
    expect(cleanMarks('x')).toEqual({});
    expect(safeSourceUrl(5, CODE)).toBe(`https://world.openfoodfacts.org/product/${CODE}`);
  });
});

describe('marks', () => {
  const meta = (marks: Record<string, string>) => toOffFood({ ...(publicRow() as OffFoodRow), value_marks: marks }).off;
  it('prefixes', () => {
    expect([qualifierPrefix('<'), qualifierPrefix('<='), qualifierPrefix('~'), qualifierPrefix('>='), qualifierPrefix('>'), qualifierPrefix(undefined), qualifierPrefix('from_kj')]).toEqual(['< ', '≤ ', '~', '≥ ', '> ', '', '']);
  });
  it('a derived value shows both: that it was worked out, and the qualifier of what it came from', () => {
    expect(markOf(meta({ kcal: 'from_kj', kcal_qualifier: '~' }), 'kcal')).toEqual({ prefix: '~', derived: 'from_kj' });
    expect(markOf(meta({ salt: 'from_sodium', salt_qualifier: '<' }), 'salt')).toEqual({ prefix: '< ', derived: 'from_sodium' });
    expect(markOf(meta({ salt: 'from_sodium' }), 'salt')).toEqual({ prefix: '', derived: 'from_sodium' });
    expect(markOf(meta({ fat: '<' }), 'fat')).toEqual({ prefix: '< ', derived: null });
  });
});
function publicRow(): OffFoodRow {
  return { id: ID, barcode: CODE, name: 'x', brand: null, serving_g: null, kcal_per100: 1, protein_g_per100: null, fat_g_per100: null, carbs_g_per100: null, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null, value_marks: {}, license: 'ODbL 1.0', source_url: '', source_version: 'v', imported_at: '2026-12-10T08:00:00Z' };
}

describe('trust', () => {
  it('Open Food Facts is never more than "Įvertinta"', () => {
    expect(trustCap({ source: 'off' })).toBe('estimated');
    expect(trustCap({ source: 'usda' })).toBe('verified');
  });
});

describe('createOffApi', () => {
  const client = (over: { data?: unknown; error?: { message?: string; code?: string } | null; status?: number } = {}): OffClient & { select: jest.Mock } => {
    const select = jest.fn();
    const api = { from: () => ({ select: (c: string) => { select(c); return { eq: () => ({ retry: () => ({ maybeSingle: async () => ({ data: over.data ?? null, error: over.error ?? null, status: over.status }) }) }) }; } }) };
    return Object.assign(api, { select }) as unknown as OffClient & { select: jest.Mock };
  };
  const fetchOnce = (status: number, body: unknown) => jest.fn(async () => new Response(JSON.stringify(body), { status }));
  const make = (fetchImpl: typeof fetch, token: string | null = 'tok', c = client()) => createOffApi({ url: 'https://p.example.test/', client: c, getToken: async () => token, fetchImpl });

  it('posts only the digits, with the person\'s own token, to the function', async () => {
    const f = fetchOnce(200, { status: 'not_found' });
    expect(await make(f as unknown as typeof fetch).lookup(CODE)).toEqual({ status: 'not_found' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://p.example.test/functions/v1/barcode-lookup');
    expect(init.body).toBe(JSON.stringify({ code: CODE, accepts_ml: true })); // the app says it knows drinks in ml
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
  });
  it('no token: "auth" and nothing is sent; a bad code is never sent', async () => {
    const f = fetchOnce(200, { status: 'not_found' });
    await expect(make(f as unknown as typeof fetch, null).lookup(CODE)).rejects.toMatchObject({ kind: 'auth' });
    await expect(make(f as unknown as typeof fetch).lookup('12/../')).rejects.toMatchObject({ kind: 'failed' });
    expect(f).not.toHaveBeenCalled();
  });
  it('401 is "auth", an unknown answer is "failed", a lost connection is "offline"', async () => {
    await expect(make(fetchOnce(401, { status: 'unauthorized' }) as unknown as typeof fetch).lookup(CODE)).rejects.toMatchObject({ kind: 'auth' });
    await expect(make(fetchOnce(500, { status: 'failed' }) as unknown as typeof fetch).lookup(CODE)).rejects.toMatchObject({ kind: 'failed' });
    await expect(make(fetchOnce(403, { status: 'forbidden_origin' }) as unknown as typeof fetch).lookup(CODE)).rejects.toMatchObject({ kind: 'failed' });
    await expect(make((async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch).lookup(CODE)).rejects.toMatchObject({ kind: 'offline' });
    await expect(make((async () => new Response('<html>', { status: 200 })) as unknown as typeof fetch).lookup(CODE)).rejects.toBeInstanceOf(OffError);
  });
  it('waiting too long is "failed"', async () => {
    const slow = ((_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal?.addEventListener('abort', () => rej(new Error('abort'))))) as unknown as typeof fetch;
    const api = createOffApi({ url: 'https://p.example.test', client: client(), getToken: async () => 't', fetchImpl: slow, waitMs: 20 });
    await expect(api.lookup(CODE)).rejects.toMatchObject({ kind: 'failed' });
  });
  it('get: a stored product by id; none = null; a malformed id = null; errors are told apart', async () => {
    const c = client({ data: publicRow() });
    const f = await make(fetchOnce(200, {}) as unknown as typeof fetch, 't', c).get(ID);
    expect(f?.source).toBe('off');
    expect(c.select.mock.calls[0][0]).toContain('value_marks');
    expect(await make(fetchOnce(200, {}) as unknown as typeof fetch, 't', client()).get(ID)).toBeNull();
    expect(await make(fetchOnce(200, {}) as unknown as typeof fetch, 't', client({ error: { code: '22P02' } })).get('x')).toBeNull();
    await expect(make(fetchOnce(200, {}) as unknown as typeof fetch, 't', client({ error: { message: 'jwt expired' }, status: 401 })).get(ID)).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('the combined products', () => {
  const none = { search: jest.fn(async () => []), get: jest.fn(async () => null) } as unknown as FoodsApi;
  const own = { search: jest.fn(async () => []), get: jest.fn(async () => null) } as unknown as OwnFoodsApi;
  it('finds an Open Food Facts product by id after the reference and own products; never in a search', async () => {
    const off = { lookup: jest.fn(), get: jest.fn(async () => toOffFood(publicRow())) };
    const api = withOwnFoods(none, own, off);
    expect((await api.get(ID))?.source).toBe('off');
    expect(api.off).toBe(off);
    await api.search('x');
    expect(off.get).toHaveBeenCalledTimes(1);
  });
  it('an own product wins over an Open Food Facts one', async () => {
    const mine = { id: ID, source: 'own' } as never;
    const off = { lookup: jest.fn(), get: jest.fn() };
    const api = withOwnFoods(none, { ...own, get: jest.fn(async () => mine) } as unknown as OwnFoodsApi, off);
    expect(await api.get(ID)).toBe(mine);
    expect(off.get).not.toHaveBeenCalled();
  });
  it('an Open Food Facts failure is a FoodsError with the same kind', async () => {
    const off = { lookup: jest.fn(), get: jest.fn(async () => { throw new OffError('offline'); }) };
    await expect(withOwnFoods(none, own, off).get(ID)).rejects.toMatchObject({ name: FoodsError.name, kind: 'offline' });
  });
  it('without Open Food Facts nothing changes', () => {
    expect(withOwnFoods(none, own).off).toBeUndefined();
  });
});

describe('the diary', () => {
  const client = () => {
    const rpc = jest.fn(async (name: string) => ({ data: name === 'recent_foods' ? [{ kind: 'off', product_id: ID, name: 'M', last_grams: 80, times_logged: 2 }, { kind: 'recipe', product_id: 'r', name: 'R' }] : [], error: null }));
    return { rpc, from: jest.fn() } as unknown as DiaryClient & { rpc: jest.Mock };
  };
  it('log_meal gets off_food_id and grams only (no values, no reference id)', async () => {
    const c = client();
    await createDiaryApi(c).logMeal({ batchId: 'b', localDate: '2026-12-16', meal: 'pietus', method: 'barcode', items: [{ clientId: 'c1', offFoodId: ID, grams: 120, confidence: 'estimated' }] });
    const [, args] = c.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(args.p_method).toBe('barcode');
    expect(args.p_items).toEqual([{ client_id: 'c1', off_food_id: ID, confidence: 'estimated', grams: 120 }]);
  });
  it('the recent list now has Open Food Facts products', async () => {
    const list = await createDiaryApi(client()).recent();
    expect(list.map((f) => f.kind)).toEqual(['off', 'recipe']);
    expect(list[0]).toMatchObject({ productId: ID, lastGrams: 80 });
  });
});
