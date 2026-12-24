import { confirmGoals, createGoalsApi, GoalsError, type ConfirmPlan, type GoalsClient } from '@/data/goals';
import { createTargetsApi, type CalculatedTarget, type TargetsClient } from '@/data/targets';

type Row = Record<string, unknown>;
type Reply = { data: unknown; error: { message?: string; code?: string } | null; status?: number };

/** A fake of the database: profiles, measurements and the rpc, with a log of every call and a way to fail one. */
function fake(state: { profiles?: Row[]; measurements?: Row[]; fail?: (op: string, n: number) => Reply | Error | null } = {}) {
  const profiles = state.profiles ?? [];
  const measurements = state.measurements ?? [];
  const calls: string[] = [];
  const count: Record<string, number> = {};
  const gate = (op: string): Reply | Error | null => {
    calls.push(op);
    count[op] = (count[op] ?? 0) + 1;
    return state.fail?.(op, count[op]) ?? null;
  };
  const answer = (op: string, ok: () => Reply): PromiseLike<Reply> => {
    const f = gate(op);
    if (f instanceof Error) return Promise.reject(f);
    return Promise.resolve(f ?? ok());
  };
  const client: GoalsClient = {
    rpc(name, args) {
      return answer(`rpc ${name}`, () => {
        const existing = measurements.find((m) => m.client_id === args?.p_client_id);
        if (existing) return { data: existing, error: null };
        const row = { client_id: args?.p_client_id, kind: args?.p_kind, amount: args?.p_amount, local_date: args?.p_local_date };
        measurements.push(row);
        return { data: row, error: null };
      });
    },
    from(table) {
      const rowsOf = table === 'profiles' ? profiles : measurements;
      const q = (op: string, ok: () => Reply) => {
        const self: Record<string, unknown> = {};
        for (const m of ['eq', 'is', 'order', 'limit', 'retry', 'select']) self[m] = () => self;
        self.then = (a: (r: Reply) => unknown, b: (e: unknown) => unknown) => answer(op, ok).then(a, b);
        return self as never;
      };
      return {
        select: () => q(`select ${table}`, () => ({ data: table === 'measurements' ? [...rowsOf].filter((r) => r.kind === 'weight' && !r.deleted_at).reverse().slice(0, 1) : rowsOf.slice(0, 1), error: null })),
        insert: (values) => q(`insert ${table}`, () => {
          if (table === 'profiles' && profiles.length > 0) return { data: null, error: { code: '23505', message: 'duplicate key' }, status: 409 };
          rowsOf.push({ ...values });
          return { data: [values], error: null };
        }),
        update: (values) => q(`update ${table}`, () => {
          if (rowsOf.length === 0) return { data: [], error: null };
          Object.assign(rowsOf[0], values);
          return { data: [rowsOf[0]], error: null };
        }),
      };
    },
  };
  return { client, calls, profiles, measurements };
}

const PROFILE = { heightCm: 180, birthYear: 1990, sex: 'male', activity: 'moderate', goal: 'lose', goalRatePct: 0.5 } as const;
const TARGET: CalculatedTarget = { kcal: 2273, proteinG: 160, fatG: 63.1, carbsG: 262.8, waterMl: 2400, reason: 'Apskaičiuota: …', source: 'auto', inputs: { weight_g: 80000 } };
const plan = (over: Partial<ConfirmPlan> = {}): ConfirmPlan => ({ profile: PROFILE, weight: { clientId: 'c1', grams: 80000, localDate: '2026-12-24' }, target: TARGET, today: '2026-12-24', ...over });

describe('goals data: reading the form values', () => {
  it('gives the profile and the latest weight; no rows give nulls', async () => {
    const f = fake({
      profiles: [{ height_cm: '180.5', birth_year: 1990, sex: 'male', activity: 'moderate', goal: null, goal_rate_pct: '0.50' }],
      measurements: [{ kind: 'weight', amount: 81000, local_date: '2026-12-20' }, { kind: 'weight', amount: 80000, local_date: '2026-12-23' }],
    });
    const start = await createGoalsApi(f.client, async () => 'u').load();
    expect(start.profile).toEqual({ heightCm: 180.5, birthYear: 1990, sex: 'male', activity: 'moderate', goal: null, goalRatePct: 0.5 });
    expect(start.latestWeight).toEqual({ grams: 80000, localDate: '2026-12-23' });
    const empty = await createGoalsApi(fake().client, async () => 'u').load();
    expect(empty).toEqual({ profile: null, latestWeight: null });
  });
  it('values the database could not hold (an unknown word) read as not known, never guessed', async () => {
    const f = fake({ profiles: [{ height_cm: null, birth_year: null, sex: 'other', activity: 'x', goal: 'bulk', goal_rate_pct: null }] });
    expect((await createGoalsApi(f.client, async () => 'u').load()).profile).toEqual({ heightCm: null, birthYear: null, sex: null, activity: null, goal: null, goalRatePct: null });
  });
  it('errors become kinds with the step', async () => {
    const api = (fail: Reply | Error) => createGoalsApi(fake({ fail: () => fail }).client, async () => 'u').load();
    await expect(api(new TypeError('Failed to fetch'))).rejects.toMatchObject({ kind: 'offline', step: 'load' });
    await expect(api({ data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 })).rejects.toMatchObject({ kind: 'auth', step: 'load' });
    await expect(api({ data: null, error: { code: '500', message: 'boom' }, status: 500 })).rejects.toMatchObject({ kind: 'failed', step: 'load' });
  });
});

describe('goals data: the profile', () => {
  it('is made when there is none, changed when there is one (never a second row)', async () => {
    const f = fake();
    const api = createGoalsApi(f.client, async () => 'u1');
    await api.saveProfile(PROFILE);
    expect(f.profiles).toEqual([{ user_id: 'u1', height_cm: 180, birth_year: 1990, sex: 'male', activity: 'moderate', goal: 'lose', goal_rate_pct: 0.5 }]);
    await api.saveProfile({ ...PROFILE, goal: 'maintain', goalRatePct: 0 });
    expect(f.profiles).toHaveLength(1);
    expect(f.profiles[0]).toMatchObject({ goal: 'maintain', goal_rate_pct: 0 });
    expect(f.calls).toEqual(['select profiles', 'insert profiles', 'select profiles', 'update profiles']);
  });
  it('a row made a moment ago by another tap: the insert collides and that row is changed instead', async () => {
    const f = fake();
    // the first look finds nothing, then another tab makes the row
    const real = f.client.from.bind(f.client);
    let looked = false;
    (f.client as { from: GoalsClient['from'] }).from = (table) => {
      const t = real(table);
      return table === 'profiles' && !looked ? { ...t, select: () => ((looked = true), fake().client.from('profiles').select('user_id')) } : t;
    };
    f.profiles.push({ user_id: 'u1', goal: null });
    await createGoalsApi(f.client, async () => 'u1').saveProfile(PROFILE);
    expect(f.profiles).toHaveLength(1);
    expect(f.profiles[0]).toMatchObject({ goal: 'lose', height_cm: 180 });
  });
  it('no signed-in person: auth', async () => {
    await expect(createGoalsApi(fake().client, async () => null).saveProfile(PROFILE)).rejects.toMatchObject({ kind: 'auth', step: 'profile' });
  });
});

describe('goals data: the weight record', () => {
  it('goes through log_measurement with the client id; the same id again adds nothing', async () => {
    const f = fake();
    const api = createGoalsApi(f.client, async () => 'u');
    await api.saveWeight({ clientId: 'c1', grams: 80000, localDate: '2026-12-24' });
    await api.saveWeight({ clientId: 'c1', grams: 80000, localDate: '2026-12-24' });
    expect(f.measurements).toEqual([{ client_id: 'c1', kind: 'weight', amount: 80000, local_date: '2026-12-24' }]);
  });
  it('a refusal of the database is an error of the step "weight"', async () => {
    const f = fake({ fail: (op) => (op === 'rpc log_measurement' ? { data: null, error: { code: 'PT400', message: 'amount_out_of_range' }, status: 400 } : null) });
    await expect(createGoalsApi(f.client, async () => 'u').saveWeight({ clientId: 'c', grams: 1, localDate: '2026-12-24' })).rejects.toMatchObject({ kind: 'failed', step: 'weight' });
  });
});

describe('goals data: the confirmation', () => {
  /** Targets on a made-up table: rows by valid_from. */
  function targetsFake(fail?: () => Reply | Error | null) {
    const rows: Row[] = [];
    const calls: string[] = [];
    const client: TargetsClient = {
      from: () => {
        const q = (op: string, ok: () => Reply) => {
          const self: Record<string, unknown> = {};
          for (const m of ['eq', 'lte', 'order', 'limit', 'retry', 'select']) self[m] = () => self;
          self.then = (a: (r: Reply) => unknown, b: (e: unknown) => unknown) => {
            calls.push(op);
            const f = fail?.();
            if (f instanceof Error) return Promise.reject(f).then(a, b);
            return Promise.resolve(f ?? ok()).then(a, b);
          };
          return self as never;
        };
        return {
          select: () => q('select', () => ({ data: [...rows].sort((a, b) => String(b.valid_from).localeCompare(String(a.valid_from))).slice(0, 1), error: null })),
          insert: (v) => q('insert', () => {
            const row = { id: `t${rows.length + 1}`, ...v };
            rows.push(row);
            return { data: [row], error: null };
          }),
          update: (v) => q('update', () => {
            Object.assign(rows[rows.length - 1], v);
            return { data: [rows[rows.length - 1]], error: null };
          }),
        };
      },
    };
    return { client, rows, calls };
  }

  it('writes the profile, then the weight, then the target; the target row holds everything', async () => {
    const f = fake();
    const t = targetsFake();
    const order: string[] = [];
    const goals = createGoalsApi(f.client, async () => 'u1');
    const spy = { saveProfile: async (p: never) => (order.push('profile'), goals.saveProfile(p)), saveWeight: async (w: never) => (order.push('weight'), goals.saveWeight(w)), load: goals.load };
    const targets = createTargetsApi(t.client, async () => 'u1');
    const saved = await confirmGoals({ goals: spy, targets: { ...targets, saveCalculated: async (...a) => (order.push('targets'), targets.saveCalculated(...a)) } }, plan());
    expect(order).toEqual(['profile', 'weight', 'targets']);
    expect(saved).toMatchObject({ kcal: 2273, proteinG: 160, fatG: 63.1, carbsG: 262.8, waterMl: 2400, validFrom: '2026-12-24' });
    expect(t.rows).toEqual([expect.objectContaining({ user_id: 'u1', valid_from: '2026-12-24', kcal: 2273, protein_g: 160, fat_g: 63.1, carbs_g: 262.8, water_ml: 2400, reason: 'Apskaičiuota: …', source: 'auto', inputs: { weight_g: 80000 } })]);
  });

  it('without a weight record (same weight today) the weight step is left out', async () => {
    const f = fake();
    await confirmGoals({ goals: createGoalsApi(f.client, async () => 'u1'), targets: createTargetsApi(targetsFake().client, async () => 'u1') }, plan({ weight: null }));
    expect(f.calls.some((c) => c.startsWith('rpc'))).toBe(false);
  });

  it('a failure in the weight step: the target is NOT written; running it again finishes and nothing is doubled', async () => {
    let failWeight = true;
    const f = fake({ fail: (op) => (failWeight && op === 'rpc log_measurement' ? { data: null, error: { code: '500', message: 'boom' }, status: 500 } : null) });
    const t = targetsFake();
    const apis = { goals: createGoalsApi(f.client, async () => 'u1'), targets: createTargetsApi(t.client, async () => 'u1') };
    await expect(confirmGoals(apis, plan())).rejects.toMatchObject({ kind: 'failed', step: 'weight' });
    expect(t.rows).toHaveLength(0); // the target comes last
    expect(f.profiles).toHaveLength(1); // the step before is saved
    failWeight = false;
    await confirmGoals(apis, plan());
    await confirmGoals(apis, plan()); // and a third time: still no doubles
    expect(f.profiles).toHaveLength(1);
    expect(f.measurements).toHaveLength(1);
    expect(t.rows).toHaveLength(1);
  });

  it('a failure in the target step is reported as step "targets" with the kind; the profile and weight stay saved', async () => {
    for (const [fail, kind] of [[new TypeError('Failed to fetch'), 'offline'], [{ data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }, 'auth'], [{ data: null, error: { code: '500', message: 'x' }, status: 500 }, 'failed']] as const) {
      const f = fake();
      const t = targetsFake(() => fail);
      const e = await confirmGoals({ goals: createGoalsApi(f.client, async () => 'u1'), targets: createTargetsApi(t.client, async () => 'u1') }, plan()).catch((x) => x);
      expect(e).toBeInstanceOf(GoalsError);
      expect(e).toMatchObject({ kind, step: 'targets' });
      expect(f.profiles).toHaveLength(1);
      expect(f.measurements).toHaveLength(1);
    }
  });

  it('the same day again changes today\'s row (an update), it does not add one', async () => {
    const f = fake();
    const t = targetsFake();
    const apis = { goals: createGoalsApi(f.client, async () => 'u1'), targets: createTargetsApi(t.client, async () => 'u1') };
    await confirmGoals(apis, plan());
    await confirmGoals(apis, plan({ target: { ...TARGET, kcal: 2100, source: 'manual', reason: 'Pakeista ranka po apskaičiavimo' } }));
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0]).toMatchObject({ kcal: 2100, source: 'manual', reason: 'Pakeista ranka po apskaičiavimo' });
  });
});
