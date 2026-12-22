import { useEffect, useState } from 'react';

import type { RecipeName, RecipesApi } from '@/data/recipes';
import { matchesName, nameKey } from '@/domain/own-food';

export const MAX_RECIPE_MATCHES = 10;

/** The live recipes whose name has every typed word (accents, case and word order ignored), like the person's own products. */
export const matchRecipes = (recipes: readonly RecipeName[], query: string): RecipeName[] =>
  nameKey(query) === '' ? [] : recipes.filter((r) => matchesName(r.name, query)).slice(0, MAX_RECIPE_MATCHES);

/**
 * The recipes that match a search. A failed read shows no recipes (the product search has its own error state; recipes are an addition,
 * not the reason the search fails). Each new query reads the not deleted recipes again, so a deleted one is gone and a restored one is back.
 */
export function useRecipeMatches(api: RecipesApi | null, query: string): RecipeName[] {
  const [answer, setAnswer] = useState<{ query: string; found: RecipeName[] } | null>(null);
  const q = query.trim();
  useEffect(() => {
    if (!api || nameKey(q) === '') return;
    let alive = true;
    api.names().then(
      (all) => {
        if (alive) setAnswer({ query: q, found: matchRecipes(all, q) });
      },
      () => {
        if (alive) setAnswer({ query: q, found: [] });
      },
    );
    return () => {
      alive = false;
    };
  }, [api, q]);
  return api && answer?.query === q ? answer.found : [];
}
