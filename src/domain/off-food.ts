// Products from Open Food Facts (OFF) as the app sees them. They are NOT the person's own and NOT the USDA table: kept apart,
// with their source, licence and date. Plain TypeScript, no React, no Supabase.
import { toNumberOrNull, type ReferenceFood } from './reference-food.ts';
import { cleanTranslation } from './translated-name.ts';

/** Marks kept next to a stored value: how OFF qualified it, or that it was worked out from kJ / sodium. */
export type OffValueMark = '<' | '<=' | '~' | '>=' | '>' | 'from_kj' | 'from_sodium';
const MARK_VALUES: readonly string[] = ['<', '<=', '~', '>=', '>', 'from_kj', 'from_sodium'];

export type OffMeta = {
  barcode: string;
  brand: string | null;
  license: string;
  sourceUrl: string;
  sourceVersion: string;
  /** When the copy was taken from OFF (ISO). */
  importedAt: string;
  /** By value name: kcal, protein, fat, carbs, fiber, sugar, sat_fat, salt, and kcal_qualifier / salt_qualifier. */
  marks: Record<string, string>;
  /** The copy is older than 30 days and OFF could not be asked again (why: `refresh`). */
  stale: boolean;
  refresh: string | null;
  servingG: number | null;
  /** Drinks: whole package and one serving in ml, and alcohol in g per 100 ml (null = not known / none). */
  packageMl: number | null;
  servingMl: number | null;
  alcoholG: number | null;
};

export type OffFood = ReferenceFood & { source: 'off'; off: OffMeta; /** The automatic Lithuanian name (null = none). Use `displayName(name, nameLtAuto)` to show it. */ nameLtAuto: string | null };

/** One row of public.off_foods, as the API sends it. */
export type OffFoodRow = {
  id: string;
  barcode: string;
  name: string;
  /** The automatic Lithuanian name; the column may be missing in old data. */
  name_lt_auto?: string | null;
  brand: string | null;
  serving_g: number | string | null;
  basis?: string | null;
  package_ml?: number | string | null;
  serving_ml?: number | string | null;
  extra_nutrients?: unknown;
  kcal_per100: number | string | null;
  protein_g_per100: number | string | null;
  fat_g_per100: number | string | null;
  carbs_g_per100: number | string | null;
  fiber_g_per100: number | string | null;
  sugar_g_per100: number | string | null;
  sat_fat_g_per100: number | string | null;
  salt_g_per100: number | string | null;
  value_marks: unknown;
  license: string;
  source_url: string;
  source_version: string;
  imported_at: string;
};

export const OFF_FOOD_COLUMNS =
  'id,barcode,name,name_lt_auto,brand,serving_g,basis,package_ml,serving_ml,extra_nutrients,kcal_per100,protein_g_per100,fat_g_per100,carbs_g_per100,fiber_g_per100,sugar_g_per100,sat_fat_g_per100,salt_g_per100,value_marks,license,source_url,source_version,imported_at';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Only known marks are kept (anything else would be shown to the person as text). */
export function cleanMarks(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObj(v)) return out;
  for (const [k, m] of Object.entries(v)) if (/^[a-z_]{1,20}$/.test(k) && typeof m === 'string' && MARK_VALUES.includes(m)) out[k] = m;
  return out;
}

/** The address of the source page: only our known OFF address is ever linked. */
export function safeSourceUrl(url: unknown, barcode: string): string {
  return typeof url === 'string' && url === `https://world.openfoodfacts.org/product/${barcode}` ? url : `https://world.openfoodfacts.org/product/${barcode}`;
}

/** A copy older than this is shown as old (the function keeps the same number). */
export const OFF_CACHE_DAYS = 30;

/** Old = taken more than 30 days ago. A date that cannot be read counts as old (nothing is claimed about it). */
export function isOldCopy(importedAt: string, now: number = Date.now()): boolean {
  const t = Date.parse(importedAt);
  return Number.isNaN(t) || now - t >= OFF_CACHE_DAYS * 86_400_000;
}

const alcoholOf = (v: unknown): number | null => (isObj(v) ? toNumberOrNull(v.alcohol_g as number | string | null | undefined) : null);

/** `stale` comes from the function when it just tried to refresh; when the product is read by its id (the product page, the recent list) it is worked out from the date. */
export function toOffFood(r: OffFoodRow, state: { stale?: boolean; refresh?: string | null } = {}): OffFood {
  return {
    id: r.id,
    name: r.name,
    nameLtAuto: cleanTranslation(r.name_lt_auto),
    source: 'off',
    basis: r.basis === 'ml' ? 'ml' : 'g',
    sourceVersion: r.source_version,
    note: null,
    doubtful: false,
    per100: {
      kcal: toNumberOrNull(r.kcal_per100),
      protein: toNumberOrNull(r.protein_g_per100),
      fat: toNumberOrNull(r.fat_g_per100),
      carbs: toNumberOrNull(r.carbs_g_per100),
      fiber: toNumberOrNull(r.fiber_g_per100),
      sugar: toNumberOrNull(r.sugar_g_per100),
      satFat: toNumberOrNull(r.sat_fat_g_per100),
      salt: toNumberOrNull(r.salt_g_per100),
    },
    off: {
      barcode: r.barcode,
      brand: r.brand,
      license: r.license,
      sourceUrl: safeSourceUrl(r.source_url, r.barcode),
      sourceVersion: r.source_version,
      importedAt: r.imported_at,
      marks: cleanMarks(r.value_marks),
      stale: state.stale ?? isOldCopy(r.imported_at),
      refresh: state.refresh ?? null,
      servingG: toNumberOrNull(r.serving_g),
      packageMl: toNumberOrNull(r.package_ml),
      servingMl: toNumberOrNull(r.serving_ml),
      alcoholG: alcoholOf(r.extra_nutrients),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// What a value looks like with its mark

/** "< 0,1", "~12", "≥ 5"; derived values are written as they are (their note says where they came from). */
export function qualifierPrefix(mark: string | undefined): string {
  switch (mark) {
    case '<': return '< ';
    case '<=': return '≤ ';
    case '~': return '~';
    case '>=': return '≥ ';
    case '>': return '> ';
    default: return '';
  }
}

export type MarkedValue = { prefix: string; derived: 'from_kj' | 'from_sodium' | null };

/** The prefix and the "worked out from" note of one value (by its name in `marks`). */
export function markOf(meta: OffMeta, field: 'kcal' | 'protein' | 'fat' | 'carbs' | 'fiber' | 'sugar' | 'sat_fat' | 'salt'): MarkedValue {
  const m = meta.marks[field];
  if (m === 'from_kj' || m === 'from_sodium') {
    const q = field === 'kcal' ? meta.marks.kcal_qualifier : field === 'salt' ? meta.marks.salt_qualifier : undefined;
    return { prefix: qualifierPrefix(q), derived: m };
  }
  return { prefix: qualifierPrefix(m), derived: null };
}

// ---------------------------------------------------------------------------------------------------------------------
// The answer of the function barcode-lookup

export type LookupAnswer =
  | { status: 'found'; food: OffFood; from: 'cache' | 'off'; stale: boolean; refresh: string | null }
  | { status: 'not_found' }
  | { status: 'needs_label'; why: string; name: string | null; brand: string | null }
  | { status: 'no_values'; name: string | null; brand: string | null }
  | { status: 'conflict'; name: string | null; brand: string | null }
  | { status: 'rate_limited'; scope: 'global' | 'user' | 'repeat'; retryAfter: number }
  | { status: 'off_unavailable'; reason: string }
  | { status: 'bad_reply' }
  | { status: 'not_configured' }
  | { status: 'internal_code' };

const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() !== '' ? Array.from(v.trim()).slice(0, max).join('') : null);

function foodFromAnswer(v: unknown, stale: boolean, refresh: string | null): OffFood | null {
  if (!isObj(v) || !isObj(v.per100)) return null;
  const id = typeof v.id === 'string' ? v.id : null;
  const barcode = typeof v.barcode === 'string' && /^[0-9]{6,14}$/.test(v.barcode) ? v.barcode : null;
  const name = text(v.name, 200);
  const importedAt = typeof v.imported_at === 'string' && !Number.isNaN(Date.parse(v.imported_at)) ? v.imported_at : null;
  if (!id || !barcode || !name || !importedAt) return null;
  const p = v.per100;
  return toOffFood(
    {
      id, barcode, name, name_lt_auto: cleanTranslation(v.name_lt_auto), brand: text(v.brand, 200), serving_g: v.serving_g as number | null, basis: typeof v.basis === 'string' ? v.basis : null, package_ml: v.package_ml as number | null, serving_ml: v.serving_ml as number | null,
      extra_nutrients: typeof v.alcohol_g === 'number' ? { alcohol_g: v.alcohol_g } : null,
      kcal_per100: p.kcal as number | null, protein_g_per100: p.protein as number | null, fat_g_per100: p.fat as number | null, carbs_g_per100: p.carbs as number | null,
      fiber_g_per100: p.fiber as number | null, sugar_g_per100: p.sugar as number | null, sat_fat_g_per100: p.satFat as number | null, salt_g_per100: p.salt as number | null,
      value_marks: v.marks, license: text(v.license, 40) ?? 'ODbL 1.0', source_url: String(v.source_url ?? ''), source_version: text(v.source_version, 80) ?? '', imported_at: importedAt,
    },
    { stale, refresh },
  );
}

/** Reads the function's answer (http status and JSON body). null = not an answer we know. */
export function parseLookup(httpStatus: number, body: unknown): LookupAnswer | null {
  if (!isObj(body) || typeof body.status !== 'string') return null;
  const names = () => ({ name: text(body.name, 200), brand: text(body.brand, 200) });
  switch (body.status) {
    case 'found': {
      if (httpStatus !== 200) return null;
      const stale = body.stale === true;
      const refresh = typeof body.refresh === 'string' ? body.refresh.slice(0, 40) : null;
      const food = foodFromAnswer(body.food, stale, refresh);
      return food ? { status: 'found', food, from: body.from === 'off' ? 'off' : 'cache', stale, refresh } : null;
    }
    case 'not_found': return httpStatus === 200 ? { status: 'not_found' } : null;
    case 'needs_label': return httpStatus === 200 ? { status: 'needs_label', why: typeof body.why === 'string' ? body.why.slice(0, 40) : 'unknown-basis', ...names() } : null;
    case 'no_values': return httpStatus === 200 ? { status: 'no_values', ...names() } : null;
    case 'conflict': return httpStatus === 200 ? { status: 'conflict', ...names() } : null;
    case 'rate_limited': {
      if (httpStatus !== 429) return null;
      const scope = body.scope === 'user' || body.scope === 'repeat' ? body.scope : 'global';
      const ra = typeof body.retry_after === 'number' && Number.isFinite(body.retry_after) ? Math.min(3600, Math.max(1, Math.round(body.retry_after))) : 60;
      return { status: 'rate_limited', scope, retryAfter: ra };
    }
    case 'off_unavailable': return httpStatus === 502 ? { status: 'off_unavailable', reason: typeof body.reason === 'string' ? body.reason.slice(0, 30) : 'network' } : null;
    case 'bad_reply': return httpStatus === 502 ? { status: 'bad_reply' } : null;
    case 'not_configured': return httpStatus === 503 ? { status: 'not_configured' } : null;
    case 'internal_code': return httpStatus === 422 ? { status: 'internal_code' } : null;
    default: return null;
  }
}
