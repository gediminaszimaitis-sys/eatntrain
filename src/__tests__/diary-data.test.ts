import { createDiaryApi, DiaryError, type DiaryClient } from '@/data/diary';
import { EGG_ID, EGG_PORTIONS } from '@/test-utils/fake-diary';

type Call = { kind: string; args: unknown[] };

/** A fake Supabase client that records the calls and answers with `reply`. */
function fake(reply: { data?: unknown; error?: { message?: string; code?: string; details?: string } | null; status?: number } | Error) {
  const calls: Call[] = [];
  const result = () => (reply instanceof Error ? Promise.reject(reply) : Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null, status: reply.status }));
  const chain = (name: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const m of ['eq', 'is', 'order', 'retry', 'select', 'maybeSingle', 'single']) c[m] = (...args: unknown[]) => (calls.push({ kind: `${name}.${m}`, args }), c);
    c.then = (a: never, b: never) => result().then(a, b);
    return c;
  };
  const client = {
    rpc: (name: string, args?: Record<string, unknown>) => (calls.push({ kind: `rpc.${name}`, args: [args] }), result()),
    from: (table: string) => ({
      select: (cols: string) => (calls.push({ kind: `${table}.select`, args: [cols] }), chain(table)),
      update: (values: Record<string, unknown>) => (calls.push({ kind: `${table}.update`, args: [values] }), chain(table)),
    }),
  } as unknown as DiaryClient;
  return { client, calls };
}

const ENTRY_ROW = { id: 'e1', client_id: 'c1', batch_id: 'b1', local_date: '2026-12-16', meal: 'pusryciai', name: 'Kiaušinis', reference_food_id: EGG_ID, confidence: 'verified', note: null, grams: '100.0', portion_label: null, portion_count: null, kcal: '143', protein_g: null, fat_g: null, carbs_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, salt_g: null, deleted_at: null };

describe('log_meal call', () => {
  it('sends the product id and grams only (never values), always as "Patikrinta" for a chosen database product', async () => {
    const { client, calls } = fake({ data: [ENTRY_ROW] });
    const out = await createDiaryApi(client).logMeal({ batchId: 'b1', localDate: '2026-12-16', meal: 'pusryciai', items: [{ clientId: 'c1', referenceFoodId: EGG_ID, amount: { kind: 'grams', grams: 100 } }] });
    expect(out[0].grams).toBe(100);
    expect(calls[0]).toEqual({ kind: 'rpc.log_meal', args: [{ p_batch_id: 'b1', p_local_date: '2026-12-16', p_meal: 'pusryciai', p_method: 'manual', p_items: [{ client_id: 'c1', reference_food_id: EGG_ID, confidence: 'verified', grams: 100 }] }] });
  });
  it('sends a portion and its count, not grams', async () => {
    const { client, calls } = fake({ data: [ENTRY_ROW] });
    await createDiaryApi(client).logMeal({ batchId: 'b1', localDate: '2026-12-16', meal: 'pietus', items: [{ clientId: 'c1', referenceFoodId: EGG_ID, amount: { kind: 'portion', portion: EGG_PORTIONS[1], count: 2 } }] });
    expect((calls[0].args[0] as { p_items: unknown[] }).p_items[0]).toEqual({ client_id: 'c1', reference_food_id: EGG_ID, confidence: 'verified', portion_id: 'p-m', portion_count: 2 });
  });
  it('turns client_id_conflict (PT409) into a conflict that carries the existing entry', async () => {
    const { client } = fake({ error: { code: 'PT409', message: 'client_id_conflict', details: JSON.stringify(ENTRY_ROW) } });
    const err = await createDiaryApi(client).logMeal({ batchId: 'b', localDate: '2026-12-16', meal: 'pietus', items: [{ clientId: 'c1', referenceFoodId: EGG_ID, amount: { kind: 'grams', grams: 5 } }] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DiaryError);
    expect((err as DiaryError).kind).toBe('conflict');
    expect((err as DiaryError).existing?.name).toBe('Kiaušinis');
  });
  it.each([
    ['no internet', new TypeError('Failed to fetch'), 'offline'],
    ['expired login', { error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }, 'auth'],
    ['anything else', { error: { code: 'XX000', message: 'boom' }, status: 500 }, 'failed'],
  ] as const)('%s', async (_n, reply, kind) => {
    const { client } = fake(reply as never);
    const err = await createDiaryApi(client).day('2026-12-16').catch((e: unknown) => e);
    expect((err as DiaryError).kind).toBe(kind);
  });
});

describe('day, corrections and deleting', () => {
  it('reads only not deleted entries of the day and the day sums from the database', async () => {
    const { client, calls } = fake({ data: [ENTRY_ROW] });
    const out = await createDiaryApi(client).day('2026-12-16');
    expect(out.entries).toHaveLength(1);
    expect(calls.map((c) => c.kind)).toEqual(expect.arrayContaining(['rpc.day_totals', 'log_entries.eq', 'log_entries.is']));
    expect(calls.find((c) => c.kind === 'rpc.day_totals')!.args).toEqual([{ p_date: '2026-12-16' }]);
    expect(calls.find((c) => c.kind === 'log_entries.is')!.args).toEqual(['deleted_at', null]);
  });
  it('grams typed by hand clear the portion label and count', async () => {
    const { client, calls } = fake({ data: ENTRY_ROW });
    await createDiaryApi(client).updateEntry('e1', { amount: { kind: 'grams', grams: 120 } });
    expect(calls.find((c) => c.kind === 'log_entries.update')!.args[0]).toEqual({ grams: 120, portion_label: null, portion_count: null });
  });
  it('only meal changes leave grams and portion alone', async () => {
    const { client, calls } = fake({ data: ENTRY_ROW });
    await createDiaryApi(client).updateEntry('e1', { meal: 'vakariene' });
    expect(calls.find((c) => c.kind === 'log_entries.update')!.args[0]).toEqual({ meal: 'vakariene' });
  });
  it('deleting sets deleted_at, undoing sets it back to null; nothing is removed', async () => {
    const del = fake({ data: ENTRY_ROW });
    await createDiaryApi(del.client).setDeleted('e1', true);
    expect(typeof (del.calls.find((c) => c.kind === 'log_entries.update')!.args[0] as { deleted_at: unknown }).deleted_at).toBe('string');
    const undo = fake({ data: ENTRY_ROW });
    await createDiaryApi(undo.client).setDeleted('e1', false);
    expect(undo.calls.find((c) => c.kind === 'log_entries.update')!.args[0]).toEqual({ deleted_at: null });
  });
});

describe('a whole dish: deleted and brought back with ONE request each', () => {
  const DISH = { dishId: 'D1', localDate: '2026-12-23', meal: 'pietus' as const };
  const eqs = (calls: Call[]) => calls.filter((c) => c.kind === 'log_entries.eq').map((c) => c.args);
  it('reads the dish columns of the entry (dish_id, dish_name, off_food_id)', async () => {
    const { client, calls } = fake({ data: [ENTRY_ROW] });
    await createDiaryApi(client).day('2026-12-16');
    const cols = calls.find((c) => c.kind === 'log_entries.select')!.args[0] as string;
    expect(cols.split(',')).toEqual(expect.arrayContaining(['dish_id', 'dish_name', 'off_food_id']));
  });
  it('deleteDish: one update of the not deleted parts of that dish, day and meal; says when and how many', async () => {
    const { client, calls } = fake({ data: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
    const out = await createDiaryApi(client).deleteDish(DISH);
    expect(out.count).toBe(3);
    expect(calls.filter((c) => c.kind === 'log_entries.update')).toHaveLength(1);
    expect(calls.find((c) => c.kind === 'log_entries.update')!.args[0]).toEqual({ deleted_at: out.deletedAt });
    expect(eqs(calls)).toEqual([['dish_id', 'D1'], ['local_date', '2026-12-23'], ['meal', 'pietus']]);
    expect(calls.find((c) => c.kind === 'log_entries.is')!.args).toEqual(['deleted_at', null]); // a part deleted earlier is not touched again
  });
  it('restoreDish: one update that brings back exactly the parts deleted at that moment', async () => {
    const { client, calls } = fake({ data: [{ id: 'a' }, { id: 'b' }] });
    const n = await createDiaryApi(client).restoreDish(DISH, '2026-12-23T10:00:00.000Z');
    expect(n).toBe(2);
    expect(calls.find((c) => c.kind === 'log_entries.update')!.args[0]).toEqual({ deleted_at: null });
    expect(eqs(calls)).toEqual([['dish_id', 'D1'], ['local_date', '2026-12-23'], ['meal', 'pietus'], ['deleted_at', '2026-12-23T10:00:00.000Z']]);
  });
  it('a request that fails says why (no internet / login / other) and changes nothing for the screen', async () => {
    await expect(createDiaryApi(fake(new TypeError('Failed to fetch')).client).deleteDish(DISH)).rejects.toMatchObject({ kind: 'offline' });
    await expect(createDiaryApi(fake({ error: { message: 'x' }, status: 500 }).client).deleteDish(DISH)).rejects.toMatchObject({ kind: 'failed' });
    await expect(createDiaryApi(fake({ error: { message: 'jwt expired' }, status: 401 }).client).restoreDish(DISH, 'x')).rejects.toMatchObject({ kind: 'auth' });
  });
});

describe('recent and frequent foods', () => {
  const R = { kind: 'reference', product_id: EGG_ID, name: 'Kiaušinis', last_grams: '100', last_portion_label: 'kiaušinis, M dydis', last_portion_count: '2', last_meal: 'pusryciai', last_local_date: '2026-12-16', times_logged: 4 };
  it('keeps USDA, own and recipe rows (the screen drops the recipes that are deleted)', async () => {
    const { client } = fake({ data: [R, { ...R, kind: 'recipe', product_id: 'r' }, { ...R, kind: 'own', product_id: 'o' }] });
    const out = await createDiaryApi(client).recent();
    expect(out.map((f) => f.kind)).toEqual(['reference', 'recipe', 'own']);
    expect(out[0]).toMatchObject({ productId: EGG_ID, lastGrams: 100, lastPortionCount: 2, timesLogged: 4 });
  });
  it('reads the shared portions of a product only', async () => {
    const { client, calls } = fake({ data: [{ id: 'p', label: 'x', grams: '50' }] });
    const out = await createDiaryApi(client).portions(EGG_ID);
    expect(out).toEqual([{ id: 'p', label: 'x', grams: 50 }]);
    expect(calls.find((c) => c.kind === 'portions.is' && (c.args as unknown[])[0] === 'user_id')).toBeTruthy();
  });
});
