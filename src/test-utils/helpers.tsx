import { StoreSnackbar } from '@/features/eat/store-snackbar';
import { store } from '@/mock/store';

export const TODAY = '2026-12-16';
export const YESTERDAY = '2026-12-15';
export const DAY_BEFORE = '2026-12-14';

type Router = { push: jest.Mock; replace: jest.Mock; navigate: jest.Mock; back: jest.Mock; canGoBack: jest.Mock; setParams: jest.Mock };
const expoRouter = jest.requireMock('expo-router');
export const router: Router = expoRouter.__router;

/** Link parameters of the screen under test (e.g. `{ diena: '2026-12-15' }`). */
export const setParams = (p: Record<string, string>) => expoRouter.useLocalSearchParams.mockReturnValue(p);

export const setSketch = (s: { state?: string; scenario?: string } | null) => {
  (globalThis as { __sketch?: object }).__sketch = s ? { ...s, clear: jest.fn() } : undefined;
  return (globalThis as { __sketch?: { clear: jest.Mock } }).__sketch;
};

/** Resets router mocks, link params, sketch state and the shared sketch store (fixed "today"). */
export function resetTestWorld() {
  for (const fn of Object.values(router)) fn.mockClear();
  router.canGoBack.mockReturnValue(true);
  setParams({});
  setSketch(null);
  store.reset(TODAY);
}

/** The app's single confirmation bar, rendered next to the screen as the root layout does. */
export const Confirmation = () => <StoreSnackbar bottom={0} />;
