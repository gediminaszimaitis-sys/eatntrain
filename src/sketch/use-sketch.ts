import { useLocalSearchParams, usePathname, useRouter } from 'expo-router';

import { parseSketchParams, SKETCH_ENABLED } from './flags';

export function useSketch() {
  const params = useLocalSearchParams<{ busena?: string; scenarijus?: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const parsed = parseSketchParams(params, SKETCH_ENABLED);
  return {
    ...parsed,
    /** Leaves the forced state (used by "try again" in the sketch). */
    clear: () => router.replace(pathname as never),
  };
}
