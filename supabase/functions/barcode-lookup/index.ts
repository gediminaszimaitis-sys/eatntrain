// Supabase Edge Function "barcode-lookup": a barcode in, a product from Open Food Facts out (stored in our own table off_foods, with its
// source and licence). Rights: the person's own sign-in is only CHECKED; the service key is used for off_foods (read, write) and the
// request limit (off_take_slot) and nothing else. Open Food Facts is asked only with OFF_CONTACT set (function setting, never in code).
import { createClient } from '@supabase/supabase-js';

import { readConfig } from './config.ts';
import { handle, type Deps, type OffFoodRow, type OffFoodWrite, type SlotAnswer } from './handler.ts';
import { readKeys } from './keys.ts';
import { makeTranslateCall } from './anthropic.ts';
import { fetchOff } from './off-client.ts';
import type { TranslateDeps } from './translate-flow.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response> | Response): void };

const env = (n: string) => Deno.env.get(n);
const config = readConfig(env);
const url = env('SUPABASE_URL') ?? '';
const { serviceKey, publicKey: anonKey } = readKeys(env);
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const COLUMNS = 'id, barcode, name, brand, serving_g, basis, package_ml, serving_ml, extra_nutrients, kcal_per100, protein_g_per100, fat_g_per100, carbs_g_per100, fiber_g_per100, sugar_g_per100, sat_fat_g_per100, salt_g_per100, value_marks, license, source_url, source_version, imported_at, name_lt_auto, name_lt_auto_at';

const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`rpc ${fn} failed`);
  return data;
};

// Name translation (Anthropic). Without ANTHROPIC_API_KEY it is left out and names are served as they are.
const translate: TranslateDeps | undefined = config.hasKey
  ? {
      reserve: async (userId, requestId, p) =>
        (await rpc('ai_reserve', { p_user: userId, p_request_id: requestId, p_day_limit: p.dayLimit, p_month_limit: p.monthLimit, p_model: p.model, p_kind: 'translate' })) as never,
      finish: async (userId, requestId, p) => {
        await rpc('ai_finish', { p_user: userId, p_request_id: requestId, p_input_tokens: p.tokens.input, p_output_tokens: p.tokens.output, p_cost_usd: p.costUsd, p_response: p.response, p_keep_hours: p.keepHours });
      },
      fail: async (userId, requestId, p) => {
        await rpc('ai_fail', { p_user: userId, p_request_id: requestId, p_error_kind: p.kind, p_input_tokens: p.tokens ? p.tokens.input : null, p_output_tokens: p.tokens ? p.tokens.output : null, p_cost_usd: p.costUsd });
      },
      call: makeTranslateCall(config, env('ANTHROPIC_API_KEY')!.trim()),
      saveName: async (id, nameLt, atIso) => {
        // only these two columns; the original name and the values are never touched
        const { error } = await admin.from('off_foods').update({ name_lt_auto: nameLt, name_lt_auto_at: atIso }).eq('id', id);
        if (error) throw new Error('save name');
      },
    }
  : undefined;

const deps: Deps = {
  config,
  auth: async (token) => {
    const c = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await c.auth.getUser(token);
    return error || !data.user ? null : { id: data.user.id };
  },
  readStored: async (code) => {
    const { data, error } = await admin.from('off_foods').select(COLUMNS).eq('barcode', code).maybeSingle();
    if (error) throw new Error('read');
    return (data as OffFoodRow | null) ?? null;
  },
  saveStored: async (row: OffFoodWrite) => {
    const { data, error } = await admin.from('off_foods').upsert(row, { onConflict: 'barcode' }).select(COLUMNS).single();
    if (error || !data) throw new Error('save');
    return data as OffFoodRow;
  },
  takeSlot: async (userId, code): Promise<SlotAnswer> => {
    const { data, error } = await admin.rpc('off_take_slot', {
      p_user: userId, p_barcode: code, p_global_per_min: config.globalPerMin, p_user_per_min: config.userPerMin, p_repeat_seconds: config.repeatSeconds,
    });
    if (error || typeof data !== 'object' || data === null) throw new Error('slot');
    const d = data as { ok?: boolean; reason?: string; retry_after?: number };
    if (d.ok === true) return { ok: true };
    const reason = d.reason === 'global' || d.reason === 'user' || d.reason === 'repeat' ? d.reason : 'global';
    return { ok: false, reason, retryAfter: typeof d.retry_after === 'number' ? d.retry_after : 60 };
  },
  fetchOff: (code) => fetchOff(code, config, (u, init) => fetch(u, init)),
  now: () => Date.now(),
  newBatch: () => crypto.randomUUID(),
  translate,
  log: (e) => console.log(JSON.stringify({ fn: 'barcode-lookup', ...e })),
};

Deno.serve((req) => handle(req, deps));
