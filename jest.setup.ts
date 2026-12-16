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
    useLocalSearchParams: jest.fn(() => ({})),
    __router: router,
  };
});
