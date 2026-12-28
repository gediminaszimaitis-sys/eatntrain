import { useMemo, type ReactNode } from 'react';

import { Screen } from '@/components/screen';
import { ScreenState } from '@/components/screen-state';
import { Text } from '@/components/text';
import type { AppMode } from '@/config/app-mode';
import type { AuthClient } from '@/data/auth-client';
import { createAdvisorApi, createWeekReviewApi, type AdvisorApi, type AdvisorClient, type WeekReviewApi } from '@/data/advisor';
import { createUsageApi, type UsageApi, type UsageClient } from '@/data/ai-usage';
import { createExportApi, type ExportApi, type ExportClient } from '@/data/export';
import { createGoalsApi, type GoalsApi, type GoalsClient } from '@/data/goals';
import { createHealthKeysApi, type HealthKeysApi, type HealthKeysClient } from '@/data/health-keys';
import { createMeasurementsApi, type MeasurementsApi, type MeasurementsClient } from '@/data/measurements';
import { createTargetsApi, type TargetsApi, type TargetsClient } from '@/data/targets';
import { createDiaryApi, type DiaryApi, type DiaryClient } from '@/data/diary';
import { createPhotoApi, type PhotoApi } from '@/data/photo';
import { withOwnFoods } from '@/data/combined-foods';
import { createFoodsApi, type FoodsApi, type FoodsClient } from '@/data/foods';
import { createOffApi, type OffApi, type OffClient } from '@/data/off-foods';
import { createRecipesApi, type RecipesApi, type RecipesClient } from '@/data/recipes';
import { createOwnFoodsApi, type OwnFoodsApi, type OwnFoodsClient } from '@/data/own-foods';
import { asAuthClient, createBrowserClient } from '@/data/supabase';
import { DiaryProvider } from '@/features/diary/diary-context';
import { FoodsProvider } from '@/features/foods/foods-context';
import { PhotoProvider } from '@/features/photo/photo-context';
import { RecipesProvider } from '@/features/recipes/recipes-context';
import { AccountProvider } from '@/features/profile/account-context';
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

type LiveProps = { url: string; keyValue: string; children: ReactNode; client?: AuthClient; foodsApi?: FoodsApi; diaryApi?: DiaryApi; photoApi?: PhotoApi; targetsApi?: TargetsApi; usageApi?: UsageApi; exportApi?: ExportApi; goalsApi?: GoalsApi; measurementsApi?: MeasurementsApi; healthKeysApi?: HealthKeysApi; advisorApi?: AdvisorApi; weekReviewApi?: WeekReviewApi; ownFoodsApi?: OwnFoodsApi; offApi?: OffApi; recipesApi?: RecipesApi };

function LiveGate({ url, keyValue, children, client, foodsApi, diaryApi, photoApi, targetsApi, usageApi, exportApi, goalsApi, measurementsApi, healthKeysApi, advisorApi, weekReviewApi, ownFoodsApi, offApi, recipesApi }: LiveProps) {
  // One browser client for login and product data. Tests give their own fakes instead.
  const browser = useMemo(() => (client && foodsApi && diaryApi ? null : createBrowserClient(url, keyValue)), [client, foodsApi, diaryApi, url, keyValue]);
  const auth = useMemo(() => client ?? asAuthClient(browser!), [client, browser]);
  // The product table plus the person's own products behind one API (a test's fake product table stays as it is unless it also gets own products).
  const foods = useMemo(() => {
    const reference = foodsApi ?? createFoodsApi(browser as unknown as FoodsClient);
    const own =
      ownFoodsApi ??
      (browser && !foodsApi ? createOwnFoodsApi(browser as unknown as OwnFoodsClient, async () => (await auth.getSession()).data.session?.user.id ?? null) : null);
    // Open Food Facts: the function (barcode lookup) and our stored copies; with a test's fake product table only when a fake is given too
    const off =
      offApi ??
      (browser && !foodsApi
        ? createOffApi({ url, client: browser as unknown as OffClient, getToken: async () => (await auth.getSession()).data.session?.access_token ?? null })
        : undefined);
    return own ? withOwnFoods(reference, own, off) : reference;
  }, [foodsApi, ownFoodsApi, offApi, browser, auth, url]);
  const diary = useMemo(() => diaryApi ?? createDiaryApi(browser as unknown as DiaryClient), [diaryApi, browser]);
  const photo = useMemo(
    () => photoApi ?? createPhotoApi({ url, getToken: async () => (await auth.getSession()).data.session?.access_token ?? null }),
    [photoApi, url, auth],
  );
  const targets = useMemo(
    () => targetsApi ?? createTargetsApi(browser as unknown as TargetsClient, async () => (await auth.getSession()).data.session?.user.id ?? null),
    [targetsApi, browser, auth],
  );
  const recipes = useMemo(() => recipesApi ?? createRecipesApi(browser as unknown as RecipesClient), [recipesApi, browser]);
  const usage = useMemo(() => usageApi ?? createUsageApi(browser as unknown as UsageClient), [usageApi, browser]);
  const exporter = useMemo(() => exportApi ?? createExportApi(browser as unknown as ExportClient), [exportApi, browser]);
  const goals = useMemo(
    () => goalsApi ?? createGoalsApi(browser as unknown as GoalsClient, async () => (await auth.getSession()).data.session?.user.id ?? null),
    [goalsApi, browser, auth],
  );
  const measurements = useMemo(() => measurementsApi ?? createMeasurementsApi(browser as unknown as MeasurementsClient), [measurementsApi, browser]);
  const healthKeys = useMemo(() => healthKeysApi ?? createHealthKeysApi(browser as unknown as HealthKeysClient, url), [healthKeysApi, browser, url]);
  const advisor = useMemo(() => advisorApi ?? createAdvisorApi(browser as unknown as AdvisorClient, measurements), [advisorApi, browser, measurements]);
  const weekReview = useMemo(() => weekReviewApi ?? createWeekReviewApi(browser as unknown as AdvisorClient, measurements), [weekReviewApi, browser, measurements]);
  const account = useMemo(() => ({ targets, usage, export: exporter, goals, measurements, healthKeys, advisor, weekReview }), [targets, usage, exporter, goals, measurements, healthKeys, advisor, weekReview]);
  return (
    <AuthProvider client={auth}>
      <FoodsProvider api={foods}>
        <DiaryProvider api={diary}>
          <PhotoProvider api={photo}>
            <AccountProvider apis={account}>
              <RecipesProvider api={recipes}>
                <SignedInOnly>{children}</SignedInOnly>
              </RecipesProvider>
            </AccountProvider>
          </PhotoProvider>
        </DiaryProvider>
      </FoodsProvider>
    </AuthProvider>
  );
}

/**
 * Decides what the app shows: the sketches (no login), the real app behind a login, or a clear
 * configuration error. A broken configuration never turns into fictional data.
 */
export function RootGate({ mode, children, client, foodsApi, diaryApi, photoApi, targetsApi, usageApi, exportApi, goalsApi, measurementsApi, healthKeysApi, advisorApi, weekReviewApi, ownFoodsApi, offApi, recipesApi }: { mode: AppMode; children: ReactNode; client?: AuthClient; foodsApi?: FoodsApi; diaryApi?: DiaryApi; photoApi?: PhotoApi; targetsApi?: TargetsApi; usageApi?: UsageApi; exportApi?: ExportApi; goalsApi?: GoalsApi; measurementsApi?: MeasurementsApi; healthKeysApi?: HealthKeysApi; advisorApi?: AdvisorApi; weekReviewApi?: WeekReviewApi; ownFoodsApi?: OwnFoodsApi; offApi?: OffApi; recipesApi?: RecipesApi }) {
  if (mode.kind === 'sketch') return <>{children}</>;
  if (mode.kind === 'misconfigured') return <ConfigErrorScreen problems={mode.problems} />;
  return (
    <LiveGate url={mode.url} keyValue={mode.key} client={client} foodsApi={foodsApi} diaryApi={diaryApi} photoApi={photoApi} targetsApi={targetsApi} usageApi={usageApi} exportApi={exportApi} goalsApi={goalsApi} measurementsApi={measurementsApi} healthKeysApi={healthKeysApi} advisorApi={advisorApi} weekReviewApi={weekReviewApi} ownFoodsApi={ownFoodsApi} offApi={offApi} recipesApi={recipesApi}>
      {children}
    </LiveGate>
  );
}
