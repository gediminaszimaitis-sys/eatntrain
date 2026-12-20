import { FoodsError, type FoodsApi } from './foods';
import type { OffApi } from './off-foods';
import type { OwnFoodsApi } from './own-foods';

/**
 * The product table plus the person's own products behind the same two calls, so every screen that searches or opens a product
 * finds both. Own products come first in a search. If only the own search fails the reference results still come (and the other
 * way round); a failure of both is the failure of the reference search, which the screens already explain.
 * Open Food Facts products are found by id only (the recent list and the entries point to them), never by a name search.
 */
export function withOwnFoods(reference: FoodsApi, own: OwnFoodsApi, off?: OffApi): FoodsApi {
  return {
    async search(query, signal) {
      const [ref, mine] = await Promise.allSettled([reference.search(query, signal), own.search(query)]);
      if (ref.status === 'rejected' && mine.status === 'rejected') throw ref.reason;
      if (ref.status === 'rejected') {
        if (mine.status === 'fulfilled' && mine.value.length > 0) return mine.value;
        throw ref.reason;
      }
      return [...(mine.status === 'fulfilled' ? mine.value : []), ...ref.value];
    },
    async get(id) {
      const ref = await reference.get(id);
      if (ref) return ref;
      const mine = await own.get(id);
      if (mine || !off) return mine;
      try {
        return await off.get(id);
      } catch (e) {
        throw new FoodsError(e instanceof Error && 'kind' in e && (e.kind === 'offline' || e.kind === 'auth') ? e.kind : 'failed');
      }
    },
    own,
    ...(off ? { off } : {}),
  };
}
