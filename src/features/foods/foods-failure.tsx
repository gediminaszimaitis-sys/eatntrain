import { ScreenState } from '@/components/screen-state';
import { useAuth } from '@/features/auth/auth-context';
import type { FoodsErrorKind } from '@/data/foods';
import { lt } from '@/i18n/lt';

/** One message for each way a request can fail: no internet, expired login, or anything else. */
export function FoodsFailure({
  reason,
  onRetry,
  titles,
  retryLabel,
}: {
  reason: FoodsErrorKind;
  onRetry: () => void;
  titles?: { offline: string; auth: string; failed: string };
  /** When two retry buttons can be on one screen (a failed read and a failed write), the read's says what it retries. */
  retryLabel?: string;
}) {
  const auth = useAuth();
  const s = lt.foods.search;
  if (reason === 'auth') {
    return (
      <ScreenState
        kind="empty"
        icon="klaida"
        title={titles?.auth ?? s.authTitle}
        hint={s.authHint}
        actionLabel={s.authAction}
        // Signing out brings back the login screen; the signed-out state is shown by the app itself.
        onAction={() => void auth?.signOut()}
      />
    );
  }
  if (reason === 'offline') {
    return <ScreenState kind="empty" icon="klaida" title={titles?.offline ?? s.offlineTitle} hint={s.offlineHint} actionLabel={retryLabel ?? lt.states.retry} onAction={onRetry} />;
  }
  return <ScreenState kind="empty" icon="klaida" title={titles?.failed ?? s.failedTitle} hint={s.failedHint} actionLabel={retryLabel ?? lt.states.retry} onAction={onRetry} />;
}
