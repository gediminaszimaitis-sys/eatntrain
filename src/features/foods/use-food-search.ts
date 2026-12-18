import { useCallback, useEffect, useRef, useState } from 'react';

import { FoodsError, isSearchable, type FoodsApi, type FoodsErrorKind } from '@/data/foods';
import type { ReferenceFood } from '@/domain/reference-food';

export const SEARCH_DELAY_MS = 300;

export type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'results'; foods: ReferenceFood[] }
  | { kind: 'none' }
  | { kind: 'error'; reason: FoodsErrorKind };

/**
 * Searches after a short pause in typing. Every request gets a number; an answer that is not for the
 * latest request is thrown away, so an older (slower) answer can never replace a newer one.
 */
export function useFoodSearch(api: FoodsApi, query: string, delayMs = SEARCH_DELAY_MS) {
  const [retryCount, setRetryCount] = useState(0);
  // The answer is stored with the request it belongs to; anything else on screen is "loading".
  const key = `${retryCount}:${query.trim()}`;
  const [answer, setAnswer] = useState<{ key: string; state: SearchState } | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const id = ++latest.current;
    if (!isSearchable(query)) return;
    const timer = setTimeout(() => {
      api.search(query).then(
        (foods) => {
          if (id !== latest.current) return;
          setAnswer({ key, state: foods.length > 0 ? { kind: 'results', foods } : { kind: 'none' } });
        },
        (e: unknown) => {
          if (id !== latest.current) return;
          setAnswer({ key, state: { kind: 'error', reason: e instanceof FoodsError ? e.kind : 'failed' } });
        },
      );
    }, delayMs);
    return () => clearTimeout(timer);
  }, [api, query, key, delayMs]);

  const state: SearchState = !isSearchable(query) ? { kind: 'idle' } : answer?.key === key ? answer.state : { kind: 'loading' };
  const retry = useCallback(() => setRetryCount((n) => n + 1), []);
  return { state, retry };
}
