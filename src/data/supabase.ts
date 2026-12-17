import { createClient } from '@supabase/supabase-js';

import type { AuthClient } from './auth-client';

/**
 * The browser client. Only the publishable key is ever given to it (see src/config/app-mode.ts).
 * The session is kept in the browser's storage, so it survives a page refresh.
 */
export function createBrowserClient(url: string, key: string) {
  return createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
}

export const asAuthClient = (client: ReturnType<typeof createBrowserClient>): AuthClient => client.auth as unknown as AuthClient;
