import { classifyReply, createPhotoApi, PhotoError, type PhotoErrorKind } from '@/data/photo';

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const GOOD = { request_id: 'r', model: 'm', dropped: 0, items: [{ key: 'i1', name: 'x', grams: 100, kind: 'food', include_by_default: true, prepared: 'raw', match: 'none', food_id: null, suggested_food_id: null, candidates: [], warning: null, estimate: null }] };
const req = (over = {}) => ({ requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', imageBase64: 'AAAA', mediaType: 'image/jpeg' as const, note: null, ...over });
const api = (fetchImpl: typeof fetch, extra = {}) => createPhotoApi({ url: 'https://p.example.test/', getToken: async () => 'tok', fetchImpl, ...extra });
const kindOf = async (p: Promise<unknown>): Promise<PhotoErrorKind | 'ok'> => p.then(() => 'ok' as const, (e: unknown) => (e instanceof PhotoError ? e.kind : 'failed'));

describe('the function address and what is sent', () => {
  it('posts to the function with the sign-in token, the request id, the photo and the note (only when there is one)', async () => {
    const f = jest.fn().mockImplementation(async () => reply(200, GOOD));
    await api(f).recognize(req({ note: 'ryžiai virti' }));
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://p.example.test/functions/v1/photo-log');
    expect(init.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body)).toEqual({ request_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', image_base64: 'AAAA', media_type: 'image/jpeg', own_foods: true, accepts_ml: true, note: 'ryžiai virti' });
    await api(f).recognize(req());
    expect(JSON.parse(f.mock.calls[1][1].body)).not.toHaveProperty('note');
  });
  it('no token: nothing is sent', async () => {
    const f = jest.fn();
    expect(await kindOf(createPhotoApi({ url: 'u', getToken: async () => null, fetchImpl: f }).recognize(req()))).toBe('auth');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('every answer of the function has its own kind', () => {
  it.each([
    [503, 'ai_not_configured', 'not_configured'],
    [503, 'no_credit', 'no_credit'],
    [429, 'day_limit', 'day_limit'],
    [429, 'month_limit', 'month_limit'],
    [429, 'ai_busy', 'busy'],
    [409, 'running', 'running'],
    [410, 'expired', 'expired'],
    [504, 'timeout', 'timeout'],
    [422, 'refused', 'refused'],
    [502, 'bad_answer', 'bad_answer'],
    [413, 'too_large', 'too_large'],
    [401, 'not_signed_in', 'auth'],
    [502, 'ai_failed', 'failed'],
    [502, 'ai_rejected', 'rejected'],
    [500, 'whatever', 'failed'],
  ] as const)('%i %s → %s', async (status, error, kind) => {
    expect(classifyReply(status, { error })).toBe(kind);
    expect(await kindOf(api(jest.fn().mockResolvedValue(reply(status, { error }))).recognize(req()))).toBe(kind);
  });
  it('an unreadable or wrong answer is not trusted', async () => {
    expect(await kindOf(api(jest.fn().mockResolvedValue(reply(200, { nope: 1 }))).recognize(req()))).toBe('bad_answer');
    expect(await kindOf(api(jest.fn().mockResolvedValue(new Response('<html>', { status: 200 }))).recognize(req()))).toBe('bad_answer');
    expect(classifyReply(500, null)).toBe('failed');
  });
  it('no connection is "offline"', async () => {
    expect(await kindOf(api(jest.fn().mockRejectedValue(new TypeError('Failed to fetch'))).recognize(req()))).toBe('offline');
  });
});

describe('waiting and cancelling', () => {
  const hang = (): typeof fetch => ((_u: unknown, init: RequestInit) => new Promise((_ok, no) => {
      const stop = () => no(new DOMException('aborted', 'AbortError'));
      if (init.signal!.aborted) stop(); // like the real fetch
      else init.signal!.addEventListener('abort', stop);
    })) as unknown as typeof fetch;
  it('"Atšaukti" ends the wait as "cancelled"', async () => {
    const ctl = new AbortController();
    const p = kindOf(api(hang()).recognize(req({ signal: ctl.signal })));
    ctl.abort();
    expect(await p).toBe('cancelled');
  });
  it('waiting too long is a "timeout"', async () => {
    expect(await kindOf(api(hang(), { waitMs: 20 }).recognize(req()))).toBe('timeout');
  });
});

describe('a meal described in words', () => {
  const TEXT_ANSWER = { request_id: 'r', model: 'm', mode: 'text', today: '2026-12-23', dropped: 0, items: [{ ...GOOD.items[0], day: '2026-12-22', meal: 'pietus' }] };
  it('posts the text (no picture) with mode "text", the request id and the sign-in token', async () => {
    const f = jest.fn().mockImplementation(async () => reply(200, TEXT_ANSWER));
    const r = await api(f).recognizeText({ requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', text: 'vakar pietūs: sriuba' });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://p.example.test/functions/v1/photo-log');
    expect(init.headers.authorization).toBe('Bearer tok');
    const body = JSON.parse(init.body);
    expect(body).toEqual({ request_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', mode: 'text', text: 'vakar pietūs: sriuba', own_foods: true, accepts_ml: true });
    expect(body).not.toHaveProperty('image_base64');
    expect(r.suggestions.i1).toEqual({ day: '2026-12-22', meal: 'pietus' });
  });
  it('a photo answer (no "text" mode) is not accepted as a text answer', async () => {
    expect(await kindOf(api(jest.fn().mockResolvedValue(reply(200, GOOD))).recognizeText({ requestId: 'r', text: 'x' }))).toBe('bad_answer');
  });
  it('has the same error kinds as a photo', async () => {
    expect(await kindOf(api(jest.fn().mockResolvedValue(reply(429, { error: 'day_limit' }))).recognizeText({ requestId: 'r', text: 'x' }))).toBe('day_limit');
    expect(await kindOf(api(jest.fn().mockResolvedValue(reply(429, { error: 'ai_busy' }))).recognizeText({ requestId: 'r', text: 'x' }))).toBe('busy');
    expect(await kindOf(api(jest.fn().mockRejectedValue(new TypeError('x'))).recognizeText({ requestId: 'r', text: 'x' }))).toBe('offline');
  });
});

describe('a correction (Patikslinti)', () => {
  const TEXT_ANSWER = { request_id: 'r', model: 'm', mode: 'text', today: '2026-12-23', dropped: 0, items: [{ ...GOOD.items[0], day: null, meal: null }] };
  const refine = { correction: 'tai kalakutiena', previous: [{ name: 'vištiena', grams: 120, locked: false }, { name: 'duona', grams: 40, locked: true, product: 'Duona' }] };
  it('a photo correction sends the picture again with a NEW request id, the note, the correction and the previous lines', async () => {
    const f = jest.fn().mockImplementation(async () => reply(200, GOOD));
    await api(f).recognize(req({ requestId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', note: 'be padažo', refine }));
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body).toMatchObject({ request_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', note: 'be padažo', correction: 'tai kalakutiena', previous_answer: { items: refine.previous } });
    expect(typeof body.image_base64).toBe('string');
  });
  it('a text correction sends the same text with the correction', async () => {
    const f = jest.fn().mockImplementation(async () => reply(200, TEXT_ANSWER));
    await api(f).recognizeText({ requestId: 'r', text: 'vakar pietūs', refine });
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body).toMatchObject({ mode: 'text', text: 'vakar pietūs', correction: 'tai kalakutiena', previous_answer: { items: refine.previous } });
  });
  it('a first request has neither (nothing is sent that was not asked)', async () => {
    const f = jest.fn().mockImplementation(async () => reply(200, GOOD));
    await api(f).recognize(req());
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body).not.toHaveProperty('correction');
    expect(body).not.toHaveProperty('previous_answer');
  });
});
