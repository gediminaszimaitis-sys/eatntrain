import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { DiaryError, type DiaryErrorKind } from '@/data/diary';

/** DiaryError says what it is; any other error that says "offline" or "auth" (own products, foods) is believed too, the rest is "failed". */
function failureKind(e: unknown): DiaryErrorKind {
  if (e instanceof DiaryError) return e.kind;
  const kind = (e as { kind?: unknown } | null)?.kind;
  return kind === 'offline' || kind === 'auth' ? kind : 'failed';
}

export type Load<T> = { kind: 'loading' } | { kind: 'ready'; data: T } | { kind: 'error'; reason: DiaryErrorKind };

/**
 * Runs `load` when `key` changes (or after reload()). An answer is kept together with the request it belongs to,
 * so an older, slower answer can never replace a newer one. Pass a `load` that changes only when `key` does.
 */
export function useLoad<T>(load: () => Promise<T>, key: string, options?: { keepOnReload?: boolean }) {
  const keep = options?.keepOnReload === true;
  const [attempt, setAttempt] = useState(0);
  const full = `${attempt}:${key}`;
  const [answer, setAnswer] = useState<{ key: string; base: string; state: Load<T> } | null>(null);

  useEffect(() => {
    let alive = true;
    load().then(
      (data) => {
        if (alive) setAnswer({ key: full, base: key, state: { kind: 'ready', data } });
      },
      (e: unknown) => {
        if (!alive) return;
        const failed: Load<T> = { kind: 'error', reason: failureKind(e) };
        // keepOnReload: a failed background refresh does not throw away what is on the screen
        setAnswer((old) => (keep && old && old.base === key && old.state.kind === 'ready' ? { ...old, key: full } : { key: full, base: key, state: failed }));
      },
    );
    return () => {
      alive = false;
    };
  }, [load, full, key, keep]);

  // keepOnReload: while the same request (same key) is asked again, the old answer stays visible instead of a loading state
  const state: Load<T> = answer?.key === full || (keep && answer?.base === key) ? answer.state : { kind: 'loading' };
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, reload };
}

/**
 * Tab screens stay mounted when another tab is shown, so what they loaded can be out of date (an entry was
 * logged on another tab). Reloads each time the screen gets focus again (not on the first mount: that load is already on its way).
 */
export function useRefreshOnFocus(reload: () => void) {
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      reload();
    }, [reload]),
  );
}
