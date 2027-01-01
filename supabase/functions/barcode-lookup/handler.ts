// The whole request, with every outside thing (sign-in check, database, Open Food Facts) passed in, so it can be tested without any of them.
// Order: origin -> method -> size -> sign-in -> body -> code -> stored copy -> (only if needed) settings -> place in the limit -> Open Food Facts -> answer.
//
// Answers about the product itself are HTTP 200 with a "status": found, needs_label, conflict, no_values, not_found.
// Problems are not 200: 400 invalid_code, 401 unauthorized, 403 forbidden_origin, 405, 413, 422 internal_code, 429 rate_limited,
// 502 off_unavailable / bad_reply, 503 not_configured, 500 failed.
import { parseBarcode } from './barcode.ts';
import type { Config } from './config.ts';
import type { OffFetch } from './off-client.ts';
import { readOffReply } from './off-reply.ts';
import { offValues, type OffMarks, type OffPer100 } from './off-values.ts';
import { translateName, type TranslateDeps } from './translate-flow.ts';

/** A row of off_foods as the function reads and writes it. */
export type OffFoodRow = {
  id: string;
  barcode: string;
  name: string;
  brand: string | null;
  serving_g: number | null;
  /** What the values are per: 100 g or 100 ml. */
  basis: 'g' | 'ml';
  package_ml: number | null;
  serving_ml: number | null;
  /** Only alcohol_g (g of ethanol per 100 ml) is written by this function. */
  extra_nutrients: Record<string, number>;
  kcal_per100: number | null;
  protein_g_per100: number | null;
  fat_g_per100: number | null;
  carbs_g_per100: number | null;
  fiber_g_per100: number | null;
  sugar_g_per100: number | null;
  sat_fat_g_per100: number | null;
  salt_g_per100: number | null;
  value_marks: Record<string, string>;
  license: string;
  source_url: string;
  source_version: string;
  imported_at: string;
  /** The Lithuanian name made by the AI (or the name itself when it was Lithuanian already). Equal to `name` = "not translated". */
  name_lt_auto: string | null;
  name_lt_auto_at: string | null;
};
export type OffFoodWrite = Omit<OffFoodRow, 'id' | 'imported_at'> & { import_batch: string; imported_at: string };

export type SlotAnswer = { ok: true } | { ok: false; reason: 'global' | 'user' | 'repeat'; retryAfter: number };

export type Deps = {
  config: Config;
  auth: (token: string) => Promise<{ id: string } | null>;
  readStored: (code: string) => Promise<OffFoodRow | null>;
  saveStored: (row: OffFoodWrite) => Promise<OffFoodRow>;
  takeSlot: (userId: string, code: string) => Promise<SlotAnswer>;
  fetchOff: (code: string) => Promise<OffFetch>;
  now: () => number;
  newBatch: () => string;
  /** Name translation. Missing = no translation (no key). */
  translate?: TranslateDeps;
  /** Only kinds and counts. Never a code, a name or a person. */
  log: (event: Record<string, string | number | boolean | null>) => void;
};

export const LICENSE = 'ODbL 1.0';
export const SOURCE_VERSION = 'api 3.6; product 1004';
const DAY_MS = 86_400_000;

const FIELD_OF: Record<keyof OffPer100, keyof OffFoodRow> = {
  kcal: 'kcal_per100', protein: 'protein_g_per100', fat: 'fat_g_per100', carbs: 'carbs_g_per100',
  fiber: 'fiber_g_per100', sugar: 'sugar_g_per100', satFat: 'sat_fat_g_per100', salt: 'salt_g_per100',
};
const MARK_KEY: Record<keyof OffPer100, string> = { kcal: 'kcal', protein: 'protein', fat: 'fat', carbs: 'carbs', fiber: 'fiber', sugar: 'sugar', satFat: 'sat_fat', salt: 'salt' };

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** What the app gets about a stored product. Values are numbers or null; null means "not known", never 0. */
export function publicFood(row: OffFoodRow) {
  return {
    id: row.id,
    barcode: row.barcode,
    name: row.name,
    /** Lithuanian name made automatically, or null. When it is equal to `name` nothing was translated. */
    name_lt_auto: row.name_lt_auto ?? null,
    brand: row.brand,
    serving_g: num(row.serving_g),
    basis: row.basis,
    package_ml: num(row.package_ml),
    serving_ml: num(row.serving_ml),
    alcohol_g: num(row.extra_nutrients?.alcohol_g),
    per100: {
      kcal: num(row.kcal_per100), protein: num(row.protein_g_per100), fat: num(row.fat_g_per100), carbs: num(row.carbs_g_per100),
      fiber: num(row.fiber_g_per100), sugar: num(row.sugar_g_per100), satFat: num(row.sat_fat_g_per100), salt: num(row.salt_g_per100),
    },
    marks: row.value_marks,
    license: row.license,
    source_url: row.source_url,
    source_version: row.source_version,
    imported_at: row.imported_at,
  };
}

export function toWrite(code: string, name: string, brand: string | null, servingG: number | null, values: OffPer100, marks: OffMarks, deps: Deps,
  ml: { basis: 'g' | 'ml'; packageMl: number | null; servingMl: number | null; alcoholG: number | null } = { basis: 'g', packageMl: null, servingMl: null, alcoholG: null }): OffFoodWrite {
  const stored: Record<string, string> = {};
  for (const f of Object.keys(MARK_KEY) as (keyof OffPer100)[]) {
    const m = marks[f];
    if (m) stored[MARK_KEY[f]] = m;
  }
  if (marks.kcal_qualifier) stored.kcal_qualifier = marks.kcal_qualifier;
  if (marks.salt_qualifier) stored.salt_qualifier = marks.salt_qualifier;
  if (marks.alcohol) stored.alcohol = marks.alcohol;
  if (marks.alcohol_qualifier) stored.alcohol_qualifier = marks.alcohol_qualifier;
  const row = {
    barcode: code, name, brand,
    // a drink has no serving in grams (the database refuses one); a food has no pack or serving in ml
    serving_g: ml.basis === 'ml' ? null : servingG, basis: ml.basis,
    package_ml: ml.basis === 'ml' ? ml.packageMl : null, serving_ml: ml.basis === 'ml' ? ml.servingMl : null,
    extra_nutrients: ml.basis === 'ml' && ml.alcoholG !== null ? { alcohol_g: ml.alcoholG } : {},
    kcal_per100: null, protein_g_per100: null, fat_g_per100: null, carbs_g_per100: null, fiber_g_per100: null, sugar_g_per100: null,
    sat_fat_g_per100: null, salt_g_per100: null,
    value_marks: stored, license: LICENSE, source_url: `https://world.openfoodfacts.org/product/${code}`, source_version: SOURCE_VERSION,
    name_lt_auto: null, name_lt_auto_at: null,
    import_batch: deps.newBatch(), imported_at: new Date(deps.now()).toISOString(),
  } as OffFoodWrite;
  for (const f of Object.keys(FIELD_OF) as (keyof OffPer100)[]) (row as unknown as Record<string, unknown>)[FIELD_OF[f]] = values[f];
  return row;
}

type Json = Record<string, unknown>;

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const cfg = deps.config;
  const started = deps.now();
  const origin = req.headers.get('origin');
  const allowed = !!origin && cfg.allowedOrigins.includes(origin.replace(/\/$/, ''));
  const cors: Record<string, string> = allowed
    ? { 'access-control-allow-origin': origin!, vary: 'Origin', 'access-control-allow-headers': 'authorization, content-type, x-client-info, apikey', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-max-age': '600' }
    : { vary: 'Origin' };
  /** Counters of the name translation of this request (only kinds and numbers). */
  const trLog: Record<string, string | number> = {};
  const reply = (status: number, body: Json, outcome: string, extra: Record<string, string | number | boolean | null> = {}) => {
    deps.log({ outcome, status, ms: deps.now() - started, ...trLog, ...extra });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors } });
  };

  // 1. only our own web address (a missing or foreign Origin is refused, also for the pre-flight request)
  if (!allowed) return reply(403, { status: 'forbidden_origin' }, 'forbidden_origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { status: 'method_not_allowed' }, 'method');

  // 2. size, before the body is read
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > cfg.maxBodyBytes) return reply(413, { status: 'too_large' }, 'too_large');

  // 3. sign-in (the person's own session; the function checks it itself)
  const header = req.headers.get('authorization') ?? '';
  const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
  if (!token) return reply(401, { status: 'unauthorized' }, 'no_token');
  let user: { id: string } | null = null;
  try {
    user = await deps.auth(token);
  } catch {
    user = null;
  }
  if (!user) return reply(401, { status: 'unauthorized' }, 'bad_token');

  // 4. the body: {"code": "<digits>"}; the code is checked HERE again (format, check digit, in-store codes), whatever the app did
  let text: string;
  try {
    text = await req.text();
  } catch {
    return reply(400, { status: 'invalid_code', problem: 'empty' }, 'bad_body');
  }
  if (text.length > cfg.maxBodyBytes) return reply(413, { status: 'too_large' }, 'too_large');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { status: 'invalid_code', problem: 'empty' }, 'bad_json');
  }
  const rawCode = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Json).code : undefined;
  const parsed = parseBarcode(rawCode);
  if (!parsed.ok) return reply(400, { status: 'invalid_code', problem: parsed.problem }, 'invalid_code');
  if (parsed.kind === 'internal') return reply(422, { status: 'internal_code' }, 'internal_code');
  const code = parsed.code;
  // Only an app that says it can show millilitres ever gets a drink's 100 ml values; every other app gets "needs_label" for a drink, as before.
  const acceptsMl = (body as Json).accepts_ml === true;

  // 5. a stored copy that is young enough is used as it is: no settings, no place in the limit, no request to Open Food Facts
  let stored: OffFoodRow | null = null;
  try {
    stored = await deps.readStored(code);
  } catch {
    return reply(500, { status: 'failed' }, 'read_failed');
  }
  /** The row with its Lithuanian name when there is one or one can be made now (one attempt a day). Never fails: the original name is served then. */
  const withName = async (row: OffFoodRow): Promise<OffFoodRow> => {
    if (row.name_lt_auto) {
      trLog.translate ??= 'skipped_already';
      return row;
    }
    const r = await translateName(deps.translate, cfg, deps.now, user!.id, row);
    Object.assign(trLog, r.log);
    return r.nameLt ? { ...row, name_lt_auto: r.nameLt, name_lt_auto_at: new Date(deps.now()).toISOString() } : row;
  };
  const age = stored ? deps.now() - new Date(stored.imported_at).getTime() : null;
  /** A stored product as the answer: a drink in ml only for an app that said it knows ml; otherwise names only (the same as a drink always was). */
  const oldAppDrink = (row: OffFoodRow, extra: Record<string, string | number | boolean | null>) =>
    reply(200, { status: 'needs_label', why: 'liquid', name: row.name, brand: row.brand }, 'needs_label', { why: 'liquid', old_app: true, ...extra });
  if (stored && age !== null && age >= 0 && age < cfg.cacheDays * DAY_MS) {
    if (stored.basis === 'ml' && !acceptsMl) return oldAppDrink(stored, { from: 'cache' });
    const shown = await withName(stored);
    return reply(200, { status: 'found', from: 'cache', stale: false, refresh: null, food: publicFood(shown) }, 'found', { from: 'cache', stale: false });
  }
  // From here on Open Food Facts is asked. If that cannot be done (or does not help) a copy that is too old is better than nothing:
  // it is shown as it is, with its date (`stale`) and the reason the refresh did not happen.
  const staleOr = async (status: number, body: Json, outcome: string, refresh: string, extra: Record<string, string | number | boolean | null> = {}): Promise<Response> => {
    if (!stored) return reply(status, body, outcome, extra);
    if (stored.basis === 'ml' && !acceptsMl) return oldAppDrink(stored, { from: 'cache', stale: true, refresh, ...extra });
    const shown = await withName(stored);
    return reply(200, { status: 'found', from: 'cache', stale: true, refresh, food: publicFood(shown) }, 'found', { from: 'cache', stale: true, refresh, ...extra });
  };

  // 6. only with a contact for the User-Agent (OFF_CONTACT); without it Open Food Facts is not called at all
  if (!cfg.contact) return staleOr(503, { status: 'not_configured' }, 'not_configured', 'not_configured');

  // 7. a place in the limit (one for the whole app, one for the person, none for the same code again at once)
  let slot: SlotAnswer;
  try {
    slot = await deps.takeSlot(user.id, code);
  } catch {
    return staleOr(500, { status: 'failed' }, 'slot_failed', 'failed');
  }
  if (!slot.ok) return staleOr(429, { status: 'rate_limited', scope: slot.reason, retry_after: slot.retryAfter }, 'rate_limited', 'rate_limited', { scope: slot.reason });

  // 8. one request, no retry
  const fetched = await deps.fetchOff(code);
  if (fetched.kind === 'unavailable') {
    return staleOr(502, { status: 'off_unavailable', reason: fetched.reason }, 'off_unavailable', 'off_unavailable', { off_reason: fetched.reason, off_http: fetched.httpStatus });
  }
  const read = readOffReply(fetched.json, code);
  if (read.kind === 'bad_reply') return staleOr(502, { status: 'bad_reply' }, 'bad_reply', 'bad_reply', { why: read.why });
  // "not found" is never stored, so the next scan asks again (a product may be added any minute)
  if (read.kind === 'not_found') return staleOr(200, { status: 'not_found' }, 'not_found', 'not_found');

  const { name, brand } = read;
  const replyLog = { off_status: read.replyStatus, off_warnings: read.warnings };
  // a known product that has no numbers at all (no nutrition block): only its names, never numbers
  if (read.noNutrition) return staleOr(200, { status: 'no_values', name, brand }, 'no_values', 'no_values', replyLog);
  const ignoredLog = { ...replyLog, ig_estimate: read.ignored.estimated, ig_per: read.ignored.per, ig_unit: read.ignored.unit, ig_source: read.ignored.source, ig_modifier: read.ignored.modifier };
  const values = offValues(read.raw);
  // The names of a product that cannot be used as 100 g values are sent so the app can offer them, the numbers never.
  const label = { name, brand };
  if (values.status === 'needs-label') {
    return staleOr(200, { status: 'needs_label', why: values.why, ...label }, 'needs_label', 'needs_label', { why: values.why, ...ignoredLog });
  }
  if (values.status === 'conflict') {
    return staleOr(200, { status: 'conflict', ...label }, 'conflict', 'conflict', { problems: values.problems.map((p) => `${p.field}:${p.kind}`).join(','), ...ignoredLog });
  }
  if (values.status === 'empty') {
    return staleOr(200, { status: 'no_values', ...label }, 'no_values', 'no_values', ignoredLog);
  }
  if (!name) {
    return staleOr(200, { status: 'needs_label', why: 'no_name', ...label }, 'needs_label', 'needs_label', { why: 'no_name' });
  }

  const write = toWrite(code, name, brand, read.servingG, values.values, values.marks, deps, {
    basis: values.basis, packageMl: read.packageMl, servingMl: read.servingMl, alcoholG: values.alcoholG,
  });
  // The automatic name: a name that came from product_name_lt is Lithuanian already (it is stored equal to the name, which means
  // "not translated", so no later scan asks the AI about it). An earlier translation is kept while the original name is the same;
  // a changed original name drops it (it is made again below).
  if (read.nameFromLt) {
    write.name_lt_auto = name;
    write.name_lt_auto_at = write.imported_at;
    trLog.translate = 'skipped_lt_name';
  } else if (stored && stored.name === name && stored.name_lt_auto) {
    write.name_lt_auto = stored.name_lt_auto;
    write.name_lt_auto_at = stored.name_lt_auto_at;
  }
  let saved: OffFoodRow;
  try {
    saved = await deps.saveStored(write);
  } catch {
    return staleOr(500, { status: 'failed' }, 'save_failed', 'failed');
  }
  // stored for later (and for apps that know ml), but an app that does not know ml is told what it always was told about a drink
  if (saved.basis === 'ml' && !acceptsMl) return oldAppDrink(saved, { from: 'off' });
  const shown = await withName(saved);
  return reply(200, { status: 'found', from: 'off', stale: false, refresh: null, food: publicFood(shown) }, 'found', {
    from: 'off', stale: false, unit: saved.basis, kcal_from_kj: values.derived.kcalFromKj, salt_from_sodium: values.derived.saltFromSodium, ...ignoredLog,
  });
}
