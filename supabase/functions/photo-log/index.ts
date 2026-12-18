// Supabase Edge Function "photo-log": a photo of a meal in, foods and grams out (never nutrition values).
// Rights: the person's own sign-in reads the food list; the service key is used ONLY for the four ai_* functions.
import { createClient } from '@supabase/supabase-js';

import { makeRecognize } from './anthropic.ts';
import { readConfig } from './config.ts';
import { readKeys } from './keys.ts';
import { handle, type Deps } from './handler.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response> | Response): void };

const env = (n: string) => Deno.env.get(n);
const config = readConfig(env);
const url = env('SUPABASE_URL') ?? '';
const { serviceKey, publicKey: anonKey } = readKeys(env);

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`rpc ${fn} failed`);
  return data;
};

const deps: Deps = {
  config,
  auth: async (token) => {
    const c = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await c.auth.getUser(token);
    return error || !data.user ? null : { id: data.user.id };
  },
  usage: {
    reserve: async (userId, requestId, p) =>
      (await rpc('ai_reserve', { p_user: userId, p_request_id: requestId, p_day_limit: p.dayLimit, p_month_limit: p.monthLimit, p_model: p.model })) as never,
    finish: async (userId, requestId, p) => {
      await rpc('ai_finish', {
        p_user: userId, p_request_id: requestId, p_input_tokens: p.tokens.input + (p.tokens.cacheRead ?? 0) + (p.tokens.cacheWrite ?? 0), p_output_tokens: p.tokens.output,
        p_cost_usd: p.costUsd, p_response: p.response, p_keep_hours: p.keepHours,
      });
    },
    fail: async (userId, requestId, p) => {
      await rpc('ai_fail', {
        p_user: userId, p_request_id: requestId, p_error_kind: p.kind, p_input_tokens: p.tokens ? p.tokens.input : null,
        p_output_tokens: p.tokens ? p.tokens.output : null, p_cost_usd: p.costUsd,
      });
    },
  },
  loadFoods: async (token) => {
    // with the person's own sign-in: row level security decides what may be read
    const c = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await c.from('reference_foods').select('id, name, name_en, source_id').order('name').limit(2000);
    if (error) throw new Error('foods');
    return (data ?? []).map((r) => ({ id: r.id as string, name: r.name as string, nameEn: (r.name_en as string | null) ?? null, sourceId: (r.source_id as string | null) ?? null }));
  },
  recognize: config.hasKey ? makeRecognize(config, env('ANTHROPIC_API_KEY')!) : async () => { throw new Error('no key'); },
  log: (e) => console.log(JSON.stringify({ fn: 'photo-log', ...e })),
};

Deno.serve((req) => handle(req, deps));
