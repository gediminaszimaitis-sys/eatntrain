import { AdvisorError, createAdvisorApi, createWeekReviewApi, ENTRY_COLUMNS, PROFILE_COLUMNS, TARGET_HISTORY_COLUMNS, TARGET_SOURCE_COLUMNS, WEIGHT_DAYS_BACK, type AdvisorClient } from '@/data/advisor';
import { MeasurementsError } from '@/data/measurements';
import { addDays } from '@/domain/dates';
import { measurement } from '@/test-utils/fake-measurements';

type Row = Record<string, unknown>;
type Reply = { data: unknown; error: { message?: string; code?: string } | null; status?: number };
type Filter = [string, string, string | null];

/** A fake of the database: targets, profiles and the diary, applying the filters it is given and logging every request. */
function fake(state: { targets?: Row[]; profiles?: Row[]; entries?: Row[]; fail?: (table: string, n: number) => Reply | Error | null } = {}) {
  const calls: { table: string; select: string; filters: Filter[]; order: string | null; limit: number | null }[] = [];
  const count: Record<string, number> = {};
  const client: AdvisorClient = {
    from(table) {
      return {
        select(select) {
          const call = { table, select, filters: [] as Filter[], order: null as string | null, limit: null as number | null };
          calls.push(call);
          const self: Record<string, unknown> = {};
          for (const op of ['gte', 'lte', 'gt', 'is']) self[op] = (c: string, v: string | null) => (call.filters.push([op, c, v]), self);
          self.order = (c: string, o?: { ascending: boolean }) => ((call.order = `${c} ${o?.ascending === false ? 'desc' : 'asc'}`), self);
          self.limit = (n: number) => ((call.limit = n), self);
          self.retry = () => self;
          self.then = (a: (r: Reply) => unknown, b: (e: unknown) => unknown) => {
            count[table] = (count[table] ?? 0) + 1;
            const f = state.fail?.(table, count[table]) ?? null;
            if (f instanceof Error) return Promise.reject(f).then(a, b);
            if (f) return Promise.resolve(f).then(a, b);
            let rows = (table === 'targets' ? state.targets : table === 'profiles' ? state.profiles : state.entries) ?? [];
            for (const [op, c, v] of call.filters) {
              rows = rows.filter((r) => {
                const x = r[c];
                if (op === 'is') return (x ?? null) === v;
                if (op === 'gte') return (x as string) >= (v as string);
                if (op === 'lte') return (x as string) <= (v as string);
                return (x as string) > (v as string);
              });
            }
            if (call.order) {
              const [c, dir] = call.order.split(' ');
              rows = [...rows].sort((p, q) => ((p[c] as string) < (q[c] as string) ? -1 : 1) * (dir === 'desc' ? -1 : 1));
            }
            return Promise.resolve({ data: rows.slice(0, call.limit ?? rows.length), error: null }).then(a, b);
          };
          return self as never;
        },
      };
    },
  };
  return { client, calls };
}

const TODAY = '2027-03-01';
const weights = (...rows: [number, string][]) => rows.map(([g, d]) => measurement('weight', g, d));
const noWeights = { list: jest.fn(async () => []) };

describe('advisor data: what the weekly recalculation reads', () => {
  it('reads only the columns it needs (never *), not deleted entries, the 28 days that end yesterday, and the weights of the last 60 days', async () => {
    const f = fake({ targets: [{ valid_from: '2027-02-01', kcal: 2000, protein_g: '160.0', fat_g: '55.6', carbs_g: '200.0', water_ml: 2400, source: 'auto' }] });
    const list = jest.fn(async () => []);
    await createAdvisorApi(f.client, { list }).load(TODAY);
    for (const c of f.calls) expect(c.select).not.toContain('*');
    expect(f.calls.map((c) => [c.table, c.select])).toEqual([['targets', TARGET_SOURCE_COLUMNS], ['profiles', PROFILE_COLUMNS], ['log_entries', ENTRY_COLUMNS]]); // no entries: the first page is empty and ends it
    const diary = f.calls[2];
    expect(diary.filters).toEqual(expect.arrayContaining([['gte', 'local_date', '2027-02-01'], ['lte', 'local_date', '2027-02-28'], ['is', 'deleted_at', null]]));
    expect(list).toHaveBeenCalledWith('weight', addDays(TODAY, -WEIGHT_DAYS_BACK), TODAY);
    expect(WEIGHT_DAYS_BACK).toBe(60);
  });

  it('gives the target (with its source), the profile and the entries as the domain wants them; unknown stays null, never 0', async () => {
    const f = fake({
      targets: [
        { valid_from: '2027-01-01', kcal: 2500, protein_g: null, fat_g: null, carbs_g: null, water_ml: null, source: null },
        { valid_from: '2027-02-01', kcal: 2000, protein_g: '160.0', fat_g: '55.6', carbs_g: '200.0', water_ml: 2400, source: 'manual' },
        { valid_from: '2027-03-05', kcal: 1800, protein_g: null, fat_g: null, carbs_g: null, water_ml: null, source: 'auto' }, // starts after today
      ],
      profiles: [{ height_cm: '180.0', birth_year: 1990, sex: 'male', goal: 'lose', goal_rate_pct: '0.50' }],
      entries: [
        { id: 'a', local_date: '2027-02-27', kcal: '640.5', protein_g: '30.0' },
        { id: 'b', local_date: '2027-02-27', kcal: null, protein_g: null },
        { id: 'c', local_date: '2027-03-01', kcal: '500', protein_g: '1' }, // today is outside the window
        { id: 'd', local_date: '2027-01-30', kcal: '500', protein_g: '1' }, // before the window
        { id: 'e', local_date: '2027-02-26', kcal: '100', protein_g: null, deleted_at: '2027-02-26T10:00:00Z' }, // deleted
      ],
    });
    const input = await createAdvisorApi(f.client, noWeights).load(TODAY);
    expect(input.today).toBe(TODAY);
    expect(input.target).toEqual({ validFrom: '2027-02-01', kcal: 2000, proteinG: 160, fatG: 55.6, carbsG: 200, waterMl: 2400, source: 'manual' });
    expect(input.profile).toEqual({ heightCm: 180, birthYear: 1990, sex: 'male', goal: 'lose', ratePct: 0.5 });
    expect(input.entries).toEqual([{ localDate: '2027-02-27', kcal: 640.5, proteinG: 30 }, { localDate: '2027-02-27', kcal: null, proteinG: null }]);
  });

  it('an old target without a source has source null; no target and no profile give null / empty values', async () => {
    const old = await createAdvisorApi(fake({ targets: [{ valid_from: '2027-01-01', kcal: 2500, source: null }] }).client, noWeights).load(TODAY);
    expect(old.target?.source).toBeNull();
    const none = await createAdvisorApi(fake().client, noWeights).load(TODAY);
    expect(none.target).toBeNull();
    expect(none.profile).toEqual({ heightCm: null, birthYear: null, sex: null, goal: null, ratePct: null });
    expect(none.entries).toEqual([]);
  });

  it('pages along the id: 2 500 entries take three pages of at most 1 000 and one empty page that ends it', async () => {
    const entries = Array.from({ length: 2500 }, (_, i) => ({ id: `e${String(i).padStart(5, '0')}`, local_date: '2027-02-20', kcal: '100', protein_g: null }));
    const f = fake({ targets: [{ valid_from: '2027-02-01', kcal: 2000 }], entries });
    const input = await createAdvisorApi(f.client, noWeights).load(TODAY);
    expect(input.entries).toHaveLength(2500);
    const pages = f.calls.filter((c) => c.table === 'log_entries');
    expect(pages).toHaveLength(4);
    expect(pages.every((p) => p.limit === 1000 && p.order === 'id asc')).toBe(true);
    expect(pages[1].filters).toContainEqual(['gt', 'id', 'e00999']);
    expect(pages[2].filters).toContainEqual(['gt', 'id', 'e01999']);
  });

  it('a page that does not move on (a server that ignores the id filter) is an error, not an endless loop', async () => {
    const reply = (data: unknown): PromiseLike<Reply> => Promise.resolve({ data, error: null });
    const query = (data: unknown) => {
      const self: Record<string, unknown> = {};
      for (const op of ['gte', 'lte', 'gt', 'is', 'order', 'limit', 'retry']) self[op] = () => self;
      self.then = (a: (r: Reply) => unknown, b: (e: unknown) => unknown) => reply(data).then(a, b);
      return self as never;
    };
    const stuck: AdvisorClient = { from: (t) => ({ select: () => query(t === 'log_entries' ? [{ id: 'same', local_date: '2027-02-20', kcal: '100' }] : []) }) };
    await expect(createAdvisorApi(stuck, noWeights).load(TODAY)).rejects.toMatchObject({ kind: 'failed' });
  });

  it('error mapping: no internet, an expired login, anything else; a failed weights read keeps its kind', async () => {
    const offline = await createAdvisorApi(fake({ fail: (t) => (t === 'log_entries' ? new TypeError('Failed to fetch') : null) }).client, noWeights).load(TODAY).catch((e) => e);
    expect(offline).toBeInstanceOf(AdvisorError);
    expect(offline.kind).toBe('offline');
    const auth = await createAdvisorApi(fake({ fail: (t) => (t === 'targets' ? { data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 } : null) }).client, noWeights).load(TODAY).catch((e) => e);
    expect(auth.kind).toBe('auth');
    const failed = await createAdvisorApi(fake({ fail: (t) => (t === 'profiles' ? { data: null, error: { code: 'XX000', message: 'boom' }, status: 500 } : null) }).client, noWeights).load(TODAY).catch((e) => e);
    expect(failed.kind).toBe('failed');
    const conflict = await createAdvisorApi(fake({ fail: (t) => (t === 'profiles' ? { data: null, error: { code: 'PT409', message: 'x' }, status: 409 } : null) }).client, noWeights).load(TODAY).catch((e) => e);
    expect(conflict.kind).toBe('failed');
    const weightsOffline = await createAdvisorApi(fake().client, { list: jest.fn(async () => { throw new MeasurementsError('offline'); }) }).load(TODAY).catch((e) => e);
    expect(weightsOffline.kind).toBe('offline');
    const weightsOdd = await createAdvisorApi(fake().client, { list: jest.fn(async () => { throw new Error('x'); }) }).load(TODAY).catch((e) => e);
    expect(weightsOdd.kind).toBe('failed');
  });

  it('the weights come from the measurements API as they are', async () => {
    const w = weights([80000, '2027-02-27']);
    const input = await createAdvisorApi(fake().client, { list: jest.fn(async () => w) }).load(TODAY);
    expect(input.weights).toEqual(w);
  });
});

describe('week review data (A5): what the weekly review reads', () => {
  const weekRange = (api: ReturnType<typeof fake>) => api.calls.find((c) => c.table === 'log_entries')!.filters.filter(([op]) => op === 'gte' || op === 'lte');

  it('reads only the columns it needs (never *), not deleted entries, the last completed week and the one before it; weights of 60 days and water of the two weeks', async () => {
    const f = fake({ targets: [{ valid_from: '2027-02-01', kcal: 2000, protein_g: '160.0', fat_g: '55.6', carbs_g: '200.0', water_ml: 2400, source: 'auto' }] });
    const list = jest.fn(async () => []);
    await createWeekReviewApi(f.client, { list }).load(TODAY); // Monday 2027-03-01
    for (const c of f.calls) expect(c.select).not.toContain('*');
    expect(f.calls.map((c) => [c.table, c.select])).toEqual([['targets', TARGET_HISTORY_COLUMNS], ['targets', TARGET_HISTORY_COLUMNS], ['profiles', PROFILE_COLUMNS], ['log_entries', ENTRY_COLUMNS]]);
    expect(TARGET_HISTORY_COLUMNS).toBe('valid_from, kcal, protein_g, water_ml');
    // the target in force on the first day of the earlier week (newest row up to that day) …
    expect(f.calls[0]).toMatchObject({ filters: [['lte', 'valid_from', '2027-02-15']], order: 'valid_from desc', limit: 1 });
    // … and every target that started after it, up to the end of the reviewed week
    expect(f.calls[1]).toMatchObject({ filters: [['gt', 'valid_from', '2027-02-15'], ['lte', 'valid_from', '2027-02-28']], order: 'valid_from asc' });
    expect(weekRange(f)).toEqual([['gte', 'local_date', '2027-02-15'], ['lte', 'local_date', '2027-02-28']]);
    expect(f.calls.find((c) => c.table === 'log_entries')!.filters).toContainEqual(['is', 'deleted_at', null]);
    expect(list).toHaveBeenCalledWith('weight', addDays(TODAY, -WEIGHT_DAYS_BACK), TODAY);
    expect(list).toHaveBeenCalledWith('water', '2027-02-15', '2027-02-28');
  });

  it('gives the domain what weekReview wants: entries, weights and water together, the goal and rate only, the target history; unknown stays null', async () => {
    const f = fake({
      targets: [
        { valid_from: '2027-01-01', kcal: 2500, protein_g: null, water_ml: null, source: null }, // older than the one in force on 2027-02-15
        { valid_from: '2027-02-01', kcal: 2000, protein_g: '160.0', fat_g: '55.6', carbs_g: '200.0', water_ml: null, source: 'manual' }, // in force on 2027-02-15
        { valid_from: '2027-02-24', kcal: 2135, protein_g: null, water_ml: 2400, source: 'auto' }, // changed on a Wednesday of the reviewed week
        { valid_from: '2027-03-05', kcal: 1800, protein_g: null, water_ml: 2000, source: 'auto' }, // starts after the reviewed week
      ],
      profiles: [{ height_cm: '180.0', birth_year: 1990, sex: 'male', goal: 'lose', goal_rate_pct: '0.50' }],
      entries: [
        { id: 'a', local_date: '2027-02-27', kcal: '640.5', protein_g: '30.0' },
        { id: 'b', local_date: '2027-02-20', kcal: null, protein_g: null }, // the week before
        { id: 'c', local_date: '2027-03-01', kcal: '500', protein_g: '1' }, // today: not in a completed week
        { id: 'd', local_date: '2027-02-14', kcal: '500', protein_g: '1' }, // before the two weeks
        { id: 'e', local_date: '2027-02-26', kcal: '100', protein_g: null, deleted_at: '2027-02-26T10:00:00Z' }, // deleted
      ],
    });
    const w = weights([80000, '2027-02-27']);
    const waterRec = measurement('water', 250, '2027-02-27');
    const list = jest.fn(async (kind: string) => (kind === 'weight' ? w : [waterRec]));
    const input = await createWeekReviewApi(f.client, { list }).load(TODAY);
    expect(input.today).toBe(TODAY);
    expect(input.entries).toEqual([{ localDate: '2027-02-27', kcal: 640.5, proteinG: 30 }, { localDate: '2027-02-20', kcal: null, proteinG: null }]);
    expect(input.measurements).toEqual([...w, waterRec]);
    expect(input.profile).toEqual({ goal: 'lose', ratePct: 0.5 });
    expect(input.targets).toEqual([
      { validFrom: '2027-02-01', kcal: 2000, proteinG: 160, waterMl: null },
      { validFrom: '2027-02-24', kcal: 2135, proteinG: null, waterMl: 2400 },
    ]);
  });

  it('no target and no profile: no targets and a profile of nulls', async () => {
    const input = await createWeekReviewApi(fake().client, noWeights).load(TODAY);
    expect(input.targets).toEqual([]);
    expect(input.profile).toEqual({ goal: null, ratePct: null });
    expect(input.entries).toEqual([]);
  });

  it('the week changes at Vilnius Monday: Sunday still reviews the week before, Monday the week that has just ended; the days of a summer-time change are plain dates', async () => {
    const ranges: Record<string, [string, string]> = {
      '2027-03-07': ['2027-02-15', '2027-02-28'], // Sunday: this week is not complete
      '2027-03-08': ['2027-02-22', '2027-03-07'], // Monday
      '2027-03-29': ['2027-03-15', '2027-03-28'], // Monday after the clocks went forward (2027-03-28)
      '2027-11-01': ['2027-10-18', '2027-10-31'], // Monday after the clocks went back (2027-10-31)
    };
    for (const [today, [from, to]] of Object.entries(ranges)) {
      const f = fake();
      await createWeekReviewApi(f.client, noWeights).load(today);
      expect(weekRange(f)).toEqual([['gte', 'local_date', from], ['lte', 'local_date', to]]);
    }
  });

  it('pages along the id like the other reads (2 500 entries in two weeks: three pages and the empty one)', async () => {
    const entries = Array.from({ length: 2500 }, (_, i) => ({ id: `e${String(i).padStart(5, '0')}`, local_date: '2027-02-20', kcal: '100', protein_g: null }));
    const f = fake({ entries });
    const input = await createWeekReviewApi(f.client, noWeights).load(TODAY);
    expect(input.entries).toHaveLength(2500);
    const pages = f.calls.filter((c) => c.table === 'log_entries');
    expect(pages).toHaveLength(4);
    expect(pages.every((p) => p.limit === 1000 && p.order === 'id asc')).toBe(true);
  });

  it('error mapping: no internet, an expired login, anything else; a failed water or weight read keeps its kind', async () => {
    const offline = await createWeekReviewApi(fake({ fail: (t) => (t === 'log_entries' ? new TypeError('Failed to fetch') : null) }).client, noWeights).load(TODAY).catch((e) => e);
    expect(offline).toBeInstanceOf(AdvisorError);
    expect(offline.kind).toBe('offline');
    const auth = await createWeekReviewApi(fake({ fail: (t) => (t === 'targets' ? { data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 } : null) }).client, noWeights).load(TODAY).catch((e) => e);
    expect(auth.kind).toBe('auth');
    const failed = await createWeekReviewApi(fake({ fail: (t) => (t === 'profiles' ? { data: null, error: { code: 'XX000', message: 'boom' }, status: 500 } : null) }).client, noWeights).load(TODAY).catch((e) => e);
    expect(failed.kind).toBe('failed');
    const waterOffline = await createWeekReviewApi(fake().client, { list: jest.fn(async (kind: string) => { if (kind === 'water') throw new MeasurementsError('offline'); return []; }) }).load(TODAY).catch((e) => e);
    expect(waterOffline.kind).toBe('offline');
    const weightOdd = await createWeekReviewApi(fake().client, { list: jest.fn(async () => { throw new Error('x'); }) }).load(TODAY).catch((e) => e);
    expect(weightOdd.kind).toBe('failed');
  });
});
