// Edge Function "health-import": Apple Health samples in (from an iOS "Shortcuts" automation, later from the phone app), rows of `measurements` out.
//
// ===== API contract =====
// POST /functions/v1/health-import
//   Authorization: Bearer eth_<8 chars key_id>_<random part, >= 43 base64url chars>     (the personal key made in Profilis; ONLY here, never in the address or the body)
//   Content-Type: application/json
//   {"records": [ {"kind": "weight"|"water", "value": 84.3 | "84,3", "unit": "kg", "date": "2026-12-25T08:30:00+02:00", "id"?: "...", "source_name"?: "..."} , ... ]}
//     - at most 100 records per request, body at most 64 KB
//     - kind weight: unit kg | kilogram(s) | lb | lbs | pound(s) | g | gram(s)  -> whole grams (20 kg .. 400 kg after conversion)
//       kind water:  unit ml | milliliter(s) | millilitre(s) | l | liter(s) | litre(s) | fl oz | fl. oz. | floz | fluid ounce(s) (US) -> whole millilitres (1 .. 5000 per record)
//       (no density: a mass unit for water, or a volume unit for weight, is a bad unit)
//     - value: a positive number, or a string with ONE decimal separator (comma or dot)
//     - date: ISO 8601 WITH a zone (Z or an offset). A date without a zone is refused (bad_date). The UTC moment is cut down to the whole second.
//       The diary day (local_date, Europe/Vilnius) and the window (-365 days .. +1 day) are decided by the database.
//     - id (optional, <= 100 chars): the sample's own id. Then the duplicate key is  id:<id>  (a changed value under the same id is NOT imported again).
//       Without id the duplicate key is  <kind>:<unix seconds of the UTC moment>:<amount in whole g or ml AFTER conversion>.
//     - source_name (optional): the app that wrote the sample. A name that contains "eatntrain" (any case) is skipped (skipped_own): the future phone app
//       must never import its own writes back (no loop).
//     - source is always apple_health_shortcut; the sender cannot choose it.
// 200 {"inserted": n, "duplicates": n, "rejected": [{"index": i, "reason": "..."}], "skipped_own": n}   (index = place in the sender's list; values are never echoed)
//     reasons: bad_record, bad_kind, bad_unit, bad_value, bad_date, bad_id, out_of_range (own checks), and the database's own (date_out_of_range, bad_amount, ...).
//     The rest of the records are imported even when some are rejected.
// Errors, always {"error": "<code>"} and no more:
//   403 forbidden_origin   the request has an Origin header (a web page); Shortcuts and the phone app send none
//   405 method_not_allowed  413 too_large / too_many_records (> 100)  400 bad_request (not JSON, or no "records" list)
//   401 unauthorized       a missing, malformed, unknown, wrong or REVOKED key: the SAME answer, and every one takes at least `minAuthFailMs` (400 ms)
//   429 daily_limit        500 imported rows a day for the person (the database counts)
//   503 unavailable        the database could not be reached or does not have the import yet (nothing about why)   500 failed   anything unexpected
// Order of checks: Origin -> method -> size -> JSON -> key (looked up in the database) -> the structure of the body -> the records.
// A body with a bad structure or too many records is only answered (400 / 413) to a valid key; to anyone else it is 401 like everything else.
// Logs: one line a request: status, key_id (the public 8 characters, only for a valid key), counts, milliseconds. Never the key, its hash, the header, the body or any value.
import type { Config } from './config.ts';
import { sha256Hex } from './hash.ts';
import { convert, parseMoment, type Kind } from './units.ts';

export const SOURCE = 'apple_health_shortcut';

/** A record as the database function health_import wants it: the amount already normalized. */
export type DbRecord = { kind: Kind; amount: number; measured_at: string; source: string; external_key: string };
export type ImportAnswer =
  | { ok: false; reason: string }
  | { ok: true; inserted: number; duplicates: number; rejected: { index: number; reason: string }[] };

export type Deps = {
  config: Config;
  /** The database function health_import (service key, the only thing the service key is used for). Throws when it cannot be reached or does not exist. */
  importRecords: (keyId: string, keyHash: string, records: DbRecord[]) => Promise<ImportAnswer>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** Only kinds and counts. Never a key, a hash, a body or a value. */
  log: (event: Record<string, string | number | boolean | null>) => void;
};

const KEY_RE = /^eth_([A-Za-z0-9_-]{8})_([A-Za-z0-9_-]{43,})$/;
/** What a request without a usable key looks up: it does the same work as any other request and finds nothing. */
const DUMMY_KEY_ID = '00000000';
const DUMMY_HASH = '0'.repeat(64);

type Json = Record<string, unknown>;
type Rejected = { index: number; reason: string };
type Plan = { send: DbRecord[]; sendIndex: number[]; rejected: Rejected[]; skippedOwn: number };

/** One record of the sender's list -> a database record, or the reason it cannot be one. */
function normalize(raw: unknown): { own: true } | { reason: string } | { record: DbRecord } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { reason: 'bad_record' };
  const r = raw as Json;
  if (typeof r.source_name === 'string' && r.source_name.toLowerCase().includes('eatntrain')) return { own: true };
  const kind = typeof r.kind === 'string' ? r.kind.trim().toLowerCase() : '';
  if (kind !== 'weight' && kind !== 'water') return { reason: 'bad_kind' };
  const moment = parseMoment(r.date);
  if (!moment) return { reason: 'bad_date' };
  let id: string | null = null;
  if (r.id !== undefined && r.id !== null) {
    if (typeof r.id !== 'string' || r.id.trim() === '' || r.id.trim().length > 100) return { reason: 'bad_id' };
    id = r.id.trim();
  }
  const converted = convert(kind, r.value, r.unit);
  if (!converted.ok) return { reason: converted.reason };
  return {
    record: {
      kind,
      amount: converted.amount,
      measured_at: moment.iso,
      source: SOURCE,
      external_key: id !== null ? `id:${id}` : `${kind}:${moment.seconds}:${converted.amount}`,
    },
  };
}

function plan(list: unknown[]): Plan {
  const p: Plan = { send: [], sendIndex: [], rejected: [], skippedOwn: 0 };
  list.forEach((raw, index) => {
    const n = normalize(raw);
    if ('own' in n) p.skippedOwn += 1;
    else if ('reason' in n) p.rejected.push({ index, reason: n.reason });
    else {
      p.send.push(n.record);
      p.sendIndex.push(index);
    }
  });
  return p;
}

const isAnswer = (a: unknown): a is ImportAnswer => {
  if (typeof a !== 'object' || a === null) return false;
  const o = a as Json;
  if (o.ok === false) return typeof o.reason === 'string';
  return o.ok === true && Number.isInteger(o.inserted) && Number.isInteger(o.duplicates) && Array.isArray(o.rejected);
};

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const cfg = deps.config;
  const started = deps.now();
  const reply = (status: number, body: Json, extra: Record<string, string | number | boolean | null> = {}) => {
    deps.log({ fn: 'health-import', status, key_id: null, ms: deps.now() - started, ...extra });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  };

  // 1. not for web pages: a browser always sends Origin; Shortcuts and the phone app do not (so there is no CORS answer either)
  if (req.headers.get('origin') !== null) return reply(403, { error: 'forbidden_origin' });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });

  // 2. size, before and after the body is read
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > cfg.maxBodyBytes) return reply(413, { error: 'too_large' });
  let text: string;
  try {
    text = await req.text();
  } catch {
    return reply(400, { error: 'bad_request' });
  }
  if (new TextEncoder().encode(text).length > cfg.maxBodyBytes) return reply(413, { error: 'too_large' });

  // 3. JSON (what is IN it is looked at only for a valid key)
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { error: 'bad_request' });
  }

  // 4. the key: only from the Authorization header
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1] ?? null;
  const parsedKey = token === null ? null : KEY_RE.exec(token);
  const keyId = parsedKey ? parsedKey[1] : DUMMY_KEY_ID;
  // a malformed key does the same work (a hash, one database call) and finds nothing
  const keyHash = parsedKey ? await sha256Hex(token as string) : await sha256Hex('');

  // what the body would send; it is only ANSWERED about after the key is known to be good
  const list = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Json).records : undefined;
  let problem: { status: number; error: string } | null = null;
  let p: Plan = { send: [], sendIndex: [], rejected: [], skippedOwn: 0 };
  if (!Array.isArray(list)) problem = { status: 400, error: 'bad_request' };
  else if (list.length > cfg.maxRecords) problem = { status: 413, error: 'too_many_records' };
  else p = plan(list);

  const unauthorized = async () => {
    const wait = cfg.minAuthFailMs - (deps.now() - started);
    if (wait > 0) await deps.sleep(wait);
    return reply(401, { error: 'unauthorized' });
  };

  let answer: ImportAnswer;
  try {
    // with a problem the database is still asked, with nothing to write: that is how the key is checked
    answer = await deps.importRecords(keyId, keyHash, problem || !parsedKey ? [] : p.send);
  } catch {
    return reply(503, { error: 'unavailable' });
  }
  if (!isAnswer(answer)) return reply(500, { error: 'failed' });
  if (!parsedKey) return unauthorized();
  if (!answer.ok) {
    if (answer.reason === 'unauthorized') return unauthorized();
    if (answer.reason === 'daily_limit') return reply(429, { error: 'daily_limit' }, { key_id: keyId });
    if (answer.reason === 'too_many_records') return reply(413, { error: 'too_many_records' }, { key_id: keyId });
    return reply(500, { error: 'failed' }, { key_id: keyId });
  }

  // 5. a valid key: now the body's own faults can be told
  if (problem) return reply(problem.status, { error: problem.error }, { key_id: keyId });

  // the database numbers the records it was sent; the sender's list has the skipped ones too
  const fromDb = answer.rejected
    .filter((r) => typeof r === 'object' && r !== null && Number.isInteger(r.index) && r.index >= 0 && r.index < p.sendIndex.length && typeof r.reason === 'string')
    .map((r) => ({ index: p.sendIndex[r.index], reason: r.reason }));
  const rejected = [...p.rejected, ...fromDb].sort((a, b) => a.index - b.index);
  return reply(
    200,
    { inserted: answer.inserted, duplicates: answer.duplicates, rejected, skipped_own: p.skippedOwn },
    { key_id: keyId, inserted: answer.inserted, duplicates: answer.duplicates, rejected: rejected.length, skipped_own: p.skippedOwn },
  );
}
