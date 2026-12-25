// Supabase Edge Function "health-import": Apple Health samples in, rows of `measurements` out (see handler.ts for the whole contract).
// The service key is used for ONE thing: running the database function health_import. This function reads and writes no table itself.
import { createClient } from '@supabase/supabase-js';

import { DEFAULT_CONFIG } from './config.ts';
import { handle, type Deps, type ImportAnswer } from './handler.ts';
import { readKeys } from './keys.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response> | Response): void };

const env = (n: string) => Deno.env.get(n);
const { serviceKey } = readKeys(env);
const admin = createClient(env('SUPABASE_URL') ?? '', serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const deps: Deps = {
  config: DEFAULT_CONFIG,
  importRecords: async (keyId, keyHash, records) => {
    const { data, error } = await admin.rpc('health_import', { p_key_id: keyId, p_key_hash: keyHash, p_records: records });
    // an error (also "function does not exist" before the migration is applied) is never passed on: the handler answers 503 and nothing else
    if (error || typeof data !== 'object' || data === null) throw new Error('import');
    return data as ImportAnswer;
  },
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log: (e) => console.log(JSON.stringify(e)),
};

Deno.serve((req) => handle(req, deps));
