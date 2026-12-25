import { createMeasurementsApi, MeasurementsError, type MeasurementsClient } from '@/data/measurements';

type Row = Record<string, unknown>;
type Reply = { data: unknown; error: { message?: string; code?: string; details?: string } | null; status?: number };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n: number, over: Row = {}): Row => ({ id: id(n), user_id: 'u', kind: 'water', amount: 250, local_date: '2026-12-24', measured_at: '2026-12-24T08:00:00Z', client_id: id(1000 + n), deleted_at: null, ...over });

/** A fake of the table: the filters, paging along the id, a server cap on a page, a log of the calls and a way to fail one. */
function fake(rows: Row[], opts: { cap?: number; fail?: (op: string, n: number) => Reply | Error | null } = {}) {
  const calls: { op: string; filters: string[] }[] = [];
  const count: Record<string, number> = {};
  const gate = (op: string): Reply | Error | null => {
    count[op] = (count[op] ?? 0) + 1;
    return opts.fail?.(op, count[op]) ?? null;
  };
  const client: MeasurementsClient = {
    rpc(name, args) {
      calls.push({ op: `rpc ${name}`, filters: [JSON.stringify(args)] });
      const f = gate(`rpc ${name}`);
      if (f instanceof Error) return Promise.reject(f);
      if (f) return Promise.resolve(f);
      const existing = rows.find((r) => r.client_id === args?.p_client_id);
      if (existing) return Promise.resolve({ data: existing, error: null });
      const made = { id: id(rows.length + 1), kind: args?.p_kind, amount: args?.p_amount, local_date: args?.p_local_date, measured_at: '2026-12-24T09:00:00Z', client_id: args?.p_client_id, deleted_at: null };
      rows.push(made);
      return Promise.resolve({ data: made, error: null });
    },
    from() {
      return {
        select() {
          let found = rows.filter((r) => r.deleted_at === null);
          let size = opts.cap ?? 1000;
          const log = { op: 'select', filters: [] as string[] };
          calls.push(log);
          const q: Record<string, unknown> = {};
          q.eq = (c: string, v: string) => (log.filters.push(`eq ${c} ${v}`), (found = found.filter((r) => r[c] === v)), q);
          q.gte = (c: string, v: string) => (log.filters.push(`gte ${c} ${v}`), (found = found.filter((r) => (r[c] as string) >= v)), q);
          q.lte = (c: string, v: string) => (log.filters.push(`lte ${c} ${v}`), (found = found.filter((r) => (r[c] as string) <= v)), q);
          q.gt = (c: string, v: string) => (log.filters.push(`gt ${c}`), (found = found.filter((r) => (r[c] as string) > v)), q);
          q.is = (c: string, v: null) => (log.filters.push(`is ${c} ${v}`), q);
          q.order = (c: string) => (log.filters.push(`order ${c}`), (found = [...found].sort((a, b) => ((a[c] as string) < (b[c] as string) ? -1 : 1))), q);
          q.limit = (n: number) => (log.filters.push(`limit ${n}`), (size = Math.min(n, size)), q);
          q.retry = () => q;
          q.select = () => q;
          q.then = (a: (r: Reply) => unknown, b: (e: unknown) => unknown) => {
            const f = gate('select');
            if (f instanceof Error) return Promise.reject(f).then(a, b);
            return Promise.resolve(f ?? { data: found.slice(0, size), error: null }).then(a, b);
          };
          return q as never;
        },
        update(values: Row) {
          const log = { op: 'update', filters: [] as string[] };
          calls.push(log);
          let target: Row | undefined;
          const q: Record<string, unknown> = {};
          q.eq = (c: string, v: string) => (log.filters.push(`eq ${c} ${v}`), (target = rows.find((r) => r[c] === v)), q);
          q.select = () => q;
          q.then = (a: (r: Reply) => unknown, b: (e: unknown) => unknown) => {
            const f = gate('update');
            if (f instanceof Error) return Promise.reject(f).then(a, b);
            if (f) return Promise.resolve(f).then(a, b);
            if (target) Object.assign(target, values);
            return Promise.resolve({ data: target ? [{ id: target.id }] : [], error: null }).then(a, b);
          };
          return q as never;
        },
      };
    },
  };
  return { client, calls, rows };
}

describe('measurements data', () => {
  it('lists one kind for the days asked, not deleted, paged along the id until an empty page', async () => {
    const rows = [row(1), row(2, { local_date: '2026-12-23' }), row(3, { deleted_at: '2026-12-24T10:00:00Z' }), row(4, { kind: 'weight', amount: 80000 }), row(5, { local_date: '2026-12-25' })];
    const { client, calls } = fake(rows);
    const list = await createMeasurementsApi(client).list('water', '2026-12-23', '2026-12-24');
    expect(list.map((m) => [m.localDate, m.amount])).toEqual([['2026-12-24', 250], ['2026-12-23', 250]]); // along the id
    expect(list.every((m) => m.kind === 'water')).toBe(true);
    const select = calls.filter((c) => c.op === 'select');
    expect(select[0].filters).toEqual(expect.arrayContaining(['eq kind water', 'gte local_date 2026-12-23', 'lte local_date 2026-12-24', 'is deleted_at null', 'order id', 'limit 1000']));
    expect(select).toHaveLength(2); // a page, then the empty one that ends it
  });

  it('reads a long list page by page even when the server gives fewer rows than asked for', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(i + 1));
    const { client, calls } = fake(rows, { cap: 5 });
    const list = await createMeasurementsApi(client).list('water', '2026-12-24', '2026-12-24');
    expect(list).toHaveLength(12);
    expect(new Set(list.map((m) => m.id)).size).toBe(12);
    expect(calls.filter((c) => c.op === 'select')).toHaveLength(4);
  });

  it('an empty table is an empty list', async () => {
    expect(await createMeasurementsApi(fake([]).client).list('weight', '2026-01-01', '2026-12-24')).toEqual([]);
  });

  it('a page that does not move on stops with an error instead of looping forever', async () => {
    const { client } = fake([row(1)], { fail: undefined });
    const stuck: MeasurementsClient = { ...client, from: () => ({ select: () => ({ eq() { return this; }, gte() { return this; }, lte() { return this; }, gt() { return this; }, is() { return this; }, order() { return this; }, limit() { return this; }, retry() { return this; }, select() { return this; }, then: (a: (r: Reply) => unknown) => Promise.resolve({ data: [row(1)], error: null }).then(a) }) as never, update: client.from('measurements').update }) };
    await expect(createMeasurementsApi(stuck).list('water', 'a', 'b')).rejects.toBeInstanceOf(MeasurementsError);
  });

  it('adds a record with log_measurement (grams for weight, ml for water) and gives it back', async () => {
    const { client, calls, rows } = fake([]);
    const m = await createMeasurementsApi(client).log({ clientId: id(7), kind: 'water', amount: 250, localDate: '2026-12-24' });
    expect(m).toMatchObject({ kind: 'water', amount: 250, localDate: '2026-12-24', clientId: id(7) });
    expect(JSON.parse(calls[0].filters[0])).toEqual({ p_client_id: id(7), p_kind: 'water', p_amount: 250, p_local_date: '2026-12-24' });
    expect(rows).toHaveLength(1);
  });

  it('the same client id again changes nothing (retry after a lost answer makes no second record)', async () => {
    const { client, rows } = fake([], { fail: (op, n) => (op === 'rpc log_measurement' && n === 1 ? new TypeError('Failed to fetch') : null) });
    const api = createMeasurementsApi(client);
    await expect(api.log({ clientId: id(7), kind: 'water', amount: 250, localDate: '2026-12-24' })).rejects.toMatchObject({ kind: 'offline' });
    const a = await api.log({ clientId: id(7), kind: 'water', amount: 250, localDate: '2026-12-24' });
    const b = await api.log({ clientId: id(7), kind: 'water', amount: 250, localDate: '2026-12-24' });
    expect(a.id).toBe(b.id);
    expect(rows).toHaveLength(1);
  });

  it('says why the database refused when the person can fix it, and calls the rest by kind', async () => {
    const fails = (error: { message?: string; code?: string }, status?: number) => ({ fail: () => ({ data: null, error, status }) as Reply });
    const log = (f: ReturnType<typeof fails>) => createMeasurementsApi(fake([], f).client).log({ clientId: id(1), kind: 'weight', amount: 80000, localDate: '2026-12-24' });
    await expect(log(fails({ message: 'date_out_of_range', code: 'PT400' }, 400))).rejects.toMatchObject({ kind: 'failed', reason: 'date_out_of_range' });
    await expect(log(fails({ message: 'amount_out_of_range', code: 'PT400' }, 400))).rejects.toMatchObject({ kind: 'failed', reason: 'amount_out_of_range' });
    await expect(log(fails({ message: 'JWT expired', code: 'PGRST301' }, 401))).rejects.toMatchObject({ kind: 'auth', reason: null });
    await expect(log(fails({ message: 'not_signed_in', code: 'PT401' }, 401))).rejects.toMatchObject({ kind: 'auth' });
    await expect(log(fails({ message: 'client_id_conflict', code: 'PT409' }, 409))).rejects.toMatchObject({ kind: 'failed' });
    await expect(log(fails({ message: 'boom', code: '500' }, 500))).rejects.toMatchObject({ kind: 'failed' });
    await expect(createMeasurementsApi(fake([], { fail: () => new TypeError('Failed to fetch') }).client).log({ clientId: id(1), kind: 'water', amount: 250, localDate: '2026-12-24' })).rejects.toMatchObject({ kind: 'offline' });
  });

  it('a list that fails is an error of its kind (nothing partial is returned)', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(i + 1));
    const { client } = fake(rows, { cap: 5, fail: (op, n) => (op === 'select' && n === 2 ? ({ data: null, error: { message: 'boom', code: '500' }, status: 500 } as Reply) : null) });
    await expect(createMeasurementsApi(client).list('water', '2026-12-24', '2026-12-24')).rejects.toMatchObject({ kind: 'failed' });
  });

  it('deletes and brings back by deleted_at; doing it twice is harmless; an unknown record is an error', async () => {
    const rows = [row(1)];
    const { client } = fake(rows);
    const api = createMeasurementsApi(client);
    await api.setDeleted(id(1), true);
    expect(rows[0].deleted_at).toEqual(expect.any(String));
    await api.setDeleted(id(1), true); // already deleted: still fine
    expect(rows[0].deleted_at).toEqual(expect.any(String));
    await api.setDeleted(id(1), false);
    expect(rows[0].deleted_at).toBeNull();
    await api.setDeleted(id(1), false); // undo of an undo: fine
    expect(rows[0].deleted_at).toBeNull();
    await expect(api.setDeleted(id(99), true)).rejects.toMatchObject({ kind: 'failed' });
  });

  it('a failing delete says offline / auth / failed', async () => {
    const run = (fail: Reply | Error) => createMeasurementsApi(fake([row(1)], { fail: () => fail }).client).setDeleted(id(1), true);
    await expect(run(new TypeError('Failed to fetch'))).rejects.toMatchObject({ kind: 'offline' });
    await expect(run({ data: null, error: { message: 'JWT expired', code: 'PGRST301' }, status: 401 })).rejects.toMatchObject({ kind: 'auth' });
    await expect(run({ data: null, error: { message: 'boom' }, status: 500 })).rejects.toMatchObject({ kind: 'failed' });
  });
});
