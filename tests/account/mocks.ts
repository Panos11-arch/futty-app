// Module mocks shared by the U5 tests: no native icon view, a router whose
// calls the tests can read, plain safe-area views. Each test mocks
// @/lib/supabase itself.
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  // A screen's opening slide ends as soon as it listens (the Premium screen
  // starts the store then); a test can set globalThis.mockNavigation instead.
  const opened = {
    addListener: (type: string, listener: (event: { data: { closing: boolean } }) => void) => {
      if (type === 'transitionEnd') listener({ data: { closing: false } });
      return () => undefined;
    },
  };
  return {
    useNavigation: () => (globalThis as { mockNavigation?: unknown }).mockNavigation ?? opened,
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    // A screen's own options (<Stack.Screen options={...} />), kept for tests.
    Stack: {
      Screen: ({ options }: { options?: Record<string, unknown> }) => {
        (globalThis as { mockScreenOptions?: Record<string, unknown> }).mockScreenOptions = options;
        return null;
      },
    },
    useLocalSearchParams: () => (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams ?? {},
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
    useSegments: () => ['(tabs)'],
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});
