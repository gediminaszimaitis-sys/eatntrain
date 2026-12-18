import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { DiaryError, type DiaryErrorKind } from '@/data/diary';

export type Load<T> = { kind: 'loading' } | { kind: 'ready'; data: T } | { kind: 'error'; reason: DiaryErrorKind };

/**
 * Runs `load` when `key` changes (or after reload()). An answer is kept together with the request it belongs to,
 * so an older, slower answer can never replace a newer one. Pass a `load` that changes only when `key` does.
 */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [attempt, setAttempt] = useState(0);
  const full = `${attempt}:${key}`;
  const [answer, setAnswer] = useState<{ key: string; state: Load<T> } | null>(null);

  useEffect(() => {
    let alive = true;
    load().then(
      (data) => {
        if (alive) setAnswer({ key: full, state: { kind: 'ready', data } });
      },
      (e: unknown) => {
        if (alive) setAnswer({ key: full, state: { kind: 'error', reason: e instanceof DiaryError ? e.kind : 'failed' } });
      },
    );
    return () => {
      alive = false;
    };
  }, [load, full]);

  const state: Load<T> = answer?.key === full ? answer.state : { kind: 'loading' };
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
