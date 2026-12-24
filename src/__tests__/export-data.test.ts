import { createExportApi, ExportError, type ExportClient, type ExportProgress } from '@/data/export';

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

/** A fake of the database: filters, order and a server cap on a page (like PostgREST's max rows), and a log of the requests. */
function fake(tables: Tables, opts: { cap?: number; fail?: (table: string, call: number) => unknown } = {}) {
  const requests: { table: string; columns: string; ops: string[] }[] = [];
  const counts: Record<string, number> = {};
  const client: ExportClient = {
    from(table) {
      return {
        select(columns) {
          let rows = tables[table] ?? [];
          let size = opts.cap ?? 1000;
          const log = { table, columns, ops: [] as string[] };
          requests.push(log);
          const q: Record<string, unknown> = {};
          q.not = (c: string, op: string, v: unknown) => (log.ops.push(`not ${c} ${op} ${v}`), (rows = rows.filter((r) => r[c] !== null)), q);
          q.gt = (c: string, v: string) => (log.ops.push(`gt ${c}`), (rows = rows.filter((r) => (r[c] as string) > v)), q);
          q.in = (c: string, vs: string[]) => (log.ops.push(`in ${c} ${vs.length}`), (rows = rows.filter((r) => vs.includes(r[c] as string))), q);
          q.order = (c: string) => (log.ops.push(`order ${c}`), (rows = [...rows].sort((a, b) => ((a[c] as string) < (b[c] as string) ? -1 : 1))), q);
          q.limit = (n: number) => (log.ops.push(`limit ${n}`), (size = Math.min(n, size)), q);
          q.retry = () => {
            counts[table] = (counts[table] ?? 0) + 1;
            const failure = opts.fail?.(table, counts[table]);
            if (failure instanceof Error) return Promise.reject(failure);
            if (failure) return Promise.resolve({ data: null, error: failure as { code?: string; message?: string }, status: (failure as { status?: number }).status ?? 500 });
            const cols = columns === '*' ? null : columns.split(',').map((c) => c.trim());
            return Promise.resolve({ data: rows.slice(0, size).map((r) => (cols ? Object.fromEntries(cols.map((c) => [c, r[c]])) : r)), error: null, status: 200 });
          };
          return q as never;
        },
      };
    },
  };
  return { client, requests };
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const base = (): Tables => ({
  log_entries: [
    { id: id(1), user_id: 'u', off_food_id: id(901), reference_food_id: id(801), kcal: null },
    { id: id(2), user_id: 'u', off_food_id: null, reference_food_id: null, kcal: 120 },
  ],
  foods: [{ id: id(10), user_id: 'u' }],
  portions: [
    { id: id(20), user_id: 'u', reference_food_id: id(802) },
    { id: id(21), user_id: null, reference_food_id: id(803) }, // shared USDA portion: not the person's
  ],
  recipes: [],
  recipe_items: [{ id: id(30), off_food_id: id(901), reference_food_id: id(801) }],
  targets: [{ id: id(40), user_id: 'u' }],
  profiles: [{ user_id: id(50) }],
  ai_usage: [{ id: id(60), user_id: 'u' }],
  measurements: [{ id: id(70), user_id: 'u', kind: 'weight', amount: 82400 }, { id: id(71), user_id: 'u', kind: 'water', amount: 250 }],
  off_foods: [{ id: id(901), name: 'OFF' }, { id: id(902), name: 'not used' }],
  reference_foods: [
    { id: id(801), source: 'usda', source_id: '1', name: 'x' },
    { id: id(802), source: 'usda', source_id: '2', name: 'y' },
    { id: id(803), source: 'usda', source_id: '3', name: 'z' },
  ],
});

describe('the export data code', () => {
  it('builds the file from the person\'s own rows; shared tables only for what the rows point at; off_calls is empty', async () => {
    const { client, requests } = fake(base());
    const { json, counts } = await createExportApi(client).build();
    const copy = JSON.parse(json);
    expect(copy.format).toBe('eatntrain-json-copy-1');
    expect(copy.log_entries).toHaveLength(2);
    expect(copy.log_entries[0].kcal).toBeNull(); // unknown stays null
    expect(copy.portions.map((p: Row) => p.id)).toEqual([id(20)]); // the shared USDA portion is left out
    expect(copy.off_foods.map((o: Row) => o.id)).toEqual([id(901)]); // only the one an entry points at
    expect(copy.reference_food_map).toEqual([
      { id: id(801), source: 'usda', source_id: '1' },
      { id: id(802), source: 'usda', source_id: '2' },
    ]); // only id + source + source_id of the USDA foods the person's rows point at (the portion's one too, not the shared portion's)
    expect(copy.off_calls).toEqual([]);
    expect(counts).toMatchObject({ log_entries: 2, foods: 1, portions: 1, recipes: 0, recipe_items: 1, targets: 1, profiles: 1, ai_usage: 1, off_foods: 1, off_calls: 0, measurements: 2 });
    expect(copy.measurements.map((m: Row) => m.amount)).toEqual([82400, 250]); // grams and ml, as stored
    expect(requests.find((r) => r.table === 'portions')!.ops).toContain('not user_id is null');
    expect(requests.filter((r) => r.table === 'reference_foods').every((r) => r.columns === 'id, source, source_id')).toBe(true);
  });

  it('reads a long table page by page until an empty page, even when the server gives fewer rows than asked for', async () => {
    const tables = base();
    tables.log_entries = Array.from({ length: 23 }, (_, i) => ({ id: id(1000 + i), user_id: 'u', off_food_id: null, reference_food_id: null }));
    const { client, requests } = fake(tables, { cap: 5 });
    const { json } = await createExportApi(client).build();
    const ids = JSON.parse(json).log_entries.map((r: Row) => r.id);
    expect(ids).toHaveLength(23);
    expect(new Set(ids).size).toBe(23); // no row twice, none missing
    expect(requests.filter((r) => r.table === 'log_entries')).toHaveLength(6); // 5+5+5+5+3, then the empty page
    expect(requests.filter((r) => r.table === 'log_entries').every((r) => r.ops.includes('order id') && r.ops.includes('limit 1000'))).toBe(true);
  });

  it('asks for the shared rows in batches of at most 100 ids', async () => {
    const tables = base();
    tables.log_entries = Array.from({ length: 250 }, (_, i) => ({ id: id(2000 + i), user_id: 'u', off_food_id: id(5000 + i), reference_food_id: null }));
    tables.off_foods = Array.from({ length: 250 }, (_, i) => ({ id: id(5000 + i) }));
    tables.recipe_items = [];
    const { client, requests } = fake(tables);
    const { counts } = await createExportApi(client).build();
    expect(counts.off_foods).toBe(250);
    expect(requests.filter((r) => r.table === 'off_foods').map((r) => r.ops.find((o) => o.startsWith('in ')))).toEqual(['in id 100', 'in id 100', 'in id 50']);
  });

  it('an empty account still gives a file: every table empty, no request for shared rows', async () => {
    const { client, requests } = fake({});
    const { json, counts } = await createExportApi(client).build();
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
    expect(JSON.parse(json).format).toBe('eatntrain-json-copy-1');
    expect(requests.some((r) => r.table === 'off_foods' || r.table === 'reference_foods')).toBe(false);
  });

  it('reports progress, and the steps add up', async () => {
    const { client } = fake(base());
    const seen: ExportProgress[] = [];
    await createExportApi(client).build((p) => seen.push(p));
    const last = seen[seen.length - 1];
    expect(last.done).toBe(last.total);
    expect(seen.every((p) => p.done <= p.total)).toBe(true);
    expect(seen.map((p) => p.done)).toEqual([...seen.map((p) => p.done)].sort((a, b) => a - b)); // never goes back
  });

  it('a failure in ANY table gives an error and no file at all (never a partial copy)', async () => {
    for (const table of ['log_entries', 'profiles', 'ai_usage', 'measurements', 'off_foods', 'reference_foods']) {
      const { client } = fake(base(), { fail: (t) => (t === table ? { code: '500', message: 'boom' } : null) });
      await expect(createExportApi(client).build()).rejects.toMatchObject({ kind: 'failed' });
    }
    // the failure comes on the SECOND page of a long table
    const tables = base();
    tables.log_entries = Array.from({ length: 12 }, (_, i) => ({ id: id(3000 + i), user_id: 'u' }));
    const { client } = fake(tables, { cap: 5, fail: (t, call) => (t === 'log_entries' && call === 2 ? { code: '500', message: 'boom' } : null) });
    await expect(createExportApi(client).build()).rejects.toBeInstanceOf(ExportError);
  });

  it('the optional mechanism (kept for the next migration that is merged before it is applied): a listed table the database does not have yet is skipped, the file has no key for it', async () => {
    const missing = [
      { code: 'PGRST205', message: "Could not find the table 'public.measurements' in the schema cache", status: 404 },
      { code: '42P01', message: 'relation "public.measurements" does not exist' },
      { message: 'relation "public.measurements" does not exist', status: 404 },
    ];
    for (const failure of missing) {
      const { client } = fake(base(), { fail: (t) => (t === 'measurements' ? failure : null) });
      const { json, counts, skipped } = await createExportApi(client, ['measurements']).build();
      const copy = JSON.parse(json);
      expect('measurements' in copy).toBe(false);
      expect(skipped).toEqual(['measurements']);
      expect(counts.measurements).toBe(0);
      expect(counts.log_entries).toBe(2); // everything else is complete
      expect(copy.format).toBe('eatntrain-json-copy-1');
    }
    // with the table present nothing is skipped
    const full = await createExportApi(fake(base()).client, ['measurements']).build();
    expect(full.skipped).toEqual([]);
    expect('measurements' in JSON.parse(full.json)).toBe(true);
  });

  it('no table is optional now: a table the database does not have (also measurements) stops the export', async () => {
    const missingTable = { code: 'PGRST205', message: "Could not find the table 'public.x' in the schema cache", status: 404 };
    for (const table of ['log_entries', 'foods', 'targets', 'profiles', 'ai_usage', 'measurements', 'off_foods', 'reference_foods']) {
      const { client } = fake(base(), { fail: (t) => (t === table ? missingTable : null) });
      await expect(createExportApi(client).build()).rejects.toBeInstanceOf(ExportError);
    }
  });

  it('ANY other error still stops everything: a missing table is only forgiven for a listed optional table, and only for that error', async () => {
    const missingTable = { code: 'PGRST205', message: "Could not find the table 'public.x' in the schema cache", status: 404 };
    // a table that is NOT listed: missing is an error
    for (const table of ['log_entries', 'foods', 'targets', 'profiles', 'ai_usage', 'off_foods', 'reference_foods']) {
      const { client } = fake(base(), { fail: (t) => (t === table ? missingTable : null) });
      await expect(createExportApi(client).build()).rejects.toBeInstanceOf(ExportError);
    }
    // the optional table with another error: also an error (a 404 that does not say the table is missing, a server error, a permission error, no connection)
    for (const failure of [{ status: 404, message: 'Not Found' }, { code: '500', message: 'boom' }, { code: '42501', message: 'permission denied for table measurements', status: 403 }, { code: 'PGRST301', message: 'JWT expired', status: 401 }]) {
      const { client } = fake(base(), { fail: (t) => (t === 'measurements' ? failure : null) });
      await expect(createExportApi(client, ['measurements']).build()).rejects.toBeInstanceOf(ExportError);
    }
    await expect(createExportApi(fake(base(), { fail: (t) => (t === 'measurements' ? new TypeError('Failed to fetch') : null) }).client, ['measurements']).build()).rejects.toMatchObject({ kind: 'offline' });
    // missing on the SECOND page of the optional table: still skipped (a table cannot vanish halfway, but nothing partial may be kept)
    const tables = base();
    tables.measurements = Array.from({ length: 12 }, (_, i) => ({ id: id(4000 + i), user_id: 'u' }));
    const { client } = fake(tables, { cap: 5, fail: (t, call) => (t === 'measurements' && call === 2 ? missingTable : null) });
    const { json, skipped } = await createExportApi(client, ['measurements']).build();
    expect(skipped).toEqual(['measurements']);
    expect('measurements' in JSON.parse(json)).toBe(false);
  });

  it('errors become kinds: no connection, signed out, other', async () => {
    await expect(createExportApi(fake(base(), { fail: () => new TypeError('Failed to fetch') }).client).build()).rejects.toMatchObject({ kind: 'offline' });
    await expect(createExportApi(fake(base(), { fail: () => ({ code: 'PGRST301', message: 'JWT expired' }) }).client).build()).rejects.toMatchObject({ kind: 'auth' });
    await expect(createExportApi(fake(base(), { fail: () => new Error('weird') }).client).build()).rejects.toMatchObject({ kind: 'failed' });
  });

  it('a page that does not move on (the same last key again) stops with an error instead of looping forever', async () => {
    const same: Record<string, unknown> = {};
    for (const k of ['not', 'gt', 'in', 'order', 'limit']) same[k] = () => same;
    same.retry = () => Promise.resolve({ data: [{ id: id(1), user_id: 'u' }], error: null });
    const rest = fake(base()).client;
    const api = createExportApi({ from: (t) => (t === 'log_entries' ? { select: () => same as never } : rest.from(t)) });
    await expect(api.build()).rejects.toMatchObject({ kind: 'failed' });
  });
});
