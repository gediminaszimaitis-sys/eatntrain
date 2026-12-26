// G3: water and weight records. Pure code (no React, no Supabase).
// Units as stored: weight in GRAMS, water in ML. Unknown is "no record": nothing here ever turns a missing value into 0.
import { addDays } from './dates.ts';
import { trendSeries } from './trend.ts';

export type MeasurementKind = 'weight' | 'water';

/** A record that is not deleted. */
export type Measurement = {
  id: string;
  kind: MeasurementKind;
  /** Grams for weight, ml for water. */
  amount: number;
  /** The diary day (Europe/Vilnius). */
  localDate: string;
  /** The moment (UTC, ISO text). */
  measuredAt: string;
  clientId: string;
  /** Where the record came from: 'manual' (typed in the app), or an import such as 'apple_health_shortcut'. */
  source: string;
};

export type MeasurementRow = {
  id: string;
  kind: string;
  amount: number | string;
  local_date: string;
  measured_at: string;
  client_id: string;
  /** Missing in an old answer: counts as typed by hand. */
  source?: string | null;
};
export const MEASUREMENT_COLUMNS = 'id, kind, amount, local_date, measured_at, client_id, source';

export function toMeasurement(r: MeasurementRow): Measurement | null {
  const amount = Number(r.amount);
  if ((r.kind !== 'weight' && r.kind !== 'water') || !Number.isFinite(amount)) return null;
  return { id: r.id, kind: r.kind, amount, localDate: r.local_date, measuredAt: r.measured_at, clientId: r.client_id, source: typeof r.source === 'string' && r.source !== '' ? r.source : 'manual' };
}

// ---- water ----

/** The portions offered for one tap; the first one that is the default is DEFAULT_WATER_PORTION. */
export const WATER_PORTIONS = [150, 250, 330, 500] as const;
export const DEFAULT_WATER_PORTION = 250;
/** The database takes water for today and up to 30 days back (and tomorrow). */
export const WATER_DAYS_BACK = 30;
/** Per record, as the database checks (1..5000 ml). */
export const WATER_MAX_ML = 5000;

export const isWaterPortion = (v: unknown): v is (typeof WATER_PORTIONS)[number] => typeof v === 'number' && (WATER_PORTIONS as readonly number[]).includes(v);

/** The ml of one day: the sum of its records. No record gives `null` (not 0): "nothing logged" is said in words, never as a measured zero. */
export function waterTotal(records: readonly Measurement[]): number | null {
  const water = records.filter((r) => r.kind === 'water');
  return water.length === 0 ? null : water.reduce((sum, r) => sum + r.amount, 0);
}

/** Can water be logged for this day? Today and the 30 days before it; not later days. */
export function canLogWater(day: string, today: string): boolean {
  return day <= today && day >= addDays(today, -WATER_DAYS_BACK);
}

/** "14:05" in Europe/Vilnius for an ISO moment (empty text if it cannot be read). */
export function timeOfDay(iso: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '';
  return new Intl.DateTimeFormat('lt-LT', { timeZone: 'Europe/Vilnius', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
}

/** Newest first, so the last tap is on top. */
export const newestFirst = (records: readonly Measurement[]): Measurement[] =>
  [...records].sort((a, b) => (a.measuredAt === b.measuredAt ? (a.id < b.id ? 1 : -1) : a.measuredAt < b.measuredAt ? 1 : -1));

// ---- weight ----

export const WEIGHT_MIN_KG = 20;
export const WEIGHT_MAX_KG = 400;
/** The database takes weight from 365 days back up to tomorrow. */
export const WEIGHT_DAYS_BACK = 365;

export type KgParse = { ok: true; grams: number } | { ok: false };

/**
 * "84,3" or "84.3" kg → grams, rounded to 0.1 kg (84.37 → 84.4). 20..400 kg. Anything else (empty, text, negative, a unit in the text) is refused.
 */
export function parseKg(text: string): KgParse {
  const cleaned = text.replace(/[\s\u00A0]/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return { ok: false };
  const kg = Math.round(Number(cleaned) * 10) / 10;
  if (!Number.isFinite(kg) || kg < WEIGHT_MIN_KG || kg > WEIGHT_MAX_KG) return { ok: false };
  return { ok: true, grams: Math.round(kg * 1000) };
}

export const gramsToKg = (grams: number): number => grams / 1000;

/** Can weight be logged for this day? From 365 days back up to today (a weighing cannot be in the future). */
export function canLogWeightOn(day: string, today: string): boolean {
  return day <= today && day >= addDays(today, -WEIGHT_DAYS_BACK);
}

/**
 * One value per day: the LAST record of the day (by moment; the same moment: the later id). Several records on one day are all kept,
 * but only the last one counts for the trend. Returns the records sorted by day.
 */
export function dayWeights(records: readonly Measurement[]): { date: string; grams: number; id: string }[] {
  const last = new Map<string, Measurement>();
  for (const r of records) {
    if (r.kind !== 'weight') continue;
    const old = last.get(r.localDate);
    if (!old || r.measuredAt > old.measuredAt || (r.measuredAt === old.measuredAt && r.id > old.id)) last.set(r.localDate, r);
  }
  return [...last.values()].sort((a, b) => (a.localDate < b.localDate ? -1 : 1)).map((r) => ({ date: r.localDate, grams: r.amount, id: r.id }));
}

/** Days to show, and how many days before them are read only to warm up the smoothing. */
export const TREND_WARMUP_DAYS = 30;
/** Fewer weigh-in DAYS than this in the shown range: no trend is drawn (it would only mislead). */
export const TREND_MIN_WEIGH_INS = 3;

export type WeightPoint = { date: string; kg: number | null; trendKg: number | null };
export type WeightTrend = {
  /** One point for each of the `days` days ending today; `kg` null = no weighing that day (a gap, never 0). */
  points: WeightPoint[];
  /** Days of the shown range that have a weighing. */
  weighIns: number;
  /** false: fewer than TREND_MIN_WEIGH_INS weigh-ins in the range. */
  enough: boolean;
  /** The smoothed value on the last day that has one; null without data. */
  currentKg: number | null;
  /** The trend at the end minus the trend at the start of the range (kg); null when it cannot be told. Never from two raw weighings. */
  changeKg: number | null;
};

/**
 * The weight chart of the last `days` days (ending `today`): the raw weighings of each day and the smoothed trend.
 * The trend is smoothed over the days before the range as well (TREND_WARMUP_DAYS), so a short range does not start from one raw value.
 * Records outside warm-up + range are ignored.
 */
export function weightTrend(records: readonly Measurement[], today: string, days: number): WeightTrend {
  const total = days + TREND_WARMUP_DAYS;
  const first = addDays(today, -(total - 1));
  const byDay = new Map(dayWeights(records).map((d) => [d.date, d.grams]));
  const dates: string[] = [];
  for (let i = 0; i < total; i++) dates.push(addDays(first, i));
  const raw = dates.map((d) => (byDay.has(d) ? gramsToKg(byDay.get(d)!) : null));
  const trend = trendSeries(raw);
  const shown = dates.slice(TREND_WARMUP_DAYS);
  const points = shown.map((date, i) => ({ date, kg: raw[TREND_WARMUP_DAYS + i], trendKg: trend[TREND_WARMUP_DAYS + i] }));
  const weighIns = points.filter((p) => p.kg !== null).length;
  const enough = weighIns >= TREND_MIN_WEIGH_INS;
  const endTrend = trend[trend.length - 1];
  const startTrend = points.find((p) => p.trendKg !== null)?.trendKg ?? null;
  return {
    points,
    weighIns,
    enough,
    currentKg: enough ? endTrend : null,
    changeKg: enough && endTrend !== null && startTrend !== null ? endTrend - startTrend : null,
  };
}

// ---- where a record came from ----

/** The source of records that are typed in the app. */
export const MANUAL_SOURCE = 'manual';

/** The text tag of an imported record, or null for one typed by hand. Known sources have their own name; an unknown (future) one is just "imported". */
export function sourceTag(source: string): 'apple_health' | 'imported' | null {
  if (source === MANUAL_SOURCE) return null;
  return source === 'apple_health_shortcut' || source === 'apple_health_app' ? 'apple_health' : 'imported';
}
