import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { AuthClient } from '@/data/auth-client';

export type AuthState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; email: string | null };

type Value = {
  state: AuthState;
  signIn(email: string, password: string): Promise<'ok' | 'wrong' | 'failed'>;
  signOut(): Promise<boolean>;
  retry(): void;
};

const AuthContext = createContext<Value | null>(null);

/** Null in the sketch build, where there is no login. */
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ client, children }: { client: AuthClient; children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    const toState = (s: { user?: { email?: string | null } } | null): AuthState =>
      s ? { status: 'signedIn', email: s.user?.email ?? null } : { status: 'signedOut' };

    client.getSession().then(
      ({ data, error }) => {
        if (alive) setState(error ? { status: 'error' } : toState(data.session));
      },
      () => {
        if (alive) setState({ status: 'error' });
      },
    );
    const { data } = client.onAuthStateChange((_event, session) => {
      if (alive) setState(toState(session));
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, [client, attempt]);

  const signIn = useCallback<Value['signIn']>(
    async (email, password) => {
      try {
        const { error } = await client.signInWithPassword({ email: email.trim(), password });
        if (!error) return 'ok';
        return error.code === 'invalid_credentials' ? 'wrong' : 'failed';
      } catch {
        return 'failed';
      }
    },
    [client],
  );
  const signOut = useCallback<Value['signOut']>(async () => {
    try {
      const { error } = await client.signOut();
      return !error;
    } catch {
      return false;
    }
  }, [client]);
  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  const value = useMemo(() => ({ state, signIn, signOut, retry }), [state, signIn, signOut, retry]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
