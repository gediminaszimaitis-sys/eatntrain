/** @jest-environment node */
// The Edge Function health-import: the whole request with a fake database function, clock and log.
import { DEFAULT_CONFIG } from '../../supabase/functions/health-import/config.ts';
import { sha256Hex } from '../../supabase/functions/health-import/hash.ts';
import { handle, SOURCE, type Deps, type DbRecord, type ImportAnswer } from '../../supabase/functions/health-import/handler.ts';

const KEY_ID = 'AbCd_-12';
const SECRET = 'S3cr3t_part-' + 'x'.repeat(40); // 52 chars, base64url
const KEY = `eth_${KEY_ID}_${SECRET}`;
const URL = 'https://example.test/functions/v1/health-import';
const NOW = Date.parse('2026-12-25T12:00:00Z');

type Call = { keyId: string; keyHash: string; records: DbRecord[] };
function setup(over: Partial<Deps> = {}, answer: ImportAnswer | ((c: Call) => ImportAnswer | Promise<ImportAnswer>) = { ok: true, inserted: 0, duplicates: 0, rejected: [] }) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const logs: Record<string, unknown>[] = [];
  const deps: Deps = {
    config: DEFAULT_CONFIG,
    importRecords: async (keyId, keyHash, records) => {
      const c = { keyId, keyHash, records };
      calls.push(c);
      return typeof answer === 'function' ? answer(c) : answer;
    },
    now: () => NOW, // a frozen clock: every refusal must be told to wait the whole minimum
    sleep: async (ms) => { sleeps.push(ms); },
    log: (e) => logs.push(e),
    ...over,
  };
  return { deps, calls, sleeps, logs };
}

const post = (body: unknown, headers: Record<string, string> = { authorization: `Bearer ${KEY}` }, method = 'POST') =>
  new Request(URL, { method, headers: { 'content-type': 'application/json', ...headers }, body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
const json = async (r: Response) => ({ status: r.status, body: await r.json() });
const rec = (over: Record<string, unknown> = {}) => ({ kind: 'weight', value: 84.3, unit: 'kg', date: '2026-12-25T08:30:00+02:00', ...over });

describe('the rules of the request, in order', () => {
  it('a request with an Origin header (a web page) is refused before anything else, also a pre-flight', async () => {
    const t = setup();
    for (const method of ['POST', 'OPTIONS', 'GET']) {
      const r = await handle(new Request(URL, { method, headers: { origin: 'https://evil.example', authorization: `Bearer ${KEY}` }, body: method === 'POST' ? '{}' : undefined }), t.deps);
      expect(await json(r)).toEqual({ status: 403, body: { error: 'forbidden_origin' } });
    }
    // even our own address: this function is not for web pages
    const own = await handle(new Request(URL, { method: 'POST', headers: { origin: 'https://eatntrain.ntx-crm.workers.dev', authorization: `Bearer ${KEY}` }, body: '{"records":[]}' }), t.deps);
    expect(own.status).toBe(403);
    expect(own.headers.get('access-control-allow-origin')).toBeNull();
    expect(t.calls).toHaveLength(0);
  });

  it('only POST', async () => {
    const t = setup();
    for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
      expect(await json(await handle(post({}, undefined, method), t.deps))).toEqual({ status: 405, body: { error: 'method_not_allowed' } });
    }
    expect(t.calls).toHaveLength(0);
  });

  it('a body over the size cap is refused, by the declared length and by the real length', async () => {
    const t = setup();
    const big = JSON.stringify({ records: [], pad: 'x'.repeat(DEFAULT_CONFIG.maxBodyBytes) });
    expect(await json(await handle(post(big, { authorization: `Bearer ${KEY}`, 'content-length': String(big.length) }), t.deps))).toEqual({ status: 413, body: { error: 'too_large' } });
    expect((await handle(post(big), t.deps)).status).toBe(413); // no declared length
    // bytes, not characters: 40 000 two-byte letters are 80 000 bytes
    const wide = JSON.stringify({ records: [], pad: 'ž'.repeat(40_000) });
    expect((await handle(post(wide), t.deps)).status).toBe(413);
    expect(t.calls).toHaveLength(0);
  });

  it('a body that is not JSON is 400 bad_request, before the key is looked at', async () => {
    const t = setup();
    expect(await json(await handle(post('not json {'), t.deps))).toEqual({ status: 400, body: { error: 'bad_request' } });
    expect(await json(await handle(post(''), t.deps))).toEqual({ status: 400, body: { error: 'bad_request' } });
    expect(t.calls).toHaveLength(0);
  });
});

describe('the key', () => {
  const GOOD_BODY = { records: [rec()] };
  const refusals: [string, () => Request, Partial<Call> | null][] = [
    ['no Authorization header', () => post(GOOD_BODY, {}), null],
    ['not a Bearer header', () => post(GOOD_BODY, { authorization: `Basic ${KEY}` }), null],
    ['a Bearer with something that is not a key', () => post(GOOD_BODY, { authorization: 'Bearer hello' }), null],
    ['a key with a short random part', () => post(GOOD_BODY, { authorization: `Bearer eth_${KEY_ID}_${'x'.repeat(42)}` }), null],
    ['a key with a key_id of the wrong length', () => post(GOOD_BODY, { authorization: `Bearer eth_${KEY_ID}1_${SECRET}` }), null],
    ['a key with a character that is not base64url', () => post(GOOD_BODY, { authorization: `Bearer eth_${KEY_ID}_${SECRET}!` }), null],
    ['a well-formed key the database does not know / that is wrong / revoked (the database says unauthorized)', () => post(GOOD_BODY), { keyId: KEY_ID }],
  ];

  it('every kind of refusal gets the IDENTICAL 401 {error:"unauthorized"} and waits the whole minimum first', async () => {
    const answers: unknown[] = [];
    for (const [, make] of refusals) {
      const t = setup({}, { ok: false, reason: 'unauthorized' });
      const r = await handle(make(), t.deps);
      answers.push({ ...(await json(r)), headers: [...r.headers.entries()].sort() });
      expect(t.sleeps).toEqual([DEFAULT_CONFIG.minAuthFailMs]); // the frozen clock: the whole 400 ms is waited
      expect(t.calls).toHaveLength(1); // the same work for all: one database call
      // a malformed key sends nothing; a well-formed one sends its records, and the database writes nothing for a key it refuses
      if (!make().headers.get('authorization')?.includes(KEY_ID)) expect(t.calls[0].records).toEqual([]);
    }
    for (const a of answers) expect(a).toEqual(answers[0]);
    expect((answers[0] as { status: number; body: unknown }).status).toBe(401);
    expect((answers[0] as { body: unknown }).body).toEqual({ error: 'unauthorized' });
  });

  it('malformed keys are looked up as a dummy key, the real key_id is never used for them', async () => {
    const t = setup({}, { ok: false, reason: 'unauthorized' });
    await handle(post(GOOD_BODY, { authorization: 'Bearer hello' }), t.deps);
    expect(t.calls[0].keyId).toBe('00000000');
    expect(t.calls[0].keyHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('even if the database said "ok" for a malformed key, the answer is still 401 (it cannot happen, but the handler does not trust it)', async () => {
    const t = setup({}, { ok: true, inserted: 5, duplicates: 0, rejected: [] });
    const r = await handle(post(GOOD_BODY, { authorization: 'Bearer hello' }), t.deps);
    expect(r.status).toBe(401);
    expect(t.calls[0].records).toEqual([]);
  });

  it('the key is taken ONLY from the Authorization header: not from the address, not from the body', async () => {
    const t = setup({}, { ok: false, reason: 'unauthorized' });
    const inUrl = new Request(`${URL}?key=${KEY}&token=${KEY}&apikey=${KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ records: [rec()] }) });
    expect((await handle(inUrl, t.deps)).status).toBe(401);
    expect(await handle(post({ records: [rec()], key: KEY, token: KEY, authorization: KEY }, {}), t.deps).then((r) => r.status)).toBe(401);
    expect(t.calls.every((c) => c.keyId === '00000000')).toBe(true);
  });

  it('a good key: the database gets key_id and the SHA-256 hex of the WHOLE key (not of the random part)', async () => {
    const t = setup();
    await handle(post(GOOD_BODY), t.deps);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0].keyId).toBe(KEY_ID);
    expect(t.calls[0].keyHash).toBe(await sha256Hex(KEY));
    expect(t.calls[0].keyHash).not.toBe(await sha256Hex(SECRET));
    expect(t.sleeps).toEqual([]); // a good request does not wait
  });

  it('a bad body is only told to a good key; to anyone else it is the same 401', async () => {
    const bad = { not_records: 1 };
    const good = setup();
    expect(await json(await handle(post(bad), good.deps))).toEqual({ status: 400, body: { error: 'bad_request' } });
    expect(good.calls[0].records).toEqual([]); // the key was checked with nothing to write
    const stranger = setup({}, { ok: false, reason: 'unauthorized' });
    expect(await json(await handle(post(bad), stranger.deps))).toEqual({ status: 401, body: { error: 'unauthorized' } });
    expect(stranger.sleeps).toEqual([400]);
    // more than 100 records: the same
    const many = { records: Array.from({ length: 101 }, () => rec()) };
    const g2 = setup();
    expect(await json(await handle(post(many), g2.deps))).toEqual({ status: 413, body: { error: 'too_many_records' } });
    expect(g2.calls[0].records).toEqual([]);
    const s2 = setup({}, { ok: false, reason: 'unauthorized' });
    expect((await handle(post(many), s2.deps)).status).toBe(401);
    // a body that is a list, or null, or a number
    for (const b of [[], null, 5, 'x']) expect((await handle(post(JSON.stringify(b)), setup().deps)).status).toBe(400);
  });
});

describe('the answer of the database', () => {
  it('ok: the counts are passed on; nothing else is', async () => {
    const t = setup({}, { ok: true, inserted: 2, duplicates: 1, rejected: [] });
    expect(await json(await handle(post({ records: [rec(), rec({ kind: 'water', value: 250, unit: 'ml' }), rec({ value: 85 })] }), t.deps))).toEqual({
      status: 200,
      body: { inserted: 2, duplicates: 1, rejected: [], skipped_own: 0 },
    });
  });

  it('daily_limit -> 429, too_many_records -> 413, anything else (also an answer of a shape nobody knows) -> 500; none of it names the reason', async () => {
    expect(await json(await handle(post({ records: [rec()] }), setup({}, { ok: false, reason: 'daily_limit' }).deps))).toEqual({ status: 429, body: { error: 'daily_limit' } });
    expect(await json(await handle(post({ records: [rec()] }), setup({}, { ok: false, reason: 'too_many_records' }).deps))).toEqual({ status: 413, body: { error: 'too_many_records' } });
    expect(await json(await handle(post({ records: [rec()] }), setup({}, { ok: false, reason: 'bad_request' }).deps))).toEqual({ status: 500, body: { error: 'failed' } });
    expect((await handle(post({ records: [rec()] }), setup({}, { weird: true } as unknown as ImportAnswer).deps)).status).toBe(500);
  });

  it('the database cannot be reached, or has no such function yet: 503 {error:"unavailable"} and nothing about why', async () => {
    const boom = setup({ importRecords: async () => { throw new Error('function public.health_import(text, text, jsonb) does not exist ' + KEY); } });
    const r = await handle(post({ records: [rec()] }), boom.deps);
    expect(await json(r)).toEqual({ status: 503, body: { error: 'unavailable' } });
    // also for a key that is malformed (the same work is done, the same trouble shows)
    expect((await handle(post({ records: [rec()] }, { authorization: 'Bearer hello' }), boom.deps)).status).toBe(503);
    expect(JSON.stringify(boom.logs)).not.toContain('does not exist');
  });

  it('the places of the database\'s own rejections are turned back into places in the sender\'s list (own rejections and skipped ones shift them)', async () => {
    // sender's list: 0 ok, 1 bad unit (own), 2 own source (skipped), 3 database rejects, 4 ok, 5 bad date (own), 6 database rejects
    const list = [
      rec(),
      rec({ unit: 'ml' }),
      rec({ source_name: 'EATnTRAIN' }),
      rec({ date: '2000-01-01T00:00:00Z' }),
      rec({ kind: 'water', value: 250, unit: 'ml' }),
      rec({ date: 'yesterday' }),
      rec({ value: 90 }),
    ];
    const t = setup({}, (c) => {
      expect(c.records).toHaveLength(4); // only the four that can be sent
      return { ok: true, inserted: 2, duplicates: 0, rejected: [{ index: 1, reason: 'date_out_of_range' }, { index: 3, reason: 'amount_out_of_range' }] };
    });
    expect(await json(await handle(post({ records: list }), t.deps))).toEqual({
      status: 200,
      body: {
        inserted: 2,
        duplicates: 0,
        rejected: [{ index: 1, reason: 'bad_unit' }, { index: 3, reason: 'date_out_of_range' }, { index: 5, reason: 'bad_date' }, { index: 6, reason: 'amount_out_of_range' }],
        skipped_own: 1,
      },
    });
  });

  it('a nonsense rejection index from the database is dropped, not passed on', async () => {
    const t = setup({}, { ok: true, inserted: 0, duplicates: 0, rejected: [{ index: 99, reason: 'x' }, { index: -1, reason: 'y' }, { index: 0, reason: 'bad_source' }] });
    const r = await json(await handle(post({ records: [rec()] }), t.deps));
    expect(r.body.rejected).toEqual([{ index: 0, reason: 'bad_source' }]);
  });
});

describe('records', () => {
  it('the exact payload for the database: kind, whole amount, UTC moment to the second, source, duplicate key', async () => {
    const t = setup();
    await handle(
      post({
        records: [
          rec({ value: '84,3', unit: 'KG', date: '2026-12-25T08:30:45.987+02:00' }),
          rec({ kind: 'water', value: 0.33, unit: 'L', date: '2026-12-25T23:59:59Z' }),
          rec({ value: 185, unit: 'lbs', date: '2026-07-01T00:30:00+03:00' }),
          rec({ kind: 'water', value: 8, unit: 'fl oz', date: '2026-12-25 10:00:00+0200' }),
          rec({ value: 80000, unit: 'g', date: '2026-12-25T10:00Z' }),
          rec({ kind: 'Weight ', value: 70, unit: 'kg', date: '2026-12-25T10:00:00Z' }),
        ],
      }),
      t.deps,
    );
    const at = (iso: string) => Date.parse(iso) / 1000;
    expect(t.calls[0].records).toEqual([
      { kind: 'weight', amount: 84300, measured_at: '2026-12-25T06:30:45Z', source: SOURCE, external_key: `weight:${at('2026-12-25T06:30:45Z')}:84300` },
      { kind: 'water', amount: 330, measured_at: '2026-12-25T23:59:59Z', source: SOURCE, external_key: `water:${at('2026-12-25T23:59:59Z')}:330` },
      { kind: 'weight', amount: 83915, measured_at: '2026-06-30T21:30:00Z', source: SOURCE, external_key: `weight:${at('2026-06-30T21:30:00Z')}:83915` },
      { kind: 'water', amount: 237, measured_at: '2026-12-25T08:00:00Z', source: SOURCE, external_key: `water:${at('2026-12-25T08:00:00Z')}:237` },
      { kind: 'weight', amount: 80000, measured_at: '2026-12-25T10:00:00Z', source: SOURCE, external_key: `weight:${at('2026-12-25T10:00:00Z')}:80000` },
      { kind: 'weight', amount: 70000, measured_at: '2026-12-25T10:00:00Z', source: SOURCE, external_key: `weight:${at('2026-12-25T10:00:00Z')}:70000` },
    ]);
  });

  it('the duplicate key is made from the NORMALIZED values: the same weight in kg, lb-equivalent grams or with a comma is the same key', async () => {
    const t = setup();
    await handle(post({ records: [rec({ value: 84.3, unit: 'kg' }), rec({ value: '84,3', unit: 'kg' }), rec({ value: 84300, unit: 'g' }), rec({ value: 84.3004, unit: 'kg' }),
      rec({ date: '2026-12-25T08:30:00.9+02:00' }), rec({ date: '2026-12-25T06:30:00Z' })] }), t.deps);
    const keys = t.calls[0].records.map((r) => r.external_key);
    expect(new Set(keys).size).toBe(1);
    // another amount or another second is another key
    const t2 = setup();
    await handle(post({ records: [rec(), rec({ value: 84.4 }), rec({ date: '2026-12-25T08:30:01+02:00' }), rec({ kind: 'water', value: 84300, unit: 'g' })] }), t2.deps);
    expect(t2.calls[0].records.map((r) => r.external_key).length).toBe(3); // the water-in-grams record is rejected on its own
    expect(new Set(t2.calls[0].records.map((r) => r.external_key)).size).toBe(3);
  });

  it('a sample id makes the duplicate key id:<id>', async () => {
    const t = setup();
    await handle(post({ records: [rec({ id: ' A1B2-C3 ' }), rec({ id: 'A1B2-C3', value: 99 }), rec({ id: 'x'.repeat(100) })] }), t.deps);
    expect(t.calls[0].records.map((r) => r.external_key)).toEqual(['id:A1B2-C3', 'id:A1B2-C3', `id:${'x'.repeat(100)}`]);
    const bad = setup();
    const r = await json(await handle(post({ records: [rec({ id: 'x'.repeat(101) }), rec({ id: '' }), rec({ id: 5 }), rec({ id: null })] }), bad.deps));
    expect(r.body.rejected).toEqual([{ index: 0, reason: 'bad_id' }, { index: 1, reason: 'bad_id' }, { index: 2, reason: 'bad_id' }]); // null = no id
    expect(bad.calls[0].records).toHaveLength(1);
  });

  it('the sender cannot choose the source', async () => {
    const t = setup();
    await handle(post({ records: [rec({ source: 'manual' }), rec({ source: 'apple_health_app' }), rec({ source_name: 'Withings' })] }), t.deps);
    expect(t.calls[0].records.every((r) => r.source === 'apple_health_app' ? false : r.source === SOURCE)).toBe(true);
  });

  it('records written by EATnTRAIN itself are skipped (any case), not sent, and counted', async () => {
    const t = setup();
    const r = await json(await handle(post({ records: [rec({ source_name: 'EATnTRAIN' }), rec({ source_name: 'my eatntrain app' }), rec({ source_name: 'Health' }), rec({ source_name: 5 })] }), t.deps));
    expect(r.body.skipped_own).toBe(2);
    expect(t.calls[0].records).toHaveLength(2);
    // a skipped record is skipped even if it is otherwise broken
    const t2 = setup();
    expect((await json(await handle(post({ records: [{ source_name: 'eatntrain', kind: 'nope' }] }), t2.deps))).body).toEqual({ inserted: 0, duplicates: 0, rejected: [], skipped_own: 1 });
  });

  it('per-record reasons, and the rest is still sent', async () => {
    const t = setup();
    const r = await json(await handle(post({
      records: [
        rec({ kind: 'steps' }), // 0
        rec({ unit: 'oz' }), // 1
        rec({ value: 'abc' }), // 2
        rec({ date: '2026-12-25T08:30:00' }), // 3: no zone
        rec({ value: 10 }), // 4: 10 kg is below 20 kg
        rec({ kind: 'water', value: 6, unit: 'l' }), // 5: above 5000 ml
        'text', // 6
        null, // 7
        [1], // 8
        rec({ kind: 'water', value: 5, unit: 'kg' }), // 9: a mass unit for water
        rec({ value: -80 }), // 10
        rec(), // 11: the only good one
      ],
    }), t.deps));
    expect(r.body.rejected).toEqual([
      { index: 0, reason: 'bad_kind' }, { index: 1, reason: 'bad_unit' }, { index: 2, reason: 'bad_value' }, { index: 3, reason: 'bad_date' },
      { index: 4, reason: 'out_of_range' }, { index: 5, reason: 'out_of_range' }, { index: 6, reason: 'bad_record' }, { index: 7, reason: 'bad_record' },
      { index: 8, reason: 'bad_record' }, { index: 9, reason: 'bad_unit' }, { index: 10, reason: 'bad_value' },
    ]);
    expect(t.calls[0].records).toHaveLength(1);
    expect(JSON.stringify(r.body)).not.toContain('84'); // no value is echoed
  });

  it('exactly 100 records are allowed, 101 are not', async () => {
    const hundred = setup();
    expect((await handle(post({ records: Array.from({ length: 100 }, (_, i) => rec({ date: `2026-12-25T08:${String(i % 60).padStart(2, '0')}:00Z` })) }), hundred.deps)).status).toBe(200);
    expect(hundred.calls[0].records).toHaveLength(100);
  });

  it('an empty list is fine', async () => {
    const t = setup();
    expect(await json(await handle(post({ records: [] }), t.deps))).toEqual({ status: 200, body: { inserted: 0, duplicates: 0, rejected: [], skipped_own: 0 } });
  });
});

describe('the log', () => {
  const SECRETS = [KEY, SECRET, 'S3cr3t_part', 'xxxxxxxxxx'];
  const leaks = (logs: unknown) => SECRETS.filter((s) => JSON.stringify(logs).includes(s));

  it('one line a request, with counts and the public key_id, and no key, hash, header, body or value (success and every error path)', async () => {
    const hash = await sha256Hex(KEY);
    const runs: [Deps, Request][] = [];
    const mk = (answer: ImportAnswer | 'throw', req: Request): [Deps, Request] => {
      const t = setup(answer === 'throw' ? { importRecords: async () => { throw new Error(`boom ${KEY} ${hash}`); } } : {}, answer === 'throw' ? undefined : answer);
      logsOf.push(t.logs);
      return [t.deps, req];
    };
    const logsOf: Record<string, unknown>[][] = [];
    const body = { records: [rec({ id: 'secret-sample-id-777', source_name: 'Secret App 123' })] };
    runs.push(mk({ ok: true, inserted: 1, duplicates: 0, rejected: [] }, post(body)));
    runs.push(mk({ ok: false, reason: 'unauthorized' }, post(body)));
    runs.push(mk({ ok: false, reason: 'daily_limit' }, post(body)));
    runs.push(mk('throw', post(body)));
    runs.push(mk({ ok: true, inserted: 0, duplicates: 0, rejected: [] }, post('not json ' + KEY)));
    runs.push(mk({ ok: true, inserted: 0, duplicates: 0, rejected: [] }, new Request(URL, { method: 'POST', headers: { origin: 'https://x.test', authorization: `Bearer ${KEY}` }, body: '{}' })));
    runs.push(mk({ ok: true, inserted: 0, duplicates: 0, rejected: [] }, post({ nope: 1 })));
    for (const [deps, req] of runs) await handle(req, deps);
    for (const lines of logsOf) {
      expect(lines).toHaveLength(1);
      expect(leaks(lines)).toEqual([]);
      const text = JSON.stringify(lines);
      for (const x of [hash, 'Bearer', 'authorization', 'secret-sample-id-777', 'Secret App 123', '84.3', 'boom']) expect(text).not.toContain(x);
      expect(lines[0].fn).toBe('health-import');
      expect(typeof lines[0].status).toBe('number');
    }
    // the public part of the key shows only for a key the database accepted (and for the errors after that)
    expect(logsOf[0][0]).toMatchObject({ status: 200, key_id: KEY_ID, inserted: 1, duplicates: 0, rejected: 0, skipped_own: 0 });
    expect(logsOf[1][0]).toMatchObject({ status: 401, key_id: null });
    expect(logsOf[3][0]).toMatchObject({ status: 503, key_id: null });
  });
});
