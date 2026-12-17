import { useMemo, type ReactNode } from 'react';

import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import type { AppMode } from '@/config/app-mode';
import type { AuthClient } from '@/data/auth-client';
import { asAuthClient, createBrowserClient } from '@/data/supabase';
import { lt } from '@/i18n/lt';
import { AuthProvider, useAuth } from './auth-context';
import { ConfigErrorScreen } from './config-error-screen';
import { LoginScreen } from './login-screen';

function SignedInOnly({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (!auth || auth.state.status === 'loading') {
    return (
      <Screen title={lt.auth.title}>
        <ScreenState kind="loading" />
      </Screen>
    );
  }
  if (auth.state.status === 'error') {
    return (
      <Screen title={lt.auth.sessionErrorTitle}>
        <Text tone="textMuted">{lt.states.errorHint}</Text>
        <ScreenState kind="error" onRetry={auth.retry} />
      </Screen>
    );
  }
  if (auth.state.status === 'signedOut') return <LoginScreen />;
  return <>{children}</>;
}

function LiveGate({ url, keyValue, children, client }: { url: string; keyValue: string; children: ReactNode; client?: AuthClient }) {
  const real = useMemo(() => client ?? asAuthClient(createBrowserClient(url, keyValue)), [client, url, keyValue]);
  return (
    <AuthProvider client={real}>
      <SignedInOnly>{children}</SignedInOnly>
    </AuthProvider>
  );
}

/**
 * Decides what the app shows: the sketches (no login), the real app behind a login, or a clear
 * configuration error. A broken configuration never turns into fictional data.
 */
export function RootGate({ mode, children, client }: { mode: AppMode; children: ReactNode; client?: AuthClient }) {
  if (mode.kind === 'sketch') return <>{children}</>;
  if (mode.kind === 'misconfigured') return <ConfigErrorScreen problems={mode.problems} />;
  return (
    <LiveGate url={mode.url} keyValue={mode.key} client={client}>
      {children}
    </LiveGate>
  );
}
