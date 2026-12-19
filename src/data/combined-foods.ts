import type { FoodsApi } from './foods';
import type { OwnFoodsApi } from './own-foods';

/**
 * The product table plus the person's own products behind the same two calls, so every screen that searches or opens a product
 * finds both. Own products come first in a search. If only the own search fails the reference results still come (and the other
 * way round); a failure of both is the failure of the reference search, which the screens already explain.
 */
export function withOwnFoods(reference: FoodsApi, own: OwnFoodsApi): FoodsApi {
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
      return ref ?? own.get(id);
    },
    own,
  };
}
