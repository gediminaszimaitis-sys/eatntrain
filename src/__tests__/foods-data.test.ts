import { classifyFailure, createFoodsApi, FoodsError, type FoodsClient } from '@/data/foods';
import { toReferenceFood, type ReferenceFoodRow } from '@/domain/reference-food';

const row = (over: Partial<ReferenceFoodRow> = {}): ReferenceFoodRow => ({
  id: '11111111-1111-4111-8111-111111111111',
  source: 'usda',
  name: 'Kiaušinis',
  kcal_per100: '143.0',
  protein_g_per100: 12.6,
  fat_g_per100: '9.5',
  carbs_g_per100: '0.7',
  fiber_g_per100: null,
  sugar_g_per100: '0.4',
  sat_fat_g_per100: '3.1',
  salt_g_per100: '0.35',
  note: '  ',
  doubtful: false,
  source_version: 'SR Legacy 2018-04',
  ...over,
});

describe('toReferenceFood', () => {
  it('turns numbers and numeric strings into numbers and keeps null as null (never 0)', () => {
    const f = toReferenceFood(row());
    expect(f.per100.kcal).toBe(143);
    expect(f.per100.protein).toBe(12.6);
    expect(f.per100.fiber).toBeNull();
    expect(f.note).toBeNull();
  });
  it('keeps a real 0 as 0', () => {
    expect(toReferenceFood(row({ fat_g_per100: 0, fiber_g_per100: '0.000' })).per100.fiber).toBe(0);
  });
  it('treats rubbish as unknown, not 0', () => {
    expect(toReferenceFood(row({ kcal_per100: 'abc' })).per100.kcal).toBeNull();
  });
});

describe('classifyFailure', () => {
  it('recognises expired login, no internet and other errors', () => {
    expect(classifyFailure({ message: 'x' }, 401)).toBe('auth');
    expect(classifyFailure({ message: 'JWT expired', code: 'PGRST301' }, 401)).toBe('auth');
    expect(classifyFailure({ message: 'TypeError: Failed to fetch', code: '' }, 0)).toBe('offline');
    expect(classifyFailure({ message: 'boom', code: 'XX000' }, 500)).toBe('failed');
  });
});

function client(over: { rpc?: jest.Mock; maybeSingle?: jest.Mock } = {}) {
  const rpc = over.rpc ?? jest.fn().mockResolvedValue({ data: [row()], error: null, status: 200 });
  const maybeSingle = over.maybeSingle ?? jest.fn().mockResolvedValue({ data: row(), error: null, status: 200 });
  const select = jest.fn(() => ({ eq: jest.fn(() => ({ retry: jest.fn(() => ({ maybeSingle })) })) }));
  const from = jest.fn(() => ({ select }));
  return { c: { rpc, from } as unknown as FoodsClient, rpc, from, select };
}

describe('createFoodsApi', () => {
  it('searches with the typed text, trimmed, through search_reference_foods', async () => {
    const { c, rpc } = client();
    const foods = await createFoodsApi(c).search('  kiausinis ');
    expect(rpc).toHaveBeenCalledWith('search_reference_foods', { q: 'kiausinis', max_rows: 30 });
    expect(foods).toHaveLength(1);
  });
  it('does not send an empty query', async () => {
    const { c, rpc } = client();
    expect(await createFoodsApi(c).search('   ')).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('throws the right kind of error', async () => {
    const mk = (error: object, status: number) =>
      client({ rpc: jest.fn().mockResolvedValue({ data: null, error, status }) }).c;
    await expect(createFoodsApi(mk({ message: 'JWT expired', code: 'PGRST301' }, 401)).search('a')).rejects.toMatchObject({ kind: 'auth' });
    await expect(createFoodsApi(mk({ message: 'TypeError: Failed to fetch' }, 0)).search('a')).rejects.toMatchObject({ kind: 'offline' });
    await expect(createFoodsApi(mk({ message: 'x', code: 'XX000' }, 500)).search('a')).rejects.toBeInstanceOf(FoodsError);
  });
  it('a thrown network error is "offline"', async () => {
    const { c } = client({ rpc: jest.fn().mockRejectedValue(new TypeError('Failed to fetch')) });
    await expect(createFoodsApi(c).search('a')).rejects.toMatchObject({ kind: 'offline' });
  });
  it('get: found, not found, malformed id', async () => {
    expect((await createFoodsApi(client().c).get('x'))?.name).toBe('Kiaušinis');
    expect(await createFoodsApi(client({ maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null, status: 200 }) }).c).get('x')).toBeNull();
    expect(
      await createFoodsApi(client({ maybeSingle: jest.fn().mockResolvedValue({ data: null, error: { code: '22P02', message: 'bad uuid' }, status: 400 }) }).c).get('nope'),
    ).toBeNull();
  });
});
