// The food list for the AI: reference (USDA) foods, and on request the caller's OWN foods. Kept apart from index.ts
// (which starts the server) so it can be tested. The client passed in carries the PERSON'S sign-in, never the service key.
import type { CatalogFood } from './catalog.ts';

type Row = Record<string, unknown>;
type OwnQuery = PromiseLike<{ data: Row[] | null; error: unknown }>;
/** The little part of the Supabase client that is used here. */
export type FoodsClient = {
  from: (table: 'foods') => {
    select: (cols: string) => {
      eq: (col: string, value: string) => {
        is: (col: string, value: null) => { order: (col: string) => { limit: (n: number) => OwnQuery } };
      };
    };
  };
};

export const OWN_FOODS_MAX = 500;

export async function loadFoodsWith(client: FoodsClient, referenceRows: Row[], userId: string, includeOwn: boolean, acceptsMl = false): Promise<CatalogFood[]> {
  const reference: CatalogFood[] = referenceRows.map((r) => ({ id: r.id as string, name: r.name as string, nameEn: (r.name_en as string | null) ?? null, sourceId: (r.source_id as string | null) ?? null }));
  if (!includeOwn) return reference;
  // Row level security shows only the person's rows; the filters say it again. Deleted foods never reach the AI.
  // If this fails the photo is still recognised from the reference foods.
  const own = await client.from('foods').select('id, name, form, basis').eq('user_id', userId).is('deleted_at', null).order('name').limit(OWN_FOODS_MAX);
  if (own.error) {
    console.log(JSON.stringify({ fn: 'photo-log', outcome: 'own_foods_error' }));
    return reference;
  }
  const mine: CatalogFood[] = [];
  for (const r of own.data ?? []) {
    // the name is the person's own text and goes into the AI's list: no control characters, brackets or list separators
    // a drink in ml (values per 100 ml) is never offered to an app that does not know ml: the AI gives GRAMS, and grams are never ml
    const basis = r.basis === 'ml' ? 'ml' : 'g';
    if (basis === 'ml' && !acceptsMl) continue;
    const name = String(r.name).replace(/[\u0000-\u001f\u007f<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name) continue;
    mine.push({ id: r.id as string, name, nameEn: null, own: true, basis, state: r.form === 'dry' ? 'raw' : r.form === 'prepared' ? 'cooked' : undefined });
  }
  return [...reference, ...mine];
}
