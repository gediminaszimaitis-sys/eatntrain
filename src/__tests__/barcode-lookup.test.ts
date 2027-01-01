/** @jest-environment node */
// The Edge Function barcode-lookup: the whole request with fake sign-in, database and Open Food Facts.
import { readFileSync } from 'fs';

import { KCAL_PER_KJ as OFF_KJ, SALT_PER_SODIUM as OFF_SALT } from '../domain/off-values';
import { KCAL_PER_KJ, SALT_PER_SODIUM } from '../domain/own-food';
import { APP_VERSION, cleanContact, readConfig, userAgent } from '../../supabase/functions/barcode-lookup/config.ts';
import { handle, LICENSE, type Deps, type OffFoodRow, type OffFoodWrite, type SlotAnswer } from '../../supabase/functions/barcode-lookup/handler.ts';
import { fetchOff, offUrl, type FetchLike, type OffFetch } from '../../supabase/functions/barcode-lookup/off-client.ts';

const ORIGIN = 'https://eatntrain.ntx-crm.workers.dev';
const USER = '11111111-1111-4111-8111-111111111111';
const CODE = '8076800195057';
const NOW = Date.parse('2026-12-20T12:00:00Z');
const fx = (n: string): any => JSON.parse(readFileSync(`src/__tests__/fixtures/off/${n}.json`, 'utf8'));
const env = (o: Record<string, string>) => (n: string) => o[n];

const stored = (over: Partial<OffFoodRow> = {}): OffFoodRow => ({
  id: 'f0000000-0000-4000-8000-000000000009', barcode: CODE, name: 'Seno', brand: null, serving_g: null, basis: 'g', package_ml: null, serving_ml: null, extra_nutrients: {},
  kcal_per100: 350, protein_g_per100: 12, fat_g_per100: 2, carbs_g_per100: 70, fiber_g_per100: null, sugar_g_per100: null, sat_fat_g_per100: null, salt_g_per100: null,
  value_marks: {}, license: 'ODbL 1.0', source_url: 'https://world.openfoodfacts.org/product/' + CODE, source_version: 'api 3.6; product 1004',
  name_lt_auto: null, name_lt_auto_at: null, imported_at: new Date(NOW - 5 * 86_400_000).toISOString(), ...over,
});

type Calls = { readStored: string[]; takeSlot: string[]; fetchOff: string[]; saved: OffFoodWrite[]; logs: Record<string, unknown>[] };
function setup(over: Partial<Deps> = {}, cfgEnv: Record<string, string> = { OFF_CONTACT: 'owner@example.test' }, offAnswer: OffFetch = { kind: 'reply', httpStatus: 200, json: fx('barilla') }, row: OffFoodRow | null = null) {
  const calls: Calls = { readStored: [], takeSlot: [], fetchOff: [], saved: [], logs: [] };
  const deps: Deps = {
    config: readConfig(env(cfgEnv)),
    auth: async (t) => (t === 'good' ? { id: USER } : null),
    readStored: async (c) => { calls.readStored.push(c); return row; },
    saveStored: async (w) => { calls.saved.push(w); return { ...w, id: 'f0000000-0000-4000-8000-0000000000aa' } as OffFoodRow; },
    takeSlot: async (u, c): Promise<SlotAnswer> => { calls.takeSlot.push(`${u}:${c}`); return { ok: true }; },
    fetchOff: async (c) => { calls.fetchOff.push(c); return offAnswer; },
    now: () => NOW,
    newBatch: () => 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    log: (e) => calls.logs.push(e),
    ...over,
  };
  return { deps, calls };
}
const req = (body: unknown, h: Record<string, string> = {}, method = 'POST') =>
  new Request('https://fn.example.test/barcode-lookup', {
    method, headers: { origin: ORIGIN, authorization: 'Bearer good', 'content-type': 'application/json', ...h }, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
const run = async (r: Request, d: Deps) => {
  const res = await handle(r, d);
  return { status: res.status, body: res.status === 204 ? null : ((await res.json()) as any), headers: res.headers };
};

describe('who may ask', () => {
  it('a foreign or missing Origin is refused (also the pre-flight)', async () => {
    const { deps, calls } = setup();
    expect((await run(req({ code: CODE }, { origin: 'https://evil.example.test' }), deps)).status).toBe(403);
    const noOrigin = new Request('https://fn.example.test/x', { method: 'POST', headers: { authorization: 'Bearer good' }, body: '{}' });
    expect((await run(noOrigin, deps)).status).toBe(403);
    expect((await run(req(null, { origin: 'https://evil.example.test' }, 'OPTIONS'), deps)).status).toBe(403);
    expect(calls.fetchOff).toEqual([]);
  });
  it('the pre-flight from our address is answered, other methods are not', async () => {
    const { deps } = setup();
    const o = await run(req(null, {}, 'OPTIONS'), deps);
    expect(o.status).toBe(204);
    expect(o.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect((await run(req(null, {}, 'GET'), deps)).status).toBe(405);
  });
  it('no sign-in or a bad one is 401 and nothing else is touched', async () => {
    const { deps, calls } = setup();
    expect((await run(req({ code: CODE }, { authorization: '' }), deps)).status).toBe(401);
    expect((await run(req({ code: CODE }, { authorization: 'Bearer bad' }), deps)).status).toBe(401);
    expect((await run(req({ code: CODE }, { authorization: 'Basic abc' }), deps)).status).toBe(401);
    const { deps: d2, calls: c2 } = setup({ auth: async () => { throw new Error('down'); } });
    expect((await run(req({ code: CODE }), d2)).status).toBe(401);
    expect(calls.readStored).toEqual([]);
    expect(c2.readStored).toEqual([]);
  });
  it('a big body is refused', async () => {
    const { deps } = setup();
    expect((await run(req({ code: CODE, pad: 'x'.repeat(3000) }), deps)).status).toBe(413);
    expect((await run(req({ code: CODE, pad: 'x'.repeat(3000) }, { 'content-length': '10' }), deps)).status).toBe(413);
  });
});

describe('the code is checked here again', () => {
  it('bad format, bad check digit, no body, wrong type: 400 and no request', async () => {
    const { deps, calls } = setup();
    for (const body of [{ code: '123' }, { code: '8076800195058' }, { code: 8076800195057 }, {}, '[]', 'not json', { code: '80768001950a7' }]) {
      const r = await run(req(body), deps);
      expect(r.status).toBe(400);
      expect(r.body.status).toBe('invalid_code');
    }
    expect(calls.readStored).toEqual([]);
    expect(calls.fetchOff).toEqual([]);
  });
  it('an in-store code is 422 and never goes out', async () => {
    const { deps, calls } = setup();
    const r = await run(req({ code: '2000000000008' }), deps);
    expect(r.status).toBe(422);
    expect(r.body.status).toBe('internal_code');
    expect(calls.fetchOff).toEqual([]);
  });
});

describe('the stored copy', () => {
  it('a young copy is answered at once: no limit place, no request to OFF, no settings needed', async () => {
    const { deps, calls } = setup({}, {}, undefined, stored());
    const r = await run(req({ code: CODE }), deps);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'found', from: 'cache', stale: false, refresh: null });
    expect(r.body.food.per100.kcal).toBe(350);
    expect(r.body.food.per100.fiber).toBeNull();
    expect(calls.takeSlot).toEqual([]);
    expect(calls.fetchOff).toEqual([]);
  });
  it('an old copy is refreshed from OFF', async () => {
    const old = stored({ imported_at: new Date(NOW - 31 * 86_400_000).toISOString() });
    const { deps, calls } = setup({}, undefined, undefined, old);
    const r = await run(req({ code: CODE }), deps);
    expect(r.body).toMatchObject({ status: 'found', from: 'off', stale: false });
    expect(calls.fetchOff).toEqual([CODE]);
    expect(calls.saved).toHaveLength(1);
  });
  const old = () => stored({ imported_at: new Date(NOW - 40 * 86_400_000).toISOString() });
  it.each([
    ['OFF down', { kind: 'unavailable', reason: 'timeout', httpStatus: null } as OffFetch, 'off_unavailable'],
    ['OFF reply not understood', { kind: 'reply', httpStatus: 200, json: { status: 'success', product: {} } } as OffFetch, 'bad_reply'],
  ])('the old copy is shown with its date when refreshing fails: %s', async (_n, off, why) => {
    const { deps } = setup({}, undefined, off, old());
    const r = await run(req({ code: CODE }), deps);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'found', from: 'cache', stale: true, refresh: why });
    expect(r.body.food.imported_at).toBe(old().imported_at);
  });
  it('an old copy is shown when the limit is full or the contact is not set; OFF is not called', async () => {
    const full = setup({ takeSlot: async () => ({ ok: false, reason: 'global', retryAfter: 12 }) }, undefined, undefined, old());
    expect((await run(req({ code: CODE }), full.deps)).body).toMatchObject({ status: 'found', stale: true, refresh: 'rate_limited' });
    const none = setup({}, {}, undefined, old());
    expect((await run(req({ code: CODE }), none.deps)).body).toMatchObject({ status: 'found', stale: true, refresh: 'not_configured' });
    expect(none.calls.fetchOff).toEqual([]);
  });
  it('a read failure is 500', async () => {
    const { deps } = setup({ readStored: async () => { throw new Error('db'); } });
    expect((await run(req({ code: CODE }), deps)).status).toBe(500);
  });
});

describe('settings and limits', () => {
  it('without OFF_CONTACT OFF is not asked: "not_configured"', async () => {
    const { deps, calls } = setup({}, {});
    const r = await run(req({ code: CODE }), deps);
    expect(r.status).toBe(503);
    expect(r.body.status).toBe('not_configured');
    expect(calls.fetchOff).toEqual([]);
    expect(calls.takeSlot).toEqual([]);
  });
  it.each(['global', 'user', 'repeat'] as const)('limit "%s" is 429 with the wait and no request', async (scope) => {
    const { deps, calls } = setup({ takeSlot: async () => ({ ok: false, reason: scope, retryAfter: 7 }) });
    const r = await run(req({ code: CODE }), deps);
    expect(r.status).toBe(429);
    expect(r.body).toEqual({ status: 'rate_limited', scope, retry_after: 7 });
    expect(calls.fetchOff).toEqual([]);
  });
  it('a failing limit check is 500, not a free request', async () => {
    const { deps, calls } = setup({ takeSlot: async () => { throw new Error('db'); } });
    expect((await run(req({ code: CODE }), deps)).status).toBe(500);
    expect(calls.fetchOff).toEqual([]);
  });
  it('the settings are read with bounds', () => {
    const c = readConfig(env({ OFF_GLOBAL_PER_MIN: '99', OFF_USER_PER_MIN: '0', OFF_REPEAT_SECONDS: 'x' }));
    expect(c).toMatchObject({ globalPerMin: 10, userPerMin: 4, repeatSeconds: 5, timeoutMs: 8000, cacheDays: 30 });
    expect(readConfig(env({ OFF_GLOBAL_PER_MIN: '12' })).globalPerMin).toBe(12);
    expect(readConfig(env({})).allowedOrigins).toEqual([ORIGIN]);
  });
  it('the contact must be an e-mail or an https address and is never in the code', () => {
    expect(cleanContact('a@b.lt')).toBe('a@b.lt');
    expect(cleanContact(' https://example.test/c ')).toBe('https://example.test/c');
    for (const bad of ['', undefined, 'a b@c.lt', 'a@b', 'x\r\nY: z', '<a@b.lt>', 'http://x.test', 'a'.repeat(120) + '@b.lt']) expect(cleanContact(bad as string | undefined)).toBe('');
    expect(userAgent(readConfig(env({ OFF_CONTACT: 'a@b.lt' })))).toBe(`EATnTRAIN/${APP_VERSION} (a@b.lt)`);
  });
});

describe('OFF failures are told apart', () => {
  it.each(['timeout', 'network', 'server_error', 'off_limit', 'blocked', 'redirect', 'too_big', 'not_json', 'http_other'] as const)('%s: 502 off_unavailable, once, no retry', async (reason) => {
    const { deps, calls } = setup({}, undefined, { kind: 'unavailable', reason, httpStatus: null });
    const r = await run(req({ code: CODE }), deps);
    expect(r.status).toBe(502);
    expect(r.body).toEqual({ status: 'off_unavailable', reason });
    expect(calls.fetchOff).toHaveLength(1);
    expect(calls.saved).toEqual([]);
  });
  it('a reply that is not understood is 502 bad_reply and nothing is stored', async () => {
    const j = fx('barilla');
    j.product.schema_version = 2000;
    const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: j });
    const r = await run(req({ code: CODE }), deps);
    expect(r.status).toBe(502);
    expect(r.body.status).toBe('bad_reply');
    expect(calls.saved).toEqual([]);
  });
  it('"not found" is 200, is not stored, and the next scan asks again', async () => {
    const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 404, json: fx('notfound') });
    expect((await run(req({ code: '4770000000015' }), deps)).body).toEqual({ status: 'not_found' });
    expect((await run(req({ code: '4770000000015' }), deps)).body).toEqual({ status: 'not_found' });
    expect(calls.fetchOff).toHaveLength(2);
    expect(calls.saved).toEqual([]);
  });
  it('a drink without a per 100 ml set is "needs_label" with names, not numbers, and is not stored (any app)', async () => {
    for (const [n, c] of [['cola-serving', '5000112637922'], ['heineken', '8712000900045'], ['corona', '75041670']] as const) {
      for (const accepts of [false, true]) {
        const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx(n) });
        const r = await run(req(accepts ? { code: c, accepts_ml: true } : { code: c }), deps);
        expect(r.status).toBe(200);
        expect(r.body).toMatchObject({ status: 'needs_label', why: expect.any(String), name: expect.any(String) });
        expect(JSON.stringify(r.body)).not.toMatch(/kcal|per100|per_100/);
        expect(calls.saved).toEqual([]);
      }
    }
  });
  it('no numbers at all is "no_values"; conflicting numbers are "conflict"; neither is stored', async () => {
    const empty = fx('barilla');
    empty.product.nutrition.aggregated_set.nutrients = {};
    const a = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: empty });
    expect((await run(req({ code: CODE }), a.deps)).body).toMatchObject({ status: 'no_values' });
    const bad = fx('barilla');
    const n = bad.product.nutrition.aggregated_set.nutrients;
    n.sugars.value = 99;
    n.carbohydrates.value = 10;
    const b = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: bad });
    expect((await run(req({ code: CODE }), b.deps)).body).toMatchObject({ status: 'conflict' });
    expect(a.calls.saved).toEqual([]);
    expect(b.calls.saved).toEqual([]);
  });
  it('a product without a name is "needs_label" (no_name)', async () => {
    const j = fx('barilla');
    for (const k of ['product_name_lt', 'product_name', 'product_name_en', 'generic_name']) delete j.product[k];
    const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: j });
    expect((await run(req({ code: CODE }), deps)).body).toMatchObject({ status: 'needs_label', why: 'no_name' });
    expect(calls.saved).toEqual([]);
  });
});

describe('known product without numbers, and warnings', () => {
  it('no nutrition block: "no_values" with the name and the maker, nothing stored', async () => {
    const j = fx('barilla');
    delete j.product.nutrition;
    const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: j });
    const r = await run(req({ code: CODE }), deps);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: 'no_values', name: 'Spaghetti Nº5', brand: 'Barilla' });
    expect(calls.saved).toEqual([]);
  });
  it('success_with_warnings is used; the log has only the state and the count', async () => {
    const j = fx('barilla');
    j.status = 'success_with_warnings';
    j.warnings = [{ message: 'secret text', field: 'x' }];
    const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: j });
    const r = await run(req({ code: CODE }), deps);
    expect(r.body).toMatchObject({ status: 'found', from: 'off' });
    const last = calls.logs[calls.logs.length - 1];
    expect(last).toMatchObject({ off_status: 'success_with_warnings', off_warnings: 1 });
    expect(JSON.stringify(calls.logs)).not.toContain('secret text');
  });
  it('success_with_errors and failure are not used', async () => {
    for (const status of ['success_with_errors', 'failure']) {
      const j = fx('barilla');
      j.status = status;
      const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: j });
      expect((await run(req({ code: CODE }), deps)).status).toBe(502);
      expect(calls.saved).toEqual([]);
    }
  });
  it('ice cream with "500 ml" in the text is stored from its 100 g values; the cola and the almond drink are drinks (found only for an app that knows ml)', async () => {
    const ice = fx('barilla');
    ice.product.quantity = '500 ml';
    ice.product.nutrition.input_sets = ice.product.nutrition.input_sets.filter((x: any) => x.per === '100g');
    const a = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: ice });
    expect((await run(req({ code: CODE }), a.deps)).body).toMatchObject({ status: 'found', food: { basis: 'g' } });
    for (const [n, c] of [['cola', '5449000000996'], ['almond', '5411188112709']]) {
      const b = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx(n) });
      expect((await run(req({ code: c }), b.deps)).body).toMatchObject({ status: 'needs_label', why: 'liquid' });
      const c2 = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx(n) });
      expect((await run(req({ code: c, accepts_ml: true }), c2.deps)).body).toMatchObject({ status: 'found', food: { basis: 'ml' } });
    }
  });
  it('kJ and sodium with "~": the derived marks and the qualifiers are both stored', async () => {
    const j = fx('barilla');
    const n = j.product.nutrition.aggregated_set.nutrients;
    delete n['energy-kcal'];
    delete n.salt;
    n['energy-kj'] = { value: 1500, unit: 'kJ', modifier: '~', source: 'packaging', source_per: '100g' };
    n.sodium = { value: 0.4, unit: 'g', modifier: '<', source: 'packaging', source_per: '100g' };
    const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: j });
    await run(req({ code: CODE }), deps);
    expect(calls.saved[0].value_marks).toMatchObject({ kcal: 'from_kj', kcal_qualifier: '~', salt: 'from_sodium', salt_qualifier: '<' });
  });
});

describe('a product that is found', () => {
  it('is stored with source, licence and marks, and answered with the stored row', async () => {
    const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx('nutella') });
    const r = await run(req({ code: '3017620422003' }), deps);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'found', from: 'off', stale: false, refresh: null });
    const w = calls.saved[0];
    expect(w).toMatchObject({ barcode: '3017620422003', license: LICENSE, source_url: 'https://world.openfoodfacts.org/product/3017620422003', import_batch: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', imported_at: new Date(NOW).toISOString() });
    expect(w.kcal_per100).toBe(539);
    expect(w.name).toBe('Nutella');
    expect(Object.values(w.value_marks).every((m) => ['<', '<=', '~', '>=', '>', 'from_kj', 'from_sodium'].includes(m))).toBe(true);
    expect(JSON.stringify(w.value_marks).length).toBeLessThanOrEqual(300);
    expect(r.body.food.marks).toEqual(w.value_marks);
    expect(calls.takeSlot).toEqual([`${USER}:3017620422003`]);
  });
  it('a failed save keeps nothing and is 500', async () => {
    const { deps } = setup({ saveStored: async () => { throw new Error('db'); } });
    expect((await run(req({ code: CODE }), deps)).status).toBe(500);
  });
  it('the log never holds the code, the name or the person', async () => {
    const { deps, calls } = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx('nutella') });
    await run(req({ code: '3017620422003' }), deps);
    await run(req({ code: '8076800195058' }), deps);
    const all = JSON.stringify(calls.logs);
    expect(all).not.toContain('3017620422003');
    expect(all).not.toContain('8076800195058');
    expect(all).not.toContain('Nutella');
    expect(all).not.toContain(USER);
    expect(all).not.toContain('owner@example.test');
  });
});

describe('the request to Open Food Facts', () => {
  const cfg = readConfig(env({ OFF_CONTACT: 'owner@example.test' }));
  const okRes = (body: string, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers });

  it('the address is fixed and only digits get in', () => {
    expect(offUrl('8076800195057')).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v3\.6\/product\/8076800195057\.json\?fields=[a-z_,]+$/);
    for (const bad of ['../x', '8076800195057/../1', '80768001950a7', '123', '', '8076800195057?x=1', 'a.evil.test#']) expect(() => offUrl(bad)).toThrow();
  });
  it('sends the User-Agent with the contact, does not follow redirects, asks once', async () => {
    const f = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(async () => okRes('{"a":1}'));
    const r = await fetchOff(CODE, cfg, f);
    expect(r).toEqual({ kind: 'reply', httpStatus: 200, json: { a: 1 } });
    expect(f).toHaveBeenCalledTimes(1);
    const init = f.mock.calls[0][1];
    expect(init.headers['user-agent']).toBe(`EATnTRAIN/${APP_VERSION} (owner@example.test)`);
    expect(init.redirect).toBe('manual');
  });
  it('a 404 with a body is a reply (not found); other codes are told apart', async () => {
    const one = (status: number, body = '{}') => fetchOff(CODE, cfg, async () => okRes(body, status));
    expect((await one(404)).kind).toBe('reply');
    expect(await one(429)).toMatchObject({ kind: 'unavailable', reason: 'off_limit' });
    expect(await one(403)).toMatchObject({ reason: 'blocked' });
    expect(await one(401)).toMatchObject({ reason: 'blocked' });
    expect(await one(503)).toMatchObject({ reason: 'server_error' });
    expect(await one(302)).toMatchObject({ reason: 'redirect' });
    expect(await one(418)).toMatchObject({ reason: 'http_other' });
    expect(await one(200, 'oops')).toMatchObject({ reason: 'not_json' });
  });
  it('an answer that is too big is not read', async () => {
    const big = JSON.stringify({ x: 'a'.repeat(cfg.maxReplyBytes + 10) });
    expect(await fetchOff(CODE, cfg, async () => okRes(big))).toMatchObject({ reason: 'too_big' });
    expect(await fetchOff(CODE, cfg, async () => okRes('{}', 200, { 'content-length': String(cfg.maxReplyBytes + 1) }))).toMatchObject({ reason: 'too_big' });
  });
  it('a network error and a time out are told apart', async () => {
    expect(await fetchOff(CODE, cfg, async () => { throw new TypeError('fail'); })).toMatchObject({ reason: 'network' });
    const slow: FetchLike = (_u, init) => new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))));
    expect(await fetchOff(CODE, { ...cfg, timeoutMs: 20 }, slow)).toMatchObject({ reason: 'timeout' });
  });
});

describe('copies of domain files', () => {
  it.each(['barcode', 'nutrient-input', 'off-values', 'volume'])('the function copy of %s is byte-identical to src/domain', (name) => {
    expect(readFileSync(`supabase/functions/barcode-lookup/${name}.ts`, 'utf8')).toBe(readFileSync(`src/domain/${name}.ts`, 'utf8'));
  });
  it('the conversion constants equal the label ones', () => {
    expect(OFF_KJ).toBe(KCAL_PER_KJ);
    expect(OFF_SALT).toBe(SALT_PER_SODIUM);
  });
  it('the contact address is nowhere in the function code', () => {
    for (const f of ['config', 'handler', 'index', 'off-client', 'off-reply']) {
      expect(readFileSync(`supabase/functions/barcode-lookup/${f}.ts`, 'utf8')).not.toMatch(/[\w.+-]+@(?!example)[\w-]+\.[a-z]{2,}/i);
    }
  });
});

describe('1.3b: a drink in ml is given only to an app that says it knows ml', () => {
  const REDBULL = '9002490100070';
  const drinkRow = (over: Partial<OffFoodRow> = {}) => stored({ barcode: REDBULL, name: 'Red Bull', basis: 'ml', package_ml: 250, serving_ml: 250, kcal_per100: 46, carbs_g_per100: 11, protein_g_per100: 0, fat_g_per100: 0, ...over });
  const fresh = (accepts: unknown) => {
    const t = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx('redbull') });
    return { ...t, ask: () => run(req(accepts === undefined ? { code: REDBULL } : { code: REDBULL, accepts_ml: accepts }), t.deps) };
  };

  it('the new app gets the 100 ml values, the pack and the unit', async () => {
    const t = fresh(true);
    const r = await t.ask();
    expect(r.body).toMatchObject({ status: 'found', from: 'off', food: { basis: 'ml', package_ml: 250, serving_ml: 250, per100: { kcal: 46, carbs: 11 }, serving_g: null } });
    expect(t.calls.saved).toHaveLength(1);
    expect(t.calls.saved[0]).toMatchObject({ basis: 'ml', package_ml: 250, serving_ml: 250, serving_g: null, kcal_per100: 46, extra_nutrients: {} });
  });
  it('an old app (no flag, or anything but the boolean true) gets "needs_label" with names only; the drink is still stored for later', async () => {
    for (const flag of [undefined, false, 'true', 1, null, 'yes']) {
      const t = fresh(flag);
      const r = await t.ask();
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ status: 'needs_label', why: 'liquid', name: 'red bull 250cl', brand: 'Red Bull' });
      expect(JSON.stringify(r.body)).not.toMatch(/kcal|per100|basis|46/);
      expect(t.calls.saved).toHaveLength(1);
      expect(t.calls.logs.at(-1)).toMatchObject({ outcome: 'needs_label', why: 'liquid', old_app: true });
    }
  });
  it('an OLD app with a drink already stored (a young copy): needs_label, no numbers, no request to OFF', async () => {
    const { deps, calls } = setup({}, undefined, undefined, drinkRow());
    const r = await run(req({ code: REDBULL }), deps);
    expect(r.body).toEqual({ status: 'needs_label', why: 'liquid', name: 'Red Bull', brand: null });
    expect(calls.fetchOff).toEqual([]);
    expect(calls.takeSlot).toEqual([]);
  });
  it('the new app gets the same stored drink as found, from the cache', async () => {
    const { deps, calls } = setup({}, undefined, undefined, drinkRow());
    const r = await run(req({ code: REDBULL, accepts_ml: true }), deps);
    expect(r.body).toMatchObject({ status: 'found', from: 'cache', stale: false, food: { basis: 'ml', package_ml: 250 } });
    expect(calls.fetchOff).toEqual([]);
  });
  it('a drink whose copy is too old and cannot be refreshed: an old app still gets needs_label, a new app the old copy with its date', async () => {
    const old = drinkRow({ imported_at: new Date(NOW - 45 * 86_400_000).toISOString() });
    const a = setup({}, { OFF_CONTACT: '' }, undefined, old);
    expect((await run(req({ code: REDBULL }), a.deps)).body).toMatchObject({ status: 'needs_label', why: 'liquid' });
    const b = setup({}, { OFF_CONTACT: '' }, undefined, old);
    expect((await run(req({ code: REDBULL, accepts_ml: true }), b.deps)).body).toMatchObject({ status: 'found', stale: true, refresh: 'not_configured', food: { basis: 'ml' } });
  });
  it('food is unchanged for every app (grams, serving in grams, no ml fields filled)', async () => {
    for (const body of [{ code: CODE }, { code: CODE, accepts_ml: true }]) {
      const { deps, calls } = setup();
      const r = await run(req(body), deps);
      expect(r.body).toMatchObject({ status: 'found', food: { basis: 'g', package_ml: null, serving_ml: null } });
      expect(calls.saved[0]).toMatchObject({ basis: 'g', package_ml: null, serving_ml: null, extra_nutrients: {} });
    }
  });
  it('a drink with alcohol is stored with the ethanol and the marks', async () => {
    const t = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx('absolut') });
    const r = await run(req({ code: '7312040017072', accepts_ml: true }), t.deps);
    expect(r.body).toMatchObject({ status: 'found', food: { basis: 'ml', alcohol_g: 31.56, package_ml: 500 } });
    expect(t.calls.saved[0]).toMatchObject({ extra_nutrients: { alcohol_g: 31.56 }, value_marks: { alcohol: 'from_abv' } });
  });
  it('a product that was a food and is now read as a drink is written whole (unit, all values, pack) in one write', async () => {
    const t = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx('redbull') }, stored({ barcode: REDBULL, imported_at: new Date(NOW - 45 * 86_400_000).toISOString(), serving_g: 250 }));
    await run(req({ code: REDBULL, accepts_ml: true }), t.deps);
    expect(t.calls.saved).toHaveLength(1);
    const w = t.calls.saved[0] as any;
    expect(w).toMatchObject({ basis: 'ml', serving_g: null, package_ml: 250, kcal_per100: 46 });
    for (const k of ['kcal_per100', 'protein_g_per100', 'fat_g_per100', 'carbs_g_per100', 'fiber_g_per100', 'sugar_g_per100', 'sat_fat_g_per100', 'salt_g_per100', 'value_marks', 'extra_nutrients', 'package_ml', 'serving_ml', 'serving_g']) {
      expect(k in w).toBe(true);
    }
  });
  it('Corona (the two sets disagree) and Heineken are needs_label for every app, and nothing is stored', async () => {
    for (const [n, c] of [['corona', '75041670'], ['heineken', '8712000900045']]) {
      const t = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx(n) });
      const r = await run(req({ code: c, accepts_ml: true }), t.deps);
      expect(r.body).toMatchObject({ status: 'needs_label' });
      expect(t.calls.saved).toEqual([]);
    }
  });
  it('the cocoa powder is a food for every app', async () => {
    for (const body of [{ code: '8445290133403' }, { code: '8445290133403', accepts_ml: true }]) {
      const t = setup({}, undefined, { kind: 'reply', httpStatus: 200, json: fx('nesquik') });
      const r = await run(req(body), t.deps);
      expect(r.body.status).not.toBe('found');
      expect(JSON.stringify(r.body)).not.toMatch(/"basis":"ml"/);
    }
  });
});
