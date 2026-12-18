import { useMemo, type ReactNode } from 'react';

import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import type { AppMode } from '@/config/app-mode';
import type { AuthClient } from '@/data/auth-client';
import { createDiaryApi, type DiaryApi, type DiaryClient } from '@/data/diary';
import { createFoodsApi, type FoodsApi, type FoodsClient } from '@/data/foods';
import { asAuthClient, createBrowserClient } from '@/data/supabase';
import { DiaryProvider } from '@/features/diary/diary-context';
import { FoodsProvider } from '@/features/foods/foods-context';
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

type LiveProps = { url: string; keyValue: string; children: ReactNode; client?: AuthClient; foodsApi?: FoodsApi; diaryApi?: DiaryApi };

function LiveGate({ url, keyValue, children, client, foodsApi, diaryApi }: LiveProps) {
  // One browser client for login and product data. Tests give their own fakes instead.
  const browser = useMemo(() => (client && foodsApi && diaryApi ? null : createBrowserClient(url, keyValue)), [client, foodsApi, diaryApi, url, keyValue]);
  const auth = useMemo(() => client ?? asAuthClient(browser!), [client, browser]);
  const foods = useMemo(() => foodsApi ?? createFoodsApi(browser as unknown as FoodsClient), [foodsApi, browser]);
  const diary = useMemo(() => diaryApi ?? createDiaryApi(browser as unknown as DiaryClient), [diaryApi, browser]);
  return (
    <AuthProvider client={auth}>
      <FoodsProvider api={foods}>
        <DiaryProvider api={diary}>
          <SignedInOnly>{children}</SignedInOnly>
        </DiaryProvider>
      </FoodsProvider>
    </AuthProvider>
  );
}

/**
 * Decides what the app shows: the sketches (no login), the real app behind a login, or a clear
 * configuration error. A broken configuration never turns into fictional data.
 */
export function RootGate({ mode, children, client, foodsApi, diaryApi }: { mode: AppMode; children: ReactNode; client?: AuthClient; foodsApi?: FoodsApi; diaryApi?: DiaryApi }) {
  if (mode.kind === 'sketch') return <>{children}</>;
  if (mode.kind === 'misconfigured') return <ConfigErrorScreen problems={mode.problems} />;
  return (
    <LiveGate url={mode.url} keyValue={mode.key} client={client} foodsApi={foodsApi} diaryApi={diaryApi}>
      {children}
    </LiveGate>
  );
}
