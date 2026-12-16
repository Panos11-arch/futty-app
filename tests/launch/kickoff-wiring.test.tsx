// Launch animation "Kick-off" (Panos, 11 December), wired into the root
// layout: once fonts load the native launch screen hides and KickoffSplash
// plays over the app, ready when the auth state and the first screen are.
// Only on a cold start: never when coming back from the background.
import { AppState, Text, type AppStateStatus } from 'react-native';

type SplashProps = { ready: boolean; onDone: () => void };

const mockSplash = jest.fn<null, [SplashProps]>();
jest.mock('@/components/launch/kickoff-splash', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    KickoffSplash: (props: SplashProps) => {
      mockSplash(props);
      return createElement(Text, { testID: 'kickoff-splash' }, 'Kick-off');
    },
  };
});

// The launch icon read (lib/premium-icon.ts) starts when the layout loads.
jest.mock('@/lib/premium-icon', () => ({
  ...jest.requireActual<typeof import('@/lib/premium-icon')>('@/lib/premium-icon'),
  readLaunchIcon: jest.fn(() => Promise.resolve()),
}));

// The phone's own light or dark mode.
let mockScheme: 'light' | 'dark' = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme,
}));

// Each status bar as text, so tests can read its style.
jest.mock('expo-status-bar', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { StatusBar: ({ style }: { style: string }) => createElement(Text, { testID: 'status-bar' }, style) };
});

const mockAuthState = { initializing: false };
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<typeof import('@/lib/auth')>('@/lib/auth'),
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({ ...mockAuthState, session: null, isRecovering: false, signOut: jest.fn() }),
}));
jest.mock('@/lib/app-lock', () => ({
  AppLockProvider: ({ children }: { children: React.ReactNode }) => children,
  useAppLock: () => ({ locked: false }),
}));
jest.mock('@/lib/sentry', () => ({ Sentry: { wrap: (component: unknown) => component } }));
jest.mock('@/lib/wallet-pay', () => ({ APPLE_PAY_MERCHANT_ID: 'merchant.test' }));
jest.mock('@stripe/stripe-react-native', () => ({
  StripeProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(), hideAsync: jest.fn() }));
jest.mock('@expo-google-fonts/inter', () => ({}));
jest.mock('@expo-google-fonts/ibm-plex-mono', () => ({}));
jest.mock('@/lib/push-tap', () => ({ PushTapHandler: () => null }));
jest.mock('@/components/lock-screen', () => ({ LockScreen: () => null }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

// eslint-disable-next-line import/first
import { act, renderRouter, screen } from 'expo-router/testing-library';
// eslint-disable-next-line import/first
import * as SplashScreen from 'expo-splash-screen';

// eslint-disable-next-line import/first
import RootLayout, { kickoff } from '@/app/_layout';
// eslint-disable-next-line import/first
import { readLaunchIcon } from '@/lib/premium-icon';

/** Counted now, before beforeEach clears the mocks: the layout has just loaded. */
const launchReadsAtLoad = (readLaunchIcon as jest.Mock).mock.calls.length;

let appStateListeners: ((state: AppStateStatus) => void)[] = [];

const routes = () => ({
  _layout: { default: RootLayout, unstable_settings: { anchor: '(tabs)' } },
  '(tabs)/index': () => <Text>Home screen</Text>,
  'sign-in': () => <Text>Sign in screen</Text>,
  'confirm-email': () => <Text>Confirm email screen</Text>,
  'forgot-password': () => <Text>Forgot password screen</Text>,
  'reset-password': () => <Text>Reset password screen</Text>,
});

async function settle() {
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
}

async function open(startState: AppStateStatus = 'active') {
  setAppState(startState);
  await renderRouter(routes(), { initialUrl: '/sign-in' });
  await settle();
}

function setAppState(state: AppStateStatus) {
  Object.defineProperty(AppState, 'currentState', { value: state, configurable: true, writable: true });
}

async function appState(state: AppStateStatus) {
  await act(async () => {
    setAppState(state);
    appStateListeners.forEach((l) => l(state));
  });
}

const lastProps = () => mockSplash.mock.calls[mockSplash.mock.calls.length - 1][0];

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockAuthState.initializing = false;
  mockScheme = 'light';
  // A fresh app process.
  kickoff.played = false;
  appStateListeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListeners.push(listener as (state: AppStateStatus) => void);
    return { remove: () => (appStateListeners = appStateListeners.filter((l) => l !== listener)) };
  });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('a cold start', () => {
  it('hides the native launch screen and plays KickoffSplash over the app', async () => {
    await open();
    expect(SplashScreen.hideAsync).toHaveBeenCalled();
    expect(screen.getByTestId('kickoff-splash')).toBeTruthy();
    // The app renders under it, ready to show through.
    expect(screen.getByText('Sign in screen')).toBeTruthy();
  });

  it('is ready once the auth state and the first screen are', async () => {
    await open();
    expect(lastProps().ready).toBe(true);
  });

  it('is not ready while the auth state is still being read', async () => {
    mockAuthState.initializing = true;
    await open();
    expect(screen.getByTestId('kickoff-splash')).toBeTruthy();
    expect(lastProps().ready).toBe(false);
    expect(screen.queryByText('Sign in screen')).toBeNull();
  });

  it('leaves when KickoffSplash is done', async () => {
    await open();
    await act(async () => lastProps().onDone());
    expect(screen.queryByTestId('kickoff-splash')).toBeNull();
    expect(screen.getByText('Sign in screen')).toBeTruthy();
  });
});

describe('the colours (16 December)', () => {
  it('starts reading the launch icon as soon as the layout loads, before the fonts are in', () => {
    expect(launchReadsAtLoad).toBe(1);
  });

  it.each([
    ['light', 'dark'],
    ['dark', 'light'],
  ] as const)('the status bar over it follows the phone: %s mode, %s text', async (scheme, text) => {
    mockScheme = scheme;
    await open();
    const bars = screen.getAllByTestId('status-bar');
    // The last one is drawn with KickoffSplash, over the app's own.
    expect(bars[bars.length - 1]).toHaveTextContent(text);
  });
});

describe('coming back from the background', () => {
  it('never plays it again', async () => {
    await open();
    await act(async () => lastProps().onDone());
    await appState('background');
    await appState('active');
    await settle();
    expect(screen.queryByTestId('kickoff-splash')).toBeNull();
  });

  it('drops it if the app goes to the background while it plays', async () => {
    await open();
    await appState('background');
    await appState('active');
    expect(screen.queryByTestId('kickoff-splash')).toBeNull();
    expect(screen.getByText('Sign in screen')).toBeTruthy();
  });

  it('does not play it when the app was started in the background', async () => {
    await open('background');
    expect(SplashScreen.hideAsync).toHaveBeenCalled();
    expect(screen.queryByTestId('kickoff-splash')).toBeNull();
  });

  it('plays only once per app process, even if the layout mounts again', async () => {
    await open();
    await act(async () => lastProps().onDone());
    screen.unmount();
    jest.clearAllMocks();
    await open();
    expect(screen.queryByTestId('kickoff-splash')).toBeNull();
    expect(mockSplash).not.toHaveBeenCalled();
  });
});
