// The one request to Open Food Facts. The address is fixed; the only thing put into it is a code that has already been checked
// (digits only, by barcode.ts). No redirects are followed, there is no retry (a failed request is reported, never repeated), the wait
// and the size of the answer are limited.
import { userAgent, type Config } from './config.ts';

export const OFF_HOST = 'world.openfoodfacts.org';
const FIELDS = 'code,product_name,product_name_lt,product_name_en,generic_name,brands,quantity,serving_quantity,serving_size,nutrition,schema_version';

export type OffFetch =
  | { kind: 'reply'; httpStatus: number; json: unknown }
  | { kind: 'unavailable'; reason: 'timeout' | 'network' | 'server_error' | 'off_limit' | 'blocked' | 'redirect' | 'too_big' | 'not_json' | 'http_other'; httpStatus: number | null };

export type FetchLike = (url: string, init: { method: 'GET'; headers: Record<string, string>; redirect: 'manual'; signal: AbortSignal }) => Promise<Response>;

/** `code` must be digits only (checked by the caller); anything else is refused here again. */
export function offUrl(code: string): string {
  if (!/^[0-9]{8,13}$/.test(code)) throw new Error('bad code');
  return `https://${OFF_HOST}/api/v3.6/product/${code}.json?fields=${FIELDS}`;
}

async function readLimited(res: Response, max: number): Promise<string | null> {
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (declared > max) return null;
  if (!res.body) {
    const text = await res.text();
    return text.length > max ? null : text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export async function fetchOff(code: string, cfg: Config, fetchImpl: FetchLike): Promise<OffFetch> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const res = await fetchImpl(offUrl(code), {
      method: 'GET',
      headers: { 'user-agent': userAgent(cfg), accept: 'application/json' },
      redirect: 'manual',
      signal: controller.signal,
    });
    if (res.status >= 300 && res.status < 400) return { kind: 'unavailable', reason: 'redirect', httpStatus: res.status };
    if (res.status === 429) return { kind: 'unavailable', reason: 'off_limit', httpStatus: 429 };
    if (res.status === 403 || res.status === 401) return { kind: 'unavailable', reason: 'blocked', httpStatus: res.status };
    if (res.status >= 500) return { kind: 'unavailable', reason: 'server_error', httpStatus: res.status };
    // 200 and 404 both carry a JSON body ("product_not_found" is a 404 with a body); other codes are not understood
    if (res.status !== 200 && res.status !== 404) return { kind: 'unavailable', reason: 'http_other', httpStatus: res.status };
    const text = await readLimited(res, cfg.maxReplyBytes);
    if (text === null) return { kind: 'unavailable', reason: 'too_big', httpStatus: res.status };
    try {
      return { kind: 'reply', httpStatus: res.status, json: JSON.parse(text) };
    } catch {
      return { kind: 'unavailable', reason: 'not_json', httpStatus: res.status };
    }
  } catch (e) {
    const timedOut = controller.signal.aborted || (e instanceof Error && e.name === 'AbortError');
    return { kind: 'unavailable', reason: timedOut ? 'timeout' : 'network', httpStatus: null };
  } finally {
    clearTimeout(timer);
  }
}
