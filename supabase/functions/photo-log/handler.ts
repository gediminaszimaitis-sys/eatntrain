// The whole request, with every outside thing (sign-in check, database, AI) passed in, so it can be tested
// without any of them. Order: origin -> method -> size -> sign-in -> body -> key -> place in the limit -> AI -> answer.
import { buildCatalog, type CatalogFood } from './catalog.ts';
import { resolveItems, validateAnswer, validateSummary, type ResolvedItem } from './answer.ts';
import { costUsd, type Tokens } from './cost.ts';
import { validateLabel, type LabelResult } from './label.ts';
import { cleanText, dateHints, vilniusToday, type Meal } from './text.ts';
import { cleanCorrection, validatePrevious, type PreviousItem } from './refine.ts';
import type { Config } from './config.ts';

export type AiErrorKind = 'no_credit' | 'busy' | 'timeout' | 'bad_key' | 'refused' | 'bad_answer' | 'rejected' | 'failed';
export type AiErrorDetail = { ai_status: number | null; ai_error_type: string | null; ai_request_id: string | null; ai_error_code: string | null; ai_retry_after: boolean | null; ai_error_message: string | null };
export class AiError extends Error {
  /** detail: the HTTP status, the error type, the request id, the error code and (only for a refused request, 400/413/422) the first 200 characters of the AI service's error message - never the photo, the note, a key or our own request. */
  constructor(public kind: AiErrorKind, public tokens: Tokens | null = null, public detail: AiErrorDetail | null = null) {
    super(kind);
  }
}

export type Reserve = { state: 'go' | 'running' | 'done' | 'expired' | 'day_limit' | 'month_limit'; response?: unknown };
export type Deps = {
  config: Config;
  auth: (token: string) => Promise<{ id: string } | null>;
  usage: {
    reserve: (userId: string, requestId: string, p: { dayLimit: number; monthLimit: number; model: string }) => Promise<Reserve>;
    finish: (userId: string, requestId: string, p: { tokens: Tokens; costUsd: number | null; response: unknown; keepHours: number }) => Promise<void>;
    fail: (userId: string, requestId: string, p: { kind: string; tokens: Tokens | null; costUsd: number | null }) => Promise<void>;
    /** Marks the reserved call as a label reading (ai_usage.kind). */
    setKind?: (userId: string, requestId: string, kind: 'photo' | 'label' | 'text') => Promise<void>;
  };
  /** Reference (USDA) foods, and with includeOwn also the person's own, not deleted foods. */
  loadFoods: (token: string, userId: string, includeOwn: boolean, acceptsMl: boolean) => Promise<CatalogFood[]>;
  readLabel?: (input: { imageBase64: string; mediaType: string; signal: AbortSignal }) => Promise<{ raw: unknown; tokens: Tokens }>;
  /** A meal described in words: the cleaned text, today's and nearby days (written out) and the food list. */
  recognizeText?: (input: { text: string; daysText: string; catalogText: string; refine?: Refine; signal: AbortSignal }) => Promise<{ raw: unknown; tokens: Tokens }>;
  /** The clock (tests pass a fixed one). */
  now?: () => Date;
  recognize: (input: { imageBase64: string; mediaType: string; note: string | null; catalogText: string; refine?: Refine; signal: AbortSignal }) => Promise<{ raw: unknown; tokens: Tokens }>;
  /** Pause between two tries to save the result (tests pass a no-op). */
  sleep?: (ms: number) => Promise<void>;
  /** Only counts and kinds. Never the photo, the note, ids or the answer. */
  log: (event: Record<string, string | number | boolean>) => void;
};

/** A correction of an answer that was already shown ("Patikslinti"): the cleaned correction and the checked previous lines. */
export type Refine = { correction: string; previous: PreviousItem[] };
/** summary: one short Lithuanian sentence about what the AI assumed was eaten (no nutrition values); null when there is none or it was refused. An older app ignores it. */
export type PhotoResponse = { request_id: string; model: string; items: ResolvedItem[]; dropped: number; summary: string | null };
/** The answer for a text: `today` is the day the dates were worked out from (the app shows it, so a different clock is visible). */
export type TextResponse = { request_id: string; model: string; mode: 'text'; today: string; items: ResolvedItem[]; dropped: number; summary: string | null };
export type { Meal };
export type LabelResponse = { request_id: string; model: string; mode: 'label'; label: LabelResult; dropped: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MEDIA = ['image/jpeg', 'image/png', 'image/webp'];
const NOTE_MAX = 300;

/** The first bytes of the file must really be a picture of the kind that was announced. */
export function sniffImage(base64: string): string | null {
  let head: Uint8Array;
  try {
    const bin = atob(base64.slice(0, 32).replace(/=+$/, '').padEnd(Math.ceil(Math.min(base64.length, 32) / 4) * 4, '='));
    head = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png';
  if (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 && head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50) return 'image/webp';
  return null;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const cfg = deps.config;
  const started = Date.now();
  const origin = req.headers.get('origin');
  const allowed = !!origin && cfg.allowedOrigins.includes(origin.replace(/\/$/, ''));
  const cors: Record<string, string> = allowed
    ? { 'access-control-allow-origin': origin!, vary: 'Origin', 'access-control-allow-headers': 'authorization, content-type, x-client-info, apikey', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-max-age': '600' }
    : { vary: 'Origin' };
  const reply = (status: number, body: Record<string, unknown>, outcome: string, extra: Record<string, string | number | boolean> = {}) => {
    deps.log({ outcome, status, ms: Date.now() - started, ...extra });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors } });
  };

  // 1. only our own web address (a missing or foreign Origin is refused, also for the pre-flight request)
  if (!allowed) return reply(403, { error: 'forbidden_origin' }, 'forbidden_origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' }, 'method');

  // 2. size, before the body is read
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > cfg.maxBodyBytes) return reply(413, { error: 'too_large' }, 'too_large');

  // 3. signed in
  const auth = req.headers.get('authorization') ?? '';
  const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
  if (!token) return reply(401, { error: 'not_signed_in' }, 'no_token');
  let user: { id: string } | null = null;
  try {
    user = await deps.auth(token);
  } catch {
    return reply(503, { error: 'auth_unavailable' }, 'auth_unavailable');
  }
  if (!user) return reply(401, { error: 'not_signed_in' }, 'bad_token');

  // 4. the request
  const text = await req.text();
  if (text.length > cfg.maxBodyBytes) return reply(413, { error: 'too_large' }, 'too_large');
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not an object');
    body = parsed as Record<string, unknown>;
  } catch {
    return reply(400, { error: 'bad_request', field: 'body' }, 'bad_request');
  }
  const requestId = typeof body.request_id === 'string' ? body.request_id : '';
  if (!UUID.test(requestId)) return reply(400, { error: 'bad_request', field: 'request_id' }, 'bad_request');
  const mode = body.mode === undefined ? 'photo' : body.mode;
  if (mode !== 'photo' && mode !== 'label' && mode !== 'text') return reply(400, { error: 'bad_request', field: 'mode' }, 'bad_request');
  const isText = mode === 'text';
  const image = typeof body.image_base64 === 'string' ? body.image_base64 : '';
  const mediaType = typeof body.media_type === 'string' ? body.media_type : '';
  if (!isText) {
    if (!MEDIA.includes(mediaType) || image.length < 100 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) return reply(400, { error: 'bad_request', field: 'image' }, 'bad_request');
    if (sniffImage(image) !== mediaType) return reply(400, { error: 'bad_request', field: 'image_type' }, 'bad_request');
  }
  const mealText = isText ? cleanText(body.text) : null;
  if (isText && mealText === null) return reply(400, { error: 'bad_request', field: 'text' }, 'bad_request');
  const isLabel = mode === 'label';
  if (body.own_foods !== undefined && typeof body.own_foods !== 'boolean') return reply(400, { error: 'bad_request', field: 'own_foods' }, 'bad_request');
  const includeOwn = body.own_foods === true;
  // only an app that says it can show a drink in ml is offered the drinks that are per 100 ml (the AI gives grams, which are never ml)
  const acceptsMl = body.accepts_ml === true;
  let note: string | null = null;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string' || body.note.length > NOTE_MAX) return reply(400, { error: 'bad_request', field: 'note' }, 'bad_request');
    // angle brackets are removed, so the note cannot close its own <user_note> wrapper
    note = body.note.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim() || null;
  }

  // a correction of an answer already shown: both parts or neither; a label reading has nothing to correct
  let refine: Refine | undefined;
  if (body.correction !== undefined || body.previous_answer !== undefined) {
    if (isLabel) return reply(400, { error: 'bad_request', field: 'correction' }, 'bad_request');
    const correction = cleanCorrection(body.correction);
    if (correction === null) return reply(400, { error: 'bad_request', field: 'correction' }, 'bad_request');
    const previous = validatePrevious(body.previous_answer, isText ? { today: vilniusToday((deps.now ?? (() => new Date()))()) } : null);
    if (previous === null) return reply(400, { error: 'bad_request', field: 'previous_answer' }, 'bad_request');
    refine = { correction, previous };
  }

  // 5. no key: nothing is reserved, nothing is called
  if (!cfg.hasKey) return reply(503, { error: 'ai_not_configured' }, 'no_key');

  // 6. the place in the limits (atomic) and the answer to a repeated request id
  let slot;
  try {
    slot = await deps.usage.reserve(user.id, requestId, { dayLimit: cfg.dayLimit, monthLimit: cfg.monthLimit, model: cfg.model });
  } catch {
    return reply(503, { error: 'usage_unavailable' }, 'usage_unavailable');
  }
  if (slot.state === 'done') return reply(200, slot.response as Record<string, unknown>, 'repeat_answer');
  if (slot.state === 'running') return reply(409, { error: 'running' }, 'running');
  if (slot.state === 'expired') return reply(410, { error: 'expired' }, 'expired');
  if (slot.state === 'day_limit' || slot.state === 'month_limit') return reply(429, { error: slot.state }, slot.state);

  // 7. the AI
  // A time out or an unclear error AFTER the AI was called may still have been paid for: it is recorded with 0 tokens,
  // which counts as one used place (a failure before the call, with no tokens at all, gives the place back).
  const mayBePaid = (kind: string) => kind === 'timeout' || kind === 'failed';
  const failWith = async (kind: string, tokens: Tokens | null) => {
    const recorded: Tokens | null = tokens ?? (mayBePaid(kind) ? { input: 0, output: 0 } : null);
    try {
      await deps.usage.fail(user!.id, requestId, { kind, tokens: recorded, costUsd: tokens ? costUsd(cfg.model, tokens) : null });
    } catch {
      deps.log({ outcome: 'fail_record_error' });
    }
  };
  // The same place in the limits, the same saved answer and the same recording of failures serve a label photo too.
  const saveAndReply = async (response: Record<string, unknown>, tokens: Tokens, extra: Record<string, string | number | boolean>) => {
    const cost = costUsd(cfg.model, tokens);
    // Saving the result must not be lost: try three times. If it still fails, say so in the log and record the call as
    // paid (failed with its tokens), so a repeat of the same id uses up a new place instead of being a free second call.
    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    let saved = false;
    for (let attempt = 1; attempt <= 3 && !saved; attempt++) {
      try {
        await deps.usage.finish(user!.id, requestId, { tokens, costUsd: cost, response, keepHours: cfg.keepHours });
        saved = true;
      } catch {
        deps.log({ outcome: 'finish_record_error', attempt });
        if (attempt < 3) await sleep(attempt * 400);
      }
    }
    if (!saved) {
      try {
        await deps.usage.fail(user!.id, requestId, { kind: 'finish_lost', tokens, costUsd: cost });
      } catch {
        deps.log({ outcome: 'finish_lost_unrecorded' });
      }
    }
    return reply(200, response, 'ok', { input_tokens: tokens.input, output_tokens: tokens.output, ...extra });
  };
  const aiFailed = async (e: unknown, ctl: AbortController) => {
    const kind: AiErrorKind = e instanceof AiError ? e.kind : ctl.signal.aborted ? 'timeout' : 'failed';
    await failWith(kind, e instanceof AiError ? e.tokens : null);
    const status = { no_credit: 503, busy: 429, timeout: 504, bad_key: 503, refused: 422, bad_answer: 502, rejected: 502, failed: 502 }[kind];
    const code = { no_credit: 'no_credit', busy: 'ai_busy', timeout: 'timeout', bad_key: 'ai_not_configured', refused: 'refused', bad_answer: 'bad_answer', rejected: 'ai_rejected', failed: 'ai_failed' }[kind];
    return reply(status, { error: code }, `ai_${kind}`, e instanceof AiError && e.detail ? (Object.fromEntries(Object.entries(e.detail).filter(([, v]) => v !== null)) as Record<string, string | number | boolean>) : {});
  };

  if (isLabel) {
    if (!deps.readLabel) {
      await failWith('label_unavailable', null);
      return reply(503, { error: 'ai_not_configured' }, 'no_label_reader');
    }
    try {
      await deps.usage.setKind?.(user.id, requestId, 'label');
    } catch {
      deps.log({ outcome: 'set_kind_error' }); // only the kind of the row; the reading goes on
    }
    const lctl = new AbortController();
    const ltimer = setTimeout(() => lctl.abort(), cfg.aiTimeoutMs);
    let lres;
    try {
      lres = await deps.readLabel({ imageBase64: image, mediaType, signal: lctl.signal });
    } catch (e) {
      return aiFailed(e, lctl);
    } finally {
      clearTimeout(ltimer);
    }
    const lchecked = validateLabel(lres.raw);
    if (!lchecked) {
      await failWith('bad_answer', lres.tokens);
      return reply(502, { error: 'bad_answer' }, 'ai_bad_answer');
    }
    const lresponse: LabelResponse = { request_id: requestId, model: cfg.model, mode: 'label', label: lchecked.label, dropped: lchecked.dropped };
    return saveAndReply(lresponse as unknown as Record<string, unknown>, lres.tokens, { variants: lchecked.label.variants.length });
  }

  if (isText) {
    if (!deps.recognizeText) {
      await failWith('text_unavailable', null);
      return reply(503, { error: 'ai_not_configured' }, 'no_text_reader');
    }
    try {
      await deps.usage.setKind?.(user.id, requestId, 'text');
    } catch {
      deps.log({ outcome: 'set_kind_error' }); // only the kind of the row; the call goes on
    }
  }
  let foods: CatalogFood[];
  try {
    foods = await deps.loadFoods(token, user.id, includeOwn, acceptsMl);
  } catch {
    await failWith('foods_unavailable', null);
    return reply(503, { error: 'foods_unavailable' }, 'foods_unavailable');
  }
  if (foods.length === 0) {
    await failWith('foods_empty', null);
    return reply(503, { error: 'foods_unavailable' }, 'foods_empty');
  }
  const catalog = buildCatalog(foods);
  const today = vilniusToday((deps.now ?? (() => new Date()))());
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), cfg.aiTimeoutMs);
  let result;
  try {
    result = isText
      ? await deps.recognizeText!({ text: mealText!, daysText: dateHints(today), catalogText: catalog.text, ...(refine ? { refine } : {}), signal: ctl.signal })
      : await deps.recognize({ imageBase64: image, mediaType, note, catalogText: catalog.text, ...(refine ? { refine } : {}), signal: ctl.signal });
  } catch (e) {
    return aiFailed(e, ctl);
  } finally {
    clearTimeout(timer);
  }

  // 8. check and resolve the answer
  const checked = validateAnswer(result.raw, isText ? { today } : undefined);
  if (!checked) {
    await failWith('bad_answer', result.tokens);
    return reply(502, { error: 'bad_answer' }, 'ai_bad_answer');
  }
  const items = resolveItems(checked.items, catalog);
  // one sentence for the meal; without any food there is nothing to say
  const said = validateSummary((result.raw as Record<string, unknown>).summary);
  const summary = items.length === 0 ? null : said.summary;
  const summaryState = items.length === 0 && said.state === 'present' ? 'missing' : said.state;
  const response: PhotoResponse | TextResponse = isText
    ? { request_id: requestId, model: cfg.model, mode: 'text', today, items, dropped: checked.dropped, summary }
    : { request_id: requestId, model: cfg.model, items, dropped: checked.dropped, summary };
  // counters only: never a food, a dish name or the summary text
  const dishes = new Set(items.filter((i) => i.dish).map((i) => i.dish!.toLowerCase()));
  return saveAndReply(response as unknown as Record<string, unknown>, result.tokens, {
    items: items.length, dish_groups: dishes.size, dish_parts: items.filter((i) => i.dish).length, summary: summaryState,
  });
}
