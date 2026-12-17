import type { Session } from '@supabase/supabase-js';

/** The small part of the Supabase client that login needs; tests give a fake one. */
export type AuthClient = {
  getSession(): Promise<{ data: { session: Session | null }; error: { message: string } | null }>;
  onAuthStateChange(cb: (event: string, session: Session | null) => void): { data: { subscription: { unsubscribe(): void } } };
  signInWithPassword(c: { email: string; password: string }): Promise<{ error: { message: string; code?: string; status?: number } | null }>;
  signOut(): Promise<{ error: { message: string } | null }>;
};
