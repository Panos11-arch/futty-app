import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';
import { act, render, screen } from '@testing-library/react-native';
import { Platform, Text } from 'react-native';

import { AuthProvider, isOAuthCallbackUrl, parseAuthLink, SIGN_OUT_RELEASE_MS, useAuth } from '@/lib/auth';
import { EmailTakenError } from '@/lib/auth-errors';
import { i18n } from '@/lib/i18n';
import { OFFLINE_RETRY_MS } from '@/lib/session-health';

let mockInitialUrl: string | null = null;
let mockUrlListener: ((event: { url: string }) => void) | null = null;
const mockRemoveListener = jest.fn();
jest.mock('expo-linking', () => ({
  getInitialURL: () => Promise.resolve(mockInitialUrl),
  addEventListener: (_type: string, handler: (event: { url: string }) => void) => {
    mockUrlListener = handler;
    return { remove: mockRemoveListener };
  },
  createURL: (path: string) => `futtyapp://${path}`,
}));

const mockSetSession = jest.fn();
const mockSignOut = jest.fn();
const mockSignUp = jest.fn();
const mockRefreshSession = jest.fn();
const mockGetUser = jest.fn();
let mockSession: { user: { id: string }; expires_at?: number } | null = null;
let mockAuthListener: ((event: string, session: unknown) => void) | null = null;
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: mockSession }, error: null }),
      refreshSession: () => mockRefreshSession(),
      getUser: () => mockGetUser(),
      onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
        mockAuthListener = listener;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      },
      setSession: (...args: unknown[]) => mockSetSession(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
      signUp: (...args: unknown[]) => mockSignUp(...args),
    },
  },
}));

// What sign-out lets go of on this phone (decided by Panos, 30 November).
const mockCalls: string[] = [];
const mockUnregisterPush = jest.fn<Promise<void>, [string]>();
const mockUnregisterStart = jest.fn<Promise<string | null>, []>();
const mockClearNextGame = jest.fn<Promise<void>, []>();
jest.mock('@/lib/push-notifications', () => ({
  unregisterPushNotifications: (id: string) => mockUnregisterPush(id),
}));
jest.mock('@/lib/next-game', () => ({
  unregisterStartToken: () => mockUnregisterStart(),
}));
jest.mock('@/lib/next-game-sync', () => ({
  clearNextGame: () => mockClearNextGame(),
}));

let auth: ReturnType<typeof useAuth>;
function Probe() {
  auth = useAuth();
  return (
    <>
      <Text>{auth.isRecovering ? 'recovering' : 'not recovering'}</Text>
      <Text>{`link error: ${auth.linkError ?? 'none'}`}</Text>
      <Text>{`recovery error: ${auth.recoveryError ?? 'none'}`}</Text>
    </>
  );
}

async function renderWithUrl(url: string | null) {
  mockInitialUrl = url;
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
  await act(async () => {});
}

const tokens = (type: string) => `#access_token=a&refresh_token=r&expires_in=3600&token_type=bearer&type=${type}`;

beforeEach(async () => {
  jest.clearAllMocks();
  mockSetSession.mockResolvedValue({ error: null });
  mockCalls.length = 0;
  mockSignOut.mockImplementation(async () => {
    mockCalls.push('signOut');
    return { error: null };
  });
  mockUnregisterPush.mockImplementation(async () => {
    mockCalls.push('push');
  });
  mockUnregisterStart.mockImplementation(async () => {
    mockCalls.push('start');
    return null;
  });
  mockClearNextGame.mockImplementation(async () => {
    mockCalls.push('clear');
  });
  mockSession = null;
  mockAuthListener = null;
  mockRefreshSession.mockResolvedValue({ error: null });
  mockInitialUrl = null;
  mockUrlListener = null;
  await AsyncStorage.clear();
});

describe('signOut', () => {
  it("clears this user's stored has-a-username flag, and only theirs", async () => {
    mockSession = { user: { id: 'u1' } };
    await AsyncStorage.multiSet([
      ['futty.has_username.u1', 'true'],
      ['futty.has_username.u2', 'true'],
    ]);
    await renderWithUrl(null);

    await act(async () => auth.signOut());
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem('futty.has_username.u1')).toBeNull();
    expect(await AsyncStorage.getItem('futty.has_username.u2')).toBe('true');
  });
});

describe('signOut lets go of this phone first', () => {
  const realOS = Platform.OS;
  const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  afterEach(() => {
    setOS(realOS);
    jest.useRealTimers();
  });

  async function signOutAs(id: string) {
    mockSession = { user: { id } };
    await renderWithUrl(null);
    await act(async () => auth.signOut());
  }

  it("unregisters the player's push token and this iPhone's start token, and clears the next game, before signing out", async () => {
    setOS('ios');
    await signOutAs('u1');
    expect(mockUnregisterPush).toHaveBeenCalledWith('u1');
    expect(mockUnregisterStart).toHaveBeenCalledTimes(1);
    expect(mockClearNextGame).toHaveBeenCalledTimes(1);
    expect(mockCalls).toHaveLength(4);
    expect(mockCalls[3]).toBe('signOut');
    expect(mockCalls.slice(0, 3).sort()).toEqual(['clear', 'push', 'start']);
  });

  it('does the same on Android', async () => {
    setOS('android');
    await signOutAs('u1');
    expect(mockUnregisterPush).toHaveBeenCalledWith('u1');
    expect(mockClearNextGame).toHaveBeenCalledTimes(1);
    expect(mockCalls[mockCalls.length - 1]).toBe('signOut');
  });

  it.each([
    ['the push token', () => mockUnregisterPush.mockRejectedValue(new Error('boom'))],
    ['the start token', () => mockUnregisterStart.mockRejectedValue(new Error('boom'))],
    ['the next game', () => mockClearNextGame.mockRejectedValue(new Error('boom'))],
  ])('still signs out when %s fails', async (_what, fail) => {
    setOS('ios');
    fail();
    await signOutAs('u1');
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the push token', () => mockUnregisterPush.mockImplementation(() => { throw new Error('sync'); })],
    ['the start token', () => mockUnregisterStart.mockImplementation(() => { throw new Error('sync'); })],
    ['the next game', () => mockClearNextGame.mockImplementation(() => { throw new Error('sync'); })],
  ])('still signs out when %s throws at once', async (_what, fail) => {
    setOS('ios');
    fail();
    await signOutAs('u1');
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('still signs out when offline (every call fails), and the other calls still run', async () => {
    setOS('ios');
    const offline = new TypeError('Network request failed');
    mockUnregisterPush.mockRejectedValue(offline);
    mockUnregisterStart.mockResolvedValue('Network request failed');
    mockClearNextGame.mockImplementation(async () => {
      mockCalls.push('clear');
    });
    await signOutAs('u1');
    expect(mockUnregisterStart).toHaveBeenCalled();
    expect(mockClearNextGame).toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the push token', () => mockUnregisterPush.mockReturnValue(new Promise(() => {}))],
    ['the start token', () => mockUnregisterStart.mockReturnValue(new Promise(() => {}))],
    ['the next game', () => mockClearNextGame.mockReturnValue(new Promise(() => {}))],
  ])('waits at most about 3 seconds when %s never answers', async (_what, hang) => {
    setOS('ios');
    hang();
    mockSession = { user: { id: 'u1' } };
    await renderWithUrl(null);
    jest.useFakeTimers();
    let done = false;
    const signingOut = auth.signOut().then(() => {
      done = true;
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(SIGN_OUT_RELEASE_MS - 1);
    });
    expect(done).toBe(false);
    expect(mockSignOut).not.toHaveBeenCalled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    await signingOut;
    expect(done).toBe(true);
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('about 3 seconds in all', () => {
    expect(SIGN_OUT_RELEASE_MS).toBe(3000);
  });

  it('does nothing of this on web', async () => {
    setOS('web');
    await signOutAs('u1');
    expect(mockUnregisterPush).not.toHaveBeenCalled();
    expect(mockUnregisterStart).not.toHaveBeenCalled();
    expect(mockClearNextGame).not.toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('nobody signed in: nothing to let go of', async () => {
    setOS('ios');
    mockSession = null;
    await renderWithUrl(null);
    await act(async () => auth.signOut());
    expect(mockUnregisterPush).not.toHaveBeenCalled();
    expect(mockUnregisterStart).not.toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it("a sign-out error from Supabase is still the caller's to show", async () => {
    setOS('ios');
    mockSignOut.mockResolvedValue({ error: new Error('auth down') });
    mockSession = { user: { id: 'u1' } };
    await renderWithUrl(null);
    await expect(act(async () => auth.signOut())).rejects.toThrow('auth down');
  });
});

// Bug hunt 11–12 December, bug 1.
describe('a session that cannot be refreshed', () => {
  function Health() {
    auth = useAuth();
    return (
      <>
        <Text>{`connection: ${auth.connection}`}</Text>
        <Text>{`expired: ${auth.sessionExpired}`}</Text>
        <Text>{`reconnects: ${auth.reconnects}`}</Text>
      </>
    );
  }
  async function renderStale() {
    // Runs out within the refresh margin, so the provider refreshes it.
    mockSession = { user: { id: 'u1' }, expires_at: Date.now() / 1000 + 10 };
    await render(
      <AuthProvider>
        <Health />
      </AuthProvider>
    );
    await act(async () => {});
  }
  afterEach(() => jest.useRealTimers());

  it('no connection: stays signed in, says offline, and retries by itself until it works', async () => {
    jest.useFakeTimers();
    mockRefreshSession.mockResolvedValue({ error: new AuthRetryableFetchError('Failed to fetch', 0) });
    await renderStale();

    expect(screen.getByText('connection: offline')).toBeTruthy();
    expect(screen.getByText('expired: false')).toBeTruthy();
    expect(mockSignOut).not.toHaveBeenCalled();

    // The connection comes back: the next retry refreshes the session.
    mockRefreshSession.mockResolvedValue({ error: null });
    await act(async () => {
      jest.advanceTimersByTime(OFFLINE_RETRY_MS);
    });
    expect(screen.getByText('connection: online')).toBeTruthy();
    expect(screen.getByText('reconnects: 1')).toBeTruthy();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('Supabase rejects the session: signs out on this phone and says it expired', async () => {
    mockRefreshSession.mockResolvedValue({
      error: new AuthApiError('Invalid Refresh Token: Refresh Token Not Found', 400, 'refresh_token_not_found'),
    });
    await renderStale();

    expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(screen.getByText('expired: true')).toBeTruthy();

    // Signing in again clears it.
    await act(async () => mockAuthListener?.('SIGNED_IN', { user: { id: 'u1' } }));
    expect(screen.getByText('expired: false')).toBeTruthy();
  });

  it('supabase-js signing out by itself also says the session expired', async () => {
    mockSession = { user: { id: 'u1' } };
    await render(
      <AuthProvider>
        <Health />
      </AuthProvider>
    );
    await act(async () => {});
    await act(async () => mockAuthListener?.('SIGNED_OUT', null));
    expect(screen.getByText('expired: true')).toBeTruthy();
  });

  it('the player signing out is not an expired session', async () => {
    mockSession = { user: { id: 'u1' } };
    mockSignOut.mockImplementation(async () => {
      mockAuthListener?.('SIGNED_OUT', null);
      return { error: null };
    });
    await render(
      <AuthProvider>
        <Health />
      </AuthProvider>
    );
    await act(async () => {});
    await act(async () => auth.signOut());
    expect(screen.getByText('expired: false')).toBeTruthy();
  });

  it('a fresh session is not refreshed', async () => {
    mockSession = { user: { id: 'u1' }, expires_at: Date.now() / 1000 + 3600 };
    await render(
      <AuthProvider>
        <Health />
      </AuthProvider>
    );
    await act(async () => {});
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(screen.getByText('connection: online')).toBeTruthy();
  });
});

describe('a data fetch that fails for want of a connection (re-check 12 December)', () => {
  function Health() {
    auth = useAuth();
    return (
      <>
        <Text>{`connection: ${auth.connection}`}</Text>
        <Text>{`reconnects: ${auth.reconnects}`}</Text>
      </>
    );
  }
  const realFetch = globalThis.fetch;
  const mockFetch = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
  const ok = { ok: true, status: 200 } as Response;
  const noConnection = () => new TypeError('Network request failed');

  async function renderSignedIn() {
    // Fresh, so the session check itself never goes to the network.
    mockSession = { user: { id: 'u1' }, expires_at: Date.now() / 1000 + 3600 };
    await render(
      <AuthProvider>
        <Health />
      </AuthProvider>
    );
    await act(async () => {});
  }
  /** A screen's fetch, through whatever fetch the app has now. */
  async function screenFetch() {
    await act(async () => {
      await globalThis.fetch('https://project.supabase.co/rest/v1/bookings').catch(() => {});
    });
  }

  beforeEach(() => {
    jest.useFakeTimers();
    mockFetch.mockReset();
    mockGetUser.mockReset();
    globalThis.fetch = mockFetch as unknown as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.useRealTimers();
  });

  it('says offline, stays signed in, and when the connection is back counts a reconnect for screens to reload', async () => {
    await renderSignedIn();
    mockFetch.mockRejectedValue(noConnection());
    await screenFetch();
    expect(screen.getByText('connection: offline')).toBeTruthy();
    expect(mockSignOut).not.toHaveBeenCalled();

    // Still no connection at the first try: stays offline and tries again.
    mockGetUser.mockResolvedValue({ data: { user: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) });
    await act(async () => {
      jest.advanceTimersByTime(OFFLINE_RETRY_MS);
    });
    expect(screen.getByText('connection: offline')).toBeTruthy();
    expect(screen.getByText('reconnects: 0')).toBeTruthy();

    mockGetUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    await act(async () => {
      jest.advanceTimersByTime(OFFLINE_RETRY_MS);
    });
    expect(screen.getByText('connection: online')).toBeTruthy();
    expect(screen.getByText('reconnects: 1')).toBeTruthy();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('never signs out because of it, even when the server answers the check with an error', async () => {
    await renderSignedIn();
    mockFetch.mockRejectedValue(noConnection());
    await screenFetch();

    mockGetUser.mockResolvedValue({ data: { user: null }, error: new AuthApiError('JWT expired', 401, 'bad_jwt') });
    await act(async () => {
      jest.advanceTimersByTime(OFFLINE_RETRY_MS);
    });
    // The server answered, so the connection is back; the session itself is
    // still only the session check's business.
    expect(screen.getByText('connection: online')).toBeTruthy();
    expect(screen.getByText('reconnects: 1')).toBeTruthy();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('a fetch that gets through while offline brings the app back at once', async () => {
    await renderSignedIn();
    mockFetch.mockRejectedValueOnce(noConnection());
    await screenFetch();
    expect(screen.getByText('connection: offline')).toBeTruthy();

    mockFetch.mockResolvedValue(ok);
    await screenFetch();
    expect(screen.getByText('connection: online')).toBeTruthy();
    expect(screen.getByText('reconnects: 1')).toBeTruthy();
    // A second good fetch is not another reconnect.
    await screenFetch();
    expect(screen.getByText('reconnects: 1')).toBeTruthy();
  });

  it('passes the response and the error through untouched', async () => {
    await renderSignedIn();
    mockFetch.mockResolvedValueOnce(ok);
    await expect(globalThis.fetch('https://x')).resolves.toBe(ok);
    const error = noConnection();
    mockFetch.mockRejectedValueOnce(error);
    await act(async () => {
      await expect(globalThis.fetch('https://x')).rejects.toBe(error);
    });
  });

  it('an aborted fetch or an HTTP error is not being offline', async () => {
    await renderSignedIn();
    const aborted = new Error('Aborted');
    aborted.name = 'AbortError';
    mockFetch.mockRejectedValueOnce(aborted);
    await screenFetch();
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 } as Response);
    await screenFetch();
    expect(screen.getByText('connection: online')).toBeTruthy();
    expect(screen.getByText('reconnects: 0')).toBeTruthy();
  });

  it('nobody signed in: fetch is left alone; signing out puts it back', async () => {
    mockSession = null;
    await render(
      <AuthProvider>
        <Health />
      </AuthProvider>
    );
    await act(async () => {});
    expect(globalThis.fetch).toBe(mockFetch);

    await renderSignedIn();
    expect(globalThis.fetch).not.toBe(mockFetch);
    await act(async () => mockAuthListener?.('SIGNED_OUT', null));
    expect(globalThis.fetch).toBe(mockFetch);
  });
});

describe('signUp', () => {
  const params = { email: 'taken@futty.cy', password: 'long enough', username: 'new_player' };

  it('asks for the confirmation link to come back to the app', async () => {
    mockSignUp.mockResolvedValue({ data: { user: { id: 'u1', identities: [{}] }, session: null }, error: null });
    await renderWithUrl(null);
    await act(async () => {
      await auth.signUp(params);
    });
    expect(mockSignUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ emailRedirectTo: 'futtyapp:///' }),
      })
    );
  });

  it('sends the date of birth in the metadata for the server to check (S12, A1)', async () => {
    mockSignUp.mockResolvedValue({ data: { user: { id: 'u1', identities: [{}] }, session: null }, error: null });
    await renderWithUrl(null);
    await act(async () => {
      await auth.signUp({ ...params, fullName: 'New Player', dateOfBirth: '2000-05-05' });
    });
    expect(mockSignUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: expect.objectContaining({
            username: 'new_player',
            full_name: 'New Player',
            date_of_birth: '2000-05-05',
          }),
        }),
      })
    );
  });

  it("sends the player's language with the other metadata, for the auth emails (N4c-2c)", async () => {
    mockSignUp.mockResolvedValue({ data: { user: { id: 'u1', identities: [{}] }, session: null }, error: null });
    await i18n.changeLanguage('el');
    try {
      await renderWithUrl(null);
      await act(async () => {
        await auth.signUp({ ...params, fullName: 'New Player', dateOfBirth: '2000-05-05', phone: ' +357 99123456 ' });
      });
    } finally {
      await i18n.changeLanguage('en');
    }
    expect(mockSignUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: {
            username: 'new_player',
            full_name: 'New Player',
            date_of_birth: '2000-05-05',
            // Spec 13, phone numbers: the trigger copies it to the profile.
            phone: '+357 99123456',
            language: 'el',
          },
        }),
      })
    );
  });

  it('a new email needs confirmation', async () => {
    mockSignUp.mockResolvedValue({ data: { user: { id: 'u1', identities: [{}] }, session: null }, error: null });
    await renderWithUrl(null);
    let result: unknown;
    await act(async () => {
      result = await auth.signUp(params);
    });
    expect(result).toEqual({ needsEmailConfirmation: true });
  });

  it('an email that already has an account (no identities, no email sent) throws EmailTakenError', async () => {
    mockSignUp.mockResolvedValue({ data: { user: { id: 'fake', identities: [] }, session: null }, error: null });
    await renderWithUrl(null);
    let thrown: unknown;
    await act(async () => {
      thrown = await auth.signUp(params).catch((cause) => cause);
    });
    expect(thrown).toBeInstanceOf(EmailTakenError);
  });
});

describe('email links', () => {
  it('a sign-up confirmation link sets the session and does not start recovery', async () => {
    await renderWithUrl(`futtyapp:///${tokens('signup')}`);
    expect(mockSetSession).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' });
    expect(screen.getByText('not recovering')).toBeTruthy();
  });

  it('an email-change link sets the session and does not start recovery', async () => {
    await renderWithUrl(`futtyapp:///${tokens('email_change')}`);
    expect(mockSetSession).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' });
    expect(screen.getByText('not recovering')).toBeTruthy();
  });

  it('a recovery link starts recovery and sets the session (reset-password still opens)', async () => {
    await renderWithUrl(`futtyapp://reset-password${tokens('recovery')}`);
    expect(screen.getByText('recovering')).toBeTruthy();
    expect(mockSetSession).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' });
  });

  it('tokens without type=recovery never start recovery, even on reset-password', async () => {
    await renderWithUrl(`futtyapp://reset-password#access_token=a&refresh_token=r&type=bearer`);
    expect(screen.getByText('not recovering')).toBeTruthy();
    expect(mockSetSession).not.toHaveBeenCalled();
  });

  it('a Google sign-in redirect (auth/callback) is skipped', async () => {
    await renderWithUrl(`futtyapp://auth/callback${tokens('recovery')}`);
    expect(screen.getByText('not recovering')).toBeTruthy();
    expect(mockSetSession).not.toHaveBeenCalled();
  });

  it('a link that arrives while the app is open is handled too', async () => {
    await renderWithUrl(null);
    await act(async () => mockUrlListener?.({ url: `futtyapp:///${tokens('signup')}` }));
    expect(mockSetSession).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' });
    expect(screen.getByText('not recovering')).toBeTruthy();
  });

  it('an expired sign-up link sets a short link error for the sign-in screen', async () => {
    await renderWithUrl(
      'futtyapp:///#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    );
    expect(screen.getByText('link error: This link has expired. Request a new one.')).toBeTruthy();
    expect(screen.getByText('recovery error: none')).toBeTruthy();
    expect(mockSetSession).not.toHaveBeenCalled();
  });

  it('an expired reset link still goes to the reset-password screen', async () => {
    await renderWithUrl(
      'futtyapp://reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    );
    expect(screen.getByText('recovery error: Email link is invalid or has expired')).toBeTruthy();
    expect(screen.getByText('link error: none')).toBeTruthy();
  });

  it('a sign-up link whose session fails shows a link error', async () => {
    mockSetSession.mockResolvedValue({ error: new Error('Invalid Refresh Token') });
    await renderWithUrl(`futtyapp:///${tokens('signup')}`);
    expect(screen.getByText("link error: This link didn't work. Request a new one.")).toBeTruthy();
  });

  it('clearLinkError clears it', async () => {
    await renderWithUrl('futtyapp:///#error=access_denied&error_code=otp_expired&error_description=x');
    await act(async () => auth.clearLinkError());
    expect(screen.getByText('link error: none')).toBeTruthy();
  });
});

describe('parseAuthLink', () => {
  it.each([
    ['futtyapp:///', { kind: 'none' }],
    ['futtyapp:///#access_token=a', { kind: 'none' }],
    ['futtyapp://auth/callback#access_token=a&refresh_token=r&type=signup', { kind: 'none' }],
    [
      'futtyapp:///#access_token=a&refresh_token=r&type=signup',
      { kind: 'session', type: 'signup', accessToken: 'a', refreshToken: 'r' },
    ],
    [
      'futtyapp://reset-password#access_token=a&refresh_token=r&type=recovery',
      { kind: 'session', type: 'recovery', accessToken: 'a', refreshToken: 'r' },
    ],
    [
      'futtyapp:///#error=access_denied&error_code=otp_expired&error_description=Gone',
      { kind: 'error', code: 'otp_expired', description: 'Gone', forRecovery: false },
    ],
    [
      'exp://192.168.1.2:8081/--/reset-password#error_description=Gone',
      { kind: 'error', code: null, description: 'Gone', forRecovery: true },
    ],
  ])('%s', (url, expected) => {
    expect(parseAuthLink(url)).toEqual(expected);
  });
});

describe('isOAuthCallbackUrl', () => {
  it.each([
    ['futtyapp://auth/callback#access_token=a', true],
    ['futtyapp://auth/callback?error=x', true],
    ['exp://192.168.1.2:8081/--/auth/callback#access_token=a', true],
    ['futtyapp://reset-password#access_token=a', false],
    ['futtyapp://#access_token=a', false],
    ['futtyapp://auth/callbacks', false],
  ])('%s → %s', (url, expected) => {
    expect(isOAuthCallbackUrl(url)).toBe(expected);
  });
});
