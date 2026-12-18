import { ScreenState } from '@/components/screen-state';
import { useAuth } from '@/features/auth/auth-context';
import type { FoodsErrorKind } from '@/data/foods';
import { lt } from '@/i18n/lt';

/** One message for each way a request can fail: no internet, expired login, or anything else. */
export function FoodsFailure({
  reason,
  onRetry,
  titles,
}: {
  reason: FoodsErrorKind;
  onRetry: () => void;
  titles?: { offline: string; auth: string; failed: string };
}) {
  const auth = useAuth();
  const s = lt.foods.search;
  if (reason === 'auth') {
    return (
      <ScreenState
        kind="empty"
        title={titles?.auth ?? s.authTitle}
        hint={s.authHint}
        actionLabel={s.authAction}
        // Signing out brings back the login screen; the signed-out state is shown by the app itself.
        onAction={() => void auth?.signOut()}
      />
    );
  }
  if (reason === 'offline') {
    return <ScreenState kind="empty" title={titles?.offline ?? s.offlineTitle} hint={s.offlineHint} actionLabel={lt.states.retry} onAction={onRetry} />;
  }
  return <ScreenState kind="empty" title={titles?.failed ?? s.failedTitle} hint={s.failedHint} actionLabel={lt.states.retry} onAction={onRetry} />;
}
