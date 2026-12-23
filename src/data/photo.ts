// Talking to the Edge Function "photo-log". The photo and the note are sent only to it, and only after the person agreed.
import { parseLabelResponse, type LabelResult } from '../domain/own-food';
import { parsePhotoResponse, type PhotoResponse, type PreviousPayload } from '../domain/photo';
import { parseTextResponse, type TextResponse } from '../domain/text-log';

/** Why a request failed. Each one has its own message on the screen; every message also offers "Įrašyti ranka". */
export type PhotoErrorKind =
  | 'offline' // no connection (the photo and the note stay; "Bandyti dar kartą" uses the same request id)
  | 'auth' // not signed in any more
  | 'not_configured' // "AI dar neįjungtas": no key on the server, or the server's key was refused
  | 'no_credit'
  | 'day_limit'
  | 'month_limit'
  | 'busy' // the AI service is busy
  | 'running' // the same request is still being processed
  | 'expired' // the saved answer for this request id is gone: take the photo again
  | 'timeout'
  | 'refused'
  | 'bad_answer'
  | 'rejected' // the AI service refused the request itself (HTTP 400): the same photo gives the same answer, so no retry
  | 'too_large'
  | 'failed'
  | 'cancelled';

export class PhotoError extends Error {
  constructor(readonly kind: PhotoErrorKind) {
    super(kind);
    this.name = 'PhotoError';
  }
}

/** "Patikslinti": the person's short correction and the previous answer's lines (the locked ones stay as they are). A NEW request id. */
export type Refine = { correction: string; previous: PreviousPayload[] };
export type PhotoRequest = { requestId: string; imageBase64: string; mediaType: 'image/jpeg'; note: string | null; refine?: Refine; signal?: AbortSignal };
export type LabelRequest = { requestId: string; imageBase64: string; mediaType: 'image/jpeg'; signal?: AbortSignal };
export type TextRequest = { requestId: string; text: string; refine?: Refine; signal?: AbortSignal };
export type PhotoApi = {
  /** Sends a meal described in words (no picture) and gets products, grams and the suggested day and meal back. Throws PhotoError. */
  recognizeText(request: TextRequest): Promise<TextResponse>;
  /** Sends the photo and gets products and grams back. The person's own products are in the AI's list too. Throws PhotoError. */
  recognize(request: PhotoRequest): Promise<PhotoResponse>;
  /** Sends a photo of a nutrition label and gets the printed numbers back (nothing is saved by it). Throws PhotoError. */
  readLabel(request: LabelRequest): Promise<{ label: LabelResult; dropped: number }>;
};

/** The waiting time the app allows: a little more than the function's own 60 s. */
export const PHOTO_WAIT_MS = 75_000;

type Deps = { url: string; getToken: () => Promise<string | null>; fetchImpl?: typeof fetch; waitMs?: number };

const BY_CODE: Record<string, PhotoErrorKind> = {
  ai_not_configured: 'not_configured',
  no_credit: 'no_credit',
  day_limit: 'day_limit',
  month_limit: 'month_limit',
  ai_busy: 'busy',
  running: 'running',
  expired: 'expired',
  timeout: 'timeout',
  refused: 'refused',
  bad_answer: 'bad_answer',
  too_large: 'too_large',
  not_signed_in: 'auth',
  forbidden_origin: 'failed',
  ai_failed: 'failed',
  ai_rejected: 'rejected',
};

/** Pure: the error the function's answer stands for. */
export function classifyReply(status: number, body: unknown): PhotoErrorKind {
  const code = typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string' ? (body as { error: string }).error : '';
  if (BY_CODE[code]) return BY_CODE[code];
  if (status === 401) return 'auth';
  if (status === 413) return 'too_large';
  if (status === 504) return 'timeout';
  if (status === 429) return 'busy';
  return 'failed';
}

const refinePart = (r?: Refine) => (r ? { correction: r.correction, previous_answer: { items: r.previous } } : {});

export function createPhotoApi({ url, getToken, fetchImpl, waitMs = PHOTO_WAIT_MS }: Deps): PhotoApi {
  const endpoint = `${url.replace(/\/$/, '')}/functions/v1/photo-log`;
  async function send<T>(request: { signal?: AbortSignal }, payload: Record<string, unknown>, parse: (body: unknown) => T | null): Promise<T> {
    {
      const token = await getToken();
      if (!token) throw new PhotoError('auth');
      const ctl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, waitMs);
      const onAbort = () => ctl.abort();
      if (request.signal?.aborted) ctl.abort();
      request.signal?.addEventListener('abort', onAbort);
      try {
        let res: Response;
        try {
          res = await (fetchImpl ?? fetch)(endpoint, {
            method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify(payload),
            signal: ctl.signal,
          });
        } catch (e) {
          if (timedOut) throw new PhotoError('timeout');
          if (ctl.signal.aborted) throw new PhotoError('cancelled');
          throw new PhotoError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : e instanceof TypeError ? 'offline' : 'failed');
        }
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        if (!res.ok) throw new PhotoError(classifyReply(res.status, body));
        const parsed = parse(body);
        if (!parsed) throw new PhotoError('bad_answer');
        return parsed;
      } catch (e) {
        if (e instanceof PhotoError) throw e;
        if (timedOut) throw new PhotoError('timeout');
        if (ctl.signal.aborted) throw new PhotoError('cancelled');
        throw new PhotoError('failed');
      } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener('abort', onAbort);
      }
    }
  }
  return {
    recognize: (request) =>
      send(
        request,
        { request_id: request.requestId, image_base64: request.imageBase64, media_type: request.mediaType, own_foods: true, accepts_ml: true, ...(request.note ? { note: request.note } : {}), ...refinePart(request.refine) },
        parsePhotoResponse,
      ),
    recognizeText: (request) =>
      send(request, { request_id: request.requestId, mode: 'text', text: request.text, own_foods: true, accepts_ml: true, ...refinePart(request.refine) }, parseTextResponse),
    readLabel: (request) =>
      send(request, { request_id: request.requestId, image_base64: request.imageBase64, media_type: request.mediaType, mode: 'label' }, parseLabelResponse),
  };
}
