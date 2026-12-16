// Shared mocks for component tests.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('expo-router', () => {
  const router = {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
    setParams: jest.fn(),
  };
  return {
    useRouter: () => router,
    usePathname: () => '/',
    useSegments: () => [],
    useLocalSearchParams: jest.fn(() => ({})),
    __router: router,
  };
});

// Tests choose the forced sketch state with setSketch() from src/__tests__/helpers.
jest.mock('@/sketch/use-sketch', () => ({
  useSketch: () => (globalThis as { __sketch?: object }).__sketch ?? { clear: jest.fn() },
}));
