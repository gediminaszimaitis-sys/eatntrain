// A1: what the goal calculator reads and writes. It reads the person's profile and latest weight to fill the form, and writes ONLY when the
// person confirms: profile, then the weight record, then the target (last, so a target never exists without the rest it was made from).
// Every step is safe to repeat: the profile is the same values, the weight has the same client id, today's target row is changed, not doubled.
// (Plain TypeScript without enums or constructor shortcuts, like the other data files.)
import type { Activity, Goal, Sex } from '../domain/goals.ts';
import { classifyFailure } from './diary.ts';
import type { CalculatedTarget, TargetsApi } from './targets.ts';
import type { Target } from '../domain/targets.ts';

export type GoalsStep = 'load' | 'profile' | 'weight' | 'targets';
export type GoalsErrorKind = 'offline' | 'auth' | 'failed';
export class GoalsError extends Error {
  kind: GoalsErrorKind;
  /** Which step failed: the steps before it are saved, the ones after it were not tried. */
  step: GoalsStep;
  constructor(kind: GoalsErrorKind, step: GoalsStep) {
    super(`${step}: ${kind}`);
    this.name = 'GoalsError';
    this.kind = kind;
    this.step = step;
  }
}

/** What the profile holds. Missing (never filled in) values are null. */
export type ProfileData = {
  heightCm: number | null;
  birthYear: number | null;
  sex: Sex | null;
  activity: Activity | null;
  goal: Goal | null;
  goalRatePct: number | null;
};
export type LatestWeight = { grams: number; localDate: string };
export type GoalsStart = { profile: ProfileData | null; latestWeight: LatestWeight | null };

/** The profile the person confirmed (all fields are known by then). */
export type ProfileWrite = { heightCm: number; birthYear: number; sex: Sex; activity: Activity; goal: Goal; goalRatePct: number };
/** The weight record to add (the same client id on every retry); null when nothing is to be added (same weight today already). */
export type WeightWrite = { clientId: string; grams: number; localDate: string };

export type GoalsApi = {
  /** The profile (null: none yet) and the latest weight (not deleted) to fill the form with. Throws GoalsError('load'). */
  load(): Promise<GoalsStart>;
  /** Saves the profile (made if there is none, changed if there is). Throws GoalsError('profile'). */
  saveProfile(profile: ProfileWrite): Promise<void>;
  /** Adds the weight record; the same client id again changes nothing. Throws GoalsError('weight'). */
  saveWeight(weight: WeightWrite): Promise<void>;
};

type Reply = { data: unknown; error: { message?: string; code?: string; details?: string } | null; status?: number };
type Query = PromiseLike<Reply> & {
  eq(column: string, value: string): Query;
  is(column: string, value: null): Query;
  order(column: string, options?: { ascending: boolean }): Query;
  limit(count: number): Query;
  retry(enabled: boolean): Query;
  select(columns?: string): Query;
};
/** The small part of the Supabase client used here; tests give a fake one. */
export type GoalsClient = {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<Reply>;
  from(table: 'profiles' | 'measurements'): {
    select(columns: string): Query;
    insert(values: Record<string, unknown>): Query;
    update(values: Record<string, unknown>): Query;
  };
};

const UNIQUE_VIOLATION = '23505';
const PROFILE_COLUMNS = 'height_cm, birth_year, sex, activity, goal, goal_rate_pct';

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | null => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null);

export function createGoalsApi(client: GoalsClient, getUserId: () => Promise<string | null>): GoalsApi {
  /** The answer as it is (an error in it is NOT thrown); only a request that never got an answer throws. */
  async function ask(step: GoalsStep, q: () => PromiseLike<Reply>): Promise<Reply> {
    try {
      return await q();
    } catch (e) {
      throw new GoalsError((typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError ? 'offline' : 'failed', step);
    }
  }
  const failure = (step: GoalsStep, r: Reply): GoalsError => {
    const kind = classifyFailure(r.error ?? {}, r.status);
    return new GoalsError(kind === 'conflict' ? 'failed' : kind, step);
  };
  async function run(step: GoalsStep, q: () => PromiseLike<Reply>): Promise<Reply> {
    const r = await ask(step, q);
    if (r.error) throw failure(step, r);
    return r;
  }
  const rows = (r: Reply): Record<string, unknown>[] => (Array.isArray(r.data) ? (r.data as Record<string, unknown>[]) : []);

  const columnsOf = (p: ProfileWrite) => ({ height_cm: p.heightCm, birth_year: p.birthYear, sex: p.sex, activity: p.activity, goal: p.goal, goal_rate_pct: p.goalRatePct });

  return {
    async load() {
      const profileReply = await run('load', () => client.from('profiles').select(PROFILE_COLUMNS).limit(1).retry(false));
      const weightReply = await run('load', () =>
        client.from('measurements').select('amount, local_date').eq('kind', 'weight').is('deleted_at', null).order('measured_at', { ascending: false }).limit(1).retry(false),
      );
      const p = rows(profileReply)[0];
      const w = rows(weightReply)[0];
      const grams = w ? num(w.amount) : null;
      return {
        profile: p
          ? {
              heightCm: num(p.height_cm), birthYear: num(p.birth_year), sex: pick(p.sex, ['female', 'male'] as const), activity: pick(p.activity, ['sedentary', 'light', 'moderate', 'active', 'very_active'] as const),
              goal: pick(p.goal, ['maintain', 'lose', 'gain'] as const), goalRatePct: num(p.goal_rate_pct),
            }
          : null,
        latestWeight: w && grams !== null && typeof w.local_date === 'string' ? { grams, localDate: w.local_date } : null,
      };
    },

    async saveProfile(profile) {
      const own = await run('profile', () => client.from('profiles').select('user_id').limit(1).retry(false));
      const update = async () => {
        const r = await run('profile', () => client.from('profiles').update(columnsOf(profile)).select('user_id'));
        if (rows(r).length === 0) throw new GoalsError('failed', 'profile'); // nothing was changed (the row is not there or not ours)
      };
      if (rows(own).length > 0) return update();
      const userId = await getUserId();
      if (!userId) throw new GoalsError('auth', 'profile');
      const made = await ask('profile', () => client.from('profiles').insert({ user_id: userId, ...columnsOf(profile) }).select('user_id'));
      // a second tap (or another tab) made the row a moment ago: change that one
      if (made.error?.code === UNIQUE_VIOLATION) return update();
      if (made.error) throw failure('profile', made);
    },

    async saveWeight(weight) {
      await run('weight', () =>
        client.rpc('log_measurement', { p_client_id: weight.clientId, p_kind: 'weight', p_amount: weight.grams, p_local_date: weight.localDate }),
      );
    },
  };
}

/** Everything one confirmation writes. `weight` is null when the latest record already says the same today. */
export type ConfirmPlan = { profile: ProfileWrite; weight: WeightWrite | null; target: CalculatedTarget; today: string };

/**
 * The confirmation, in order: profile, weight, target (last). It stops at the first step that fails and says which; what came before is saved,
 * and the whole thing can be run again (nothing is doubled). Throws GoalsError.
 */
export async function confirmGoals(apis: { goals: GoalsApi; targets: TargetsApi }, plan: ConfirmPlan): Promise<Target> {
  await apis.goals.saveProfile(plan.profile);
  if (plan.weight) await apis.goals.saveWeight(plan.weight);
  try {
    return await apis.targets.saveCalculated(plan.target, plan.today);
  } catch (e) {
    const kind = (e as { kind?: unknown } | null)?.kind;
    throw new GoalsError(kind === 'offline' || kind === 'auth' ? kind : 'failed', 'targets');
  }
}
