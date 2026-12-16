// Launch blocker, TestFlight 1.0.0 (14): the phone ask (app/account/phone.tsx)
// set presentation: 'modal' and its title from inside itself, and wasn't in
// the root layout. On iPhone the screen was re-created once it had opened, so
// the keyboard closed after one digit, the field emptied and the header read
// "account/phone". The root layout registers it as a modal with its title, so
// nothing about how it is presented changes after it opens.
import { render } from '@testing-library/react-native';
import type { ReactNode } from 'react';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<typeof import('@/lib/auth')>('@/lib/auth'),
  useAuth: () => ({ session: { user: { id: 'me' } }, user: null, initializing: false, isRecovering: false, signOut: jest.fn() }),
}));
jest.mock('@/lib/app-lock', () => ({ useAppLock: () => ({ locked: false }) }));
jest.mock('@/lib/auth-providers', () => ({ useNeedsProfileSetup: () => false }));
jest.mock('@/lib/age', () => ({ useAgeStatus: () => 'ok' }));
jest.mock('@/lib/sentry', () => ({ Sentry: { wrap: (component: unknown) => component } }));
jest.mock('@/lib/wallet-pay', () => ({ APPLE_PAY_MERCHANT_ID: 'merchant.test' }));
jest.mock('@stripe/stripe-react-native', () => ({ StripeProvider: ({ children }: { children: ReactNode }) => children }));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(), hideAsync: jest.fn() }));
jest.mock('@/lib/push-tap', () => ({ PushTapHandler: () => null }));
jest.mock('@/components/premium-icon-sync', () => ({ PremiumIconSync: () => null }));
jest.mock('@/components/language-sync', () => ({ LanguageSync: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
  SafeAreaView: ({ children }: { children: ReactNode }) => children,
}));
// app/_layout.tsx imports it only for its side effect; RootNavigator needs none.
jest.mock('react-native-reanimated', () => ({}));
jest.mock('@/components/launch/kickoff-splash', () => ({ KickoffSplash: () => null }));

// The root layout's Stack, recorded: each screen's options as the layout
// builds them on this render.
const mockScreens = new Map<string, unknown>();
jest.mock('expo-router', () => {
  const Stack = ({ children }: { children: ReactNode }) => children;
  Stack.Screen = function Screen({ name, options }: { name: string; options?: unknown }) {
    mockScreens.set(name, options);
    return null;
  };
  Stack.Protected = ({ children }: { children: ReactNode }) => children;
  return { Stack, router: { push: jest.fn() }, useFocusEffect: jest.fn() };
});

/* eslint-disable import/first */
import { RootNavigator } from '@/app/_layout';
import { withTheme } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
/* eslint-enable import/first */

afterEach(async () => {
  await i18n.changeLanguage('en');
  mockScreens.clear();
});

const phoneOptions = () => mockScreens.get('account/phone') as { presentation?: string; title?: string } | undefined;

it('registers account/phone as a modal with its own title, never the route name', async () => {
  await render(withTheme(<RootNavigator />));
  expect(phoneOptions()).toMatchObject({ presentation: 'modal', title: 'Your mobile' });
});

it('the title follows the language: «Το κινητό σου» on a Greek phone', async () => {
  await i18n.changeLanguage('el');
  await render(withTheme(<RootNavigator />));
  expect(phoneOptions()?.title).toBe('Το κινητό σου');
});
