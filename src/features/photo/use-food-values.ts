import { useCallback, useEffect, useRef, useState } from 'react';

import { FoodsError, type FoodsApi, type FoodsErrorKind } from '@/data/foods';
import type { ReferenceFood } from '@/domain/reference-food';

export type FoodValues = {
  /** The products loaded so far, by id. */
  foods: Record<string, ReferenceFood | undefined>;
  loading: boolean;
  error: FoodsErrorKind | null;
  retry: () => void;
};

/** Loads the product table rows (with their values per 100 g) for the ids the review needs. Ids are only ever read from the table. */
export function useFoodValues(api: FoodsApi, ids: string[]): FoodValues {
  const [foods, setFoods] = useState<Record<string, ReferenceFood | undefined>>({});
  const [error, setError] = useState<FoodsErrorKind | null>(null);
  const [attempt, setAttempt] = useState(0);
  const asked = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const key = [...new Set(ids)].sort().join(',');

  useEffect(() => {
    const missing = key === '' ? [] : key.split(',').filter((id) => !asked.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => asked.current.add(id));
    Promise.all(missing.map((id) => api.get(id))).then(
      (rows) => {
        if (!mounted.current) return;
        setFoods((old) => ({ ...old, ...Object.fromEntries(missing.map((id, i) => [id, rows[i] ?? undefined])) }));
        setError(null);
      },
      (e: unknown) => {
        missing.forEach((id) => asked.current.delete(id)); // ask again on retry
        if (mounted.current) setError(e instanceof FoodsError ? e.kind : 'failed');
      },
    );
  }, [api, key, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const loading = key !== '' && error === null && key.split(',').some((id) => !(id in foods));
  return { foods, loading, error, retry };
}
