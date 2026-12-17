import type { Session } from '@supabase/supabase-js';

import type { AuthClient } from '@/data/auth-client';

type Listener = (event: string, session: Session | null) => void;

/** A stand-in for the Supabase login client. Tests decide what each call answers. */
export function fakeAuthClient(opts: { session?: { email: string } | null; signIn?: 'ok' | 'wrong' | 'failed' | 'throws'; signOutFails?: boolean; sessionError?: boolean } = {}) {
  let session: Session | null = opts.session ? ({ user: { email: opts.session.email } } as Session) : null;
  const listeners = new Set<Listener>();
  const emit = (event: string) => listeners.forEach((l) => l(event, session));

  const client: AuthClient = {
    getSession: jest.fn(async () =>
      opts.sessionError ? { data: { session: null }, error: { message: 'boom' } } : { data: { session }, error: null },
    ),
    onAuthStateChange: jest.fn((cb: Listener) => {
      listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
    }),
    signInWithPassword: jest.fn(async ({ email }: { email: string; password: string }) => {
      switch (opts.signIn ?? 'ok') {
        case 'ok':
          session = { user: { email } } as Session;
          emit('SIGNED_IN');
          return { error: null };
        case 'wrong':
          return { error: { message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 } };
        case 'failed':
          return { error: { message: 'down', status: 500 } };
        case 'throws':
          throw new Error('network');
      }
    }),
    signOut: jest.fn(async () => {
      if (opts.signOutFails) return { error: { message: 'no' } };
      session = null;
      emit('SIGNED_OUT');
      return { error: null };
    }),
  };
  return client;
}
