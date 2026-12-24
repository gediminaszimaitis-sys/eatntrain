import type { Page, Route } from '@playwright/test';

import { lt } from '../src/i18n/lt';
import { accountBehaviour, handleAccount, type AccountBehaviour } from './fake-account-server';
import { handleExport, type ExportBehaviour } from './fake-export-server';
import { diaryBehaviour, handleDiary, type DiaryBehaviour } from './fake-diary-server';
import { FAKE_FOODS, fakeSearch } from './fake-foods';

/** The made-up address the "published" test build was built with (see scripts/e2e-server.mjs). */
export const FAKE_SUPABASE = 'http://127.0.0.1:54321';
export const GOOD = { email: 'savininkas@example.invalid', password: 'teisingas-slaptazodis' };

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

function session(email: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id: 'aaaaaaaa-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  return {
    access_token: `${b64({ alg: 'ES256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', exp })}.made-up`,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: 'made-up-refresh',
    user,
  };
}

/**
 * Answers the browser's requests to the made-up Supabase address, like a real login server would:
 * the right details sign in, wrong ones get "invalid_credentials", and "pamesta@..." makes the server fail.
 * `calls` records what the app asked for.
 */
export type FoodsMode = 'ok' | 'offline' | 'expired' | 'error';
/** What the product requests get: change `mode` during a test to switch the fake server's behaviour. */
export const foodsBehaviour = (): { mode: FoodsMode; searches: string[] } => ({ mode: 'ok', searches: [] });

/** What the made-up "photo-log" server function does. `reply` is read at every call, so a test can change it on the way. */
export type PhotoReply = { status: number; body: unknown } | 'offline';
export type PhotoBehaviour = {
  reply: PhotoReply;
  /** Milliseconds the answer is held back (to press "Atšaukti" meanwhile). */
  delayMs: number;
  /** Every request the app sent: the body and the Origin header. */
  requests: { body: { request_id: string; image_base64: string; media_type: string; note?: string | null; mode?: string; text?: string; correction?: string; previous_answer?: { items: { name: string; grams?: number; ml?: number; locked: boolean; removed?: boolean; product?: string; day?: string; meal?: string }[] } }; auth: string | undefined }[];
};
export const photoBehaviour = (): PhotoBehaviour => ({ reply: { status: 200, body: { items: [] } }, delayMs: 0, requests: [] });

/** What the made-up "barcode-lookup" server function does. `reply` is read at every call; `store` puts a product in the made-up off_foods table. */
export type LookupReply = { status: number; body: unknown } | 'offline';
export type LookupBehaviour = { reply: LookupReply; requests: { code: string; auth: string | undefined }[]; delayMs: number };
export const lookupBehaviour = (): LookupBehaviour => ({ reply: { status: 200, body: { status: 'not_found' } }, requests: [], delayMs: 0 });

export async function fakeSupabase(page: Page, foods = foodsBehaviour(), diary: DiaryBehaviour = diaryBehaviour(), photo: PhotoBehaviour = photoBehaviour(), account: AccountBehaviour = accountBehaviour(), lookup: LookupBehaviour = lookupBehaviour(), exportData: ExportBehaviour | null = null) {
  const calls: string[] = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });

  await page.route(`${FAKE_SUPABASE}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    calls.push(`${req.method()} ${url.pathname}`);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === '/functions/v1/photo-log') {
      const body = req.postDataJSON() as PhotoBehaviour['requests'][number]['body'];
      photo.requests.push({ body, auth: req.headers()['authorization'] });
      if (photo.delayMs > 0) await new Promise((r) => setTimeout(r, photo.delayMs));
      const reply = photo.reply;
      if (reply === 'offline') return route.abort('internetdisconnected');
      return json(route, reply.status, reply.body);
    }
    if (url.pathname === '/functions/v1/barcode-lookup') {
      const { code } = req.postDataJSON() as { code: string };
      lookup.requests.push({ code, auth: req.headers()['authorization'] });
      if (lookup.delayMs > 0) await new Promise((r) => setTimeout(r, lookup.delayMs));
      const reply = lookup.reply;
      if (reply === 'offline') return route.abort('internetdisconnected');
      return json(route, reply.status, reply.body);
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const { email, password } = req.postDataJSON() as { email: string; password: string };
      if (email.startsWith('pamesta')) return json(route, 503, { message: 'down' });
      if (email === GOOD.email && password === GOOD.password) return json(route, 200, session(email));
      return json(route, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      return json(route, 200, session(GOOD.email));
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (foods.mode === 'offline') return route.abort('internetdisconnected');
      if (foods.mode === 'expired') return json(route, 401, { code: 'PGRST301', message: 'JWT expired', details: null, hint: null });
      if (foods.mode === 'error') return json(route, 500, { code: 'XX000', message: 'boom', details: null, hint: null });
      if (exportData && (await handleExport(route, req, url, exportData, json))) return;
      if (await handleDiary(route, req, url, diary, json)) return;
      if (await handleAccount(route, req, url, account, json)) return;
      if (url.pathname === '/rest/v1/rpc/search_reference_foods') {
        const { q } = req.postDataJSON() as { q: string };
        foods.searches.push(q);
        // "ki" is answered late, to prove that a late old answer does not replace a newer one.
        if (q.trim() === 'ki') {
          await new Promise((r) => setTimeout(r, 1500));
          return json(route, 200, [FAKE_FOODS[5]]);
        }
        return json(route, 200, fakeSearch(q));
      }
      if (url.pathname === '/rest/v1/reference_foods') {
        const id = (url.searchParams.get('id') ?? '').replace('eq.', '');
        const found = FAKE_FOODS.find((f) => f.id === id);
        // maybeSingle() asks for a list and picks the row itself, like the real server's reply.
        return json(route, 200, found ? [found] : []);
      }
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === '/auth/v1/user') return json(route, 200, session(GOOD.email).user);
    return json(route, 404, { message: 'not found' });
  });
  return calls;
}

/** Fills in the login form (the good details by default) and waits for the app. */
export async function signIn(page: Page, who: { email: string; password: string } = GOOD) {
  await page.getByLabel(lt.auth.email).fill(who.email);
  await page.getByLabel(lt.auth.password).fill(who.password);
  await page.getByRole('button', { name: lt.auth.submit }).click();
}
