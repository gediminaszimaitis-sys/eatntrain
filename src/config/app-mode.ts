/**
 * Which way the app runs, decided once from build-time variables:
 *
 * - `sketch`: built with EXPO_PUBLIC_ESKIZAI=1. Only fictional sketches, no database, no login
 *   (local development and the Cloudflare preview versions). Shows the "BANDYMŲ APLINKA" ribbon.
 * - `live`: the real app. Needs the Supabase address and the publishable key.
 * - `misconfigured`: something is missing or wrong. The app shows a clear error and never
 *   falls back to the fictional data by itself.
 */

export type ConfigProblem = { name: string; kind: 'missing' | 'invalid' | 'secret' };

export type AppMode =
  | { kind: 'sketch' }
  | { kind: 'live'; url: string; key: string }
  | { kind: 'misconfigured'; problems: ConfigProblem[] };

export const ENV_URL = 'EXPO_PUBLIC_SUPABASE_URL';
export const ENV_KEY = 'EXPO_PUBLIC_SUPABASE_KEY';

type Env = { eskizai?: string; url?: string; key?: string };

function jwtRole(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('utf8');
    const role = (JSON.parse(json) as { role?: unknown }).role;
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  }
}

/** Plain http is allowed only for a Supabase running on this computer. */
function checkUrl(raw: string | undefined): { url?: string; problem?: ConfigProblem } {
  const value = raw?.trim();
  if (!value) return { problem: { name: ENV_URL, kind: 'missing' } };
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { problem: { name: ENV_URL, kind: 'invalid' } };
  }
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  const okProtocol = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && local);
  if (!okProtocol || parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username) {
    return { problem: { name: ENV_URL, kind: 'invalid' } };
  }
  return { url: parsed.origin };
}

/** Only a publishable key (or the old "anon" key) may be in the app; a secret key must never be. */
function checkKey(raw: string | undefined): { key?: string; problem?: ConfigProblem } {
  const value = raw?.trim();
  if (!value) return { problem: { name: ENV_KEY, kind: 'missing' } };
  if (value.startsWith('sb_secret_')) return { problem: { name: ENV_KEY, kind: 'secret' } };
  const role = jwtRole(value);
  if (role === 'service_role') return { problem: { name: ENV_KEY, kind: 'secret' } };
  if (value.startsWith('sb_publishable_') || role === 'anon') return { key: value };
  return { problem: { name: ENV_KEY, kind: 'invalid' } };
}

export function resolveMode(env: Env): AppMode {
  if (env.eskizai === '1') return { kind: 'sketch' };
  const url = checkUrl(env.url);
  const key = checkKey(env.key);
  const problems = [url.problem, key.problem].filter((p): p is ConfigProblem => !!p);
  if (problems.length > 0 || !url.url || !key.key) return { kind: 'misconfigured', problems };
  return { kind: 'live', url: url.url, key: key.key };
}

// Expo replaces these literal expressions with the build-time values.
export const APP_MODE: AppMode = resolveMode({
  eskizai: process.env.EXPO_PUBLIC_ESKIZAI,
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  key: process.env.EXPO_PUBLIC_SUPABASE_KEY,
});
