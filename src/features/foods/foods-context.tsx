import { createContext, useContext, type ReactNode } from 'react';

import type { FoodsApi } from '@/data/foods';

const FoodsContext = createContext<FoodsApi | null>(null);

/** The real product data. Null in the sketch build, where the screens show fictional products. */
export const useFoodsApi = () => useContext(FoodsContext);

export function FoodsProvider({ api, children }: { api: FoodsApi | null; children: ReactNode }) {
  return <FoodsContext.Provider value={api}>{children}</FoodsContext.Provider>;
}
