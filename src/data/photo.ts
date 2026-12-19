// Talking to the Edge Function "photo-log". The photo and the note are sent only to it, and only after the person agreed.
import { parsePhotoResponse, type PhotoResponse } from '../domain/photo';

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
  | 'too_large'
  | 'failed'
  | 'cancelled';

export class PhotoError extends Error {
  constructor(readonly kind: PhotoErrorKind) {
    super(kind);
    this.name = 'PhotoError';
  }
}

export type PhotoRequest = { requestId: string; imageBase64: string; mediaType: 'image/jpeg'; note: string | null; signal?: AbortSignal };
export type PhotoApi = {
  /** Sends the photo and gets products and grams back. Throws PhotoError. */
  recognize(request: PhotoRequest): Promise<PhotoResponse>;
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

export function createPhotoApi({ url, getToken, fetchImpl, waitMs = PHOTO_WAIT_MS }: Deps): PhotoApi {
  const endpoint = `${url.replace(/\/$/, '')}/functions/v1/photo-log`;
  return {
    async recognize(request) {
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
            body: JSON.stringify({ request_id: request.requestId, image_base64: request.imageBase64, media_type: request.mediaType, ...(request.note ? { note: request.note } : {}) }),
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
        const parsed = parsePhotoResponse(body);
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
    },
  };
}
