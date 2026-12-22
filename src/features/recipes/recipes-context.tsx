import { createContext, useContext, type ReactNode } from 'react';

import type { RecipesApi } from '@/data/recipes';

const RecipesContext = createContext<RecipesApi | null>(null);

/** The real recipes. Null in the sketch build (no database). */
export const useRecipesApi = () => useContext(RecipesContext);

export function RecipesProvider({ api, children }: { api: RecipesApi | null; children: ReactNode }) {
  return <RecipesContext.Provider value={api}>{children}</RecipesContext.Provider>;
}
