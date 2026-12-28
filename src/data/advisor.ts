// A2 and A5: what the weekly recalculation and the weekly review read. It only READS (the diary, the weights, the profile and the current target) and hands them to
// src/domain/adapt.ts. The write of a confirmed suggestion goes through the same targets API as the goal calculator (A1).
// (Plain TypeScript without enums or constructor shortcuts, like the other data files.)
import type { AdaptInput, CurrentTarget } from '../domain/adapt.ts';
import { WINDOW_LONG_DAYS } from '../domain/adapt.ts';
import { addDays } from '../domain/dates.ts';
import type { Goal, Sex } from '../domain/goals.ts';
import type { IntakeEntry } from '../domain/intake-days.ts';
import type { Measurement } from '../domain/measurements.ts';
import { weekOf, type WeekInput, type WeekTarget } from '../domain/week-review.ts';
import { classifyFailure } from './diary.ts';
import type { MeasurementsApi } from './measurements.ts';

export type AdvisorErrorKind = 'offline' | 'auth' | 'failed';
export class AdvisorError extends Error {
  kind: AdvisorErrorKind;
  constructor(kind: AdvisorErrorKind) {
    super(kind);
    this.name = 'AdvisorError';
    this.kind = kind;
  }
}

export type AdvisorApi = {
  /**
   * Everything the recalculation needs for `today` (Europe/Vilnius): the diary entries of the 28 days that end YESTERDAY (not deleted),
   * the weights of the last 60 days, the profile and the target that applies today. Throws AdvisorError.
   */
  load(today: string): Promise<AdaptInput>;
};

export type WeekReviewApi = {
  /**
   * Everything the weekly review needs for `today` (Europe/Vilnius): the diary entries of the last completed week and the one before it
   * (not deleted), the weights of the last 60 days, the water records of those two weeks, the profile and the TARGET HISTORY of those two weeks:
   * the target in force on the first day of the earlier week plus every target that started after it (each day is judged by the target of that
   * day, owner 2026-12-28). Throws AdvisorError.
   */
  load(today: string): Promise<WeekInput>;
};

type Reply = { data: unknown; error: { message?: string; code?: string; details?: string } | null; status?: number };
type Query = PromiseLike<Reply> & {
  gte(column: string, value: string): Query;
  lte(column: string, value: string): Query;
  gt(column: string, value: string): Query;
  is(column: string, value: null): Query;
  order(column: string, options?: { ascending: boolean }): Query;
  limit(count: number): Query;
  retry(enabled: boolean): Query;
};
/** The small part of the Supabase client used here; tests give a fake one. */
export type AdvisorClient = {
  from(table: 'targets' | 'profiles' | 'log_entries'): { select(columns: string): Query };
};

/** Rows asked for in one request (the server's own limit is 1000). */
const PAGE = 1000;
/** Only the columns the calculation needs. Never `select *`. */
export const ENTRY_COLUMNS = 'id, local_date, kcal, protein_g';
export const TARGET_SOURCE_COLUMNS = 'valid_from, kcal, protein_g, fat_g, carbs_g, water_ml, source';
export const TARGET_HISTORY_COLUMNS = 'valid_from, kcal, protein_g, water_ml';
export const PROFILE_COLUMNS = 'height_cm, birth_year, sex, goal, goal_rate_pct';
/** Days of weights that are read: the 28-day window, the day before it and the 30 days that warm the smoothing up. */
export const WEIGHT_DAYS_BACK = 60;

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | null => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null);

type Readers = {
  entries(from: string, to: string): Promise<IntakeEntry[]>;
  currentTarget(today: string): Promise<CurrentTarget | null>;
  targetHistory(from: string, to: string): Promise<WeekTarget[]>;
  profile(): Promise<AdaptInput['profile']>;
  weights(today: string): Promise<Measurement[]>;
  water(from: string, to: string): Promise<Measurement[]>;
};

/** The reads that A2 and A5 share. Every failure becomes an AdvisorError. */
function createReaders(client: AdvisorClient, measurements: Pick<MeasurementsApi, 'list'>): Readers {
  async function run(q: () => PromiseLike<Reply>): Promise<Reply> {
    let r: Reply;
    try {
      r = await q();
    } catch (e) {
      throw new AdvisorError((typeof navigator !== 'undefined' && navigator.onLine === false) || e instanceof TypeError ? 'offline' : 'failed');
    }
    if (r.error) {
      const kind = classifyFailure(r.error, r.status);
      throw new AdvisorError(kind === 'conflict' ? 'failed' : kind);
    }
    return r;
  }
  const rows = (r: Reply): Record<string, unknown>[] => (Array.isArray(r.data) ? (r.data as Record<string, unknown>[]) : []);

  async function entries(from: string, to: string): Promise<IntakeEntry[]> {
    const out: IntakeEntry[] = [];
    let last: string | null = null;
    for (;;) {
      // paged along the id (stable when an entry is added meanwhile) until a page comes back empty (the server may cap a page below the size asked for)
      const page = await run(() => {
        let q = client.from('log_entries').select(ENTRY_COLUMNS).gte('local_date', from).lte('local_date', to).is('deleted_at', null);
        if (last !== null) q = q.gt('id', last);
        return q.order('id', { ascending: true }).limit(PAGE).retry(false);
      });
      const got = rows(page);
      if (got.length === 0) return out;
      for (const r of got) {
        if (typeof r.local_date !== 'string') continue;
        // an unknown value stays null (never 0)
        out.push({ localDate: r.local_date, kcal: num(r.kcal), proteinG: num(r.protein_g) });
      }
      const next = got[got.length - 1].id;
      if (typeof next !== 'string' || next === last) throw new AdvisorError('failed'); // a page that does not move on would never end
      last = next;
    }
  }

  async function currentTarget(today: string): Promise<CurrentTarget | null> {
    const r = await run(() => client.from('targets').select(TARGET_SOURCE_COLUMNS).lte('valid_from', today).order('valid_from', { ascending: false }).limit(1).retry(false));
    const t = rows(r)[0];
    if (!t || typeof t.valid_from !== 'string') return null;
    return {
      validFrom: t.valid_from, kcal: num(t.kcal), proteinG: num(t.protein_g), fatG: num(t.fat_g), carbsG: num(t.carbs_g), waterMl: num(t.water_ml),
      source: t.source === 'auto' || t.source === 'manual' ? t.source : null,
    };
  }

  /** The target in force on `from` (the newest row with valid_from <= from) and every row that started after it up to `to`. */
  async function targetHistory(from: string, to: string): Promise<WeekTarget[]> {
    const inForce = await run(() => client.from('targets').select(TARGET_HISTORY_COLUMNS).lte('valid_from', from).order('valid_from', { ascending: false }).limit(1).retry(false));
    const later = await run(() => client.from('targets').select(TARGET_HISTORY_COLUMNS).gt('valid_from', from).lte('valid_from', to).order('valid_from', { ascending: true }).limit(100).retry(false));
    const out: WeekTarget[] = [];
    for (const t of [...rows(inForce), ...rows(later)]) {
      if (typeof t.valid_from !== 'string') continue;
      out.push({ validFrom: t.valid_from, kcal: num(t.kcal), proteinG: num(t.protein_g), waterMl: num(t.water_ml) });
    }
    return out;
  }

  async function profile() {
    const r = await run(() => client.from('profiles').select(PROFILE_COLUMNS).limit(1).retry(false));
    const p = rows(r)[0];
    return {
      heightCm: p ? num(p.height_cm) : null,
      birthYear: p ? num(p.birth_year) : null,
      sex: p ? pick<Sex>(p.sex, ['female', 'male']) : null,
      goal: p ? pick<Goal>(p.goal, ['maintain', 'lose', 'gain']) : null,
      ratePct: p ? num(p.goal_rate_pct) : null,
    };
  }

  async function records(kind: 'weight' | 'water', from: string, to: string): Promise<Measurement[]> {
    try {
      return await measurements.list(kind, from, to);
    } catch (e) {
      const k = (e as { kind?: unknown } | null)?.kind;
      throw new AdvisorError(k === 'offline' || k === 'auth' ? k : 'failed');
    }
  }
  const weights = (today: string): Promise<Measurement[]> => records('weight', addDays(today, -WEIGHT_DAYS_BACK), today);

  return { entries, currentTarget, targetHistory, profile, weights, water: (from, to) => records('water', from, to) };
}

export function createAdvisorApi(client: AdvisorClient, measurements: Pick<MeasurementsApi, 'list'>): AdvisorApi {
  const read = createReaders(client, measurements);
  return {
    async load(today) {
      const target = await read.currentTarget(today);
      const prof = await read.profile();
      const diary = await read.entries(addDays(today, -WINDOW_LONG_DAYS), addDays(today, -1));
      const w = await read.weights(today);
      return { today, entries: diary, weights: w, profile: prof, target };
    },
  };
}

export function createWeekReviewApi(client: AdvisorClient, measurements: Pick<MeasurementsApi, 'list'>): WeekReviewApi {
  const read = createReaders(client, measurements);
  return {
    async load(today) {
      const { week, previous } = weekOf(today);
      const targets = await read.targetHistory(previous.start, week.end);
      const prof = await read.profile();
      const diary = await read.entries(previous.start, week.end);
      const w = await read.weights(today);
      const water = await read.water(previous.start, week.end);
      return {
        today,
        entries: diary,
        measurements: [...w, ...water],
        profile: { goal: prof.goal, ratePct: prof.ratePct },
        targets,
      };
    },
  };
}
