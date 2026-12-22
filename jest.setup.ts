// Shared mocks for component tests.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('expo-router', () => {
  const navigation = { dispatch: jest.fn() };
  const router = {
    push: jest.fn(),
    replace: jest.fn(),
    navigate: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
    setParams: jest.fn(),
  };
  return {
    useRouter: () => router,
    usePathname: () => '/',
    useSegments: () => [],
    useLocalSearchParams: jest.fn(() => ({})),
    useNavigation: () => navigation,
    usePreventRemove: jest.fn(),
    // runs the callback when the screen mounts (a real screen also runs it each time it gets focus again)
    useFocusEffect: (cb: () => void | (() => void)) => require('react').useEffect(cb, [cb]),
    __router: router,
    __navigation: navigation,
  };
});

// Tests choose the forced sketch state with setSketch() from src/__tests__/helpers.
jest.mock('@/sketch/use-sketch', () => ({
  useSketch: () => (globalThis as { __sketch?: object }).__sketch ?? { clear: jest.fn() },
}));
