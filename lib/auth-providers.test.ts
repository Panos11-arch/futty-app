import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as WebBrowser from 'expo-web-browser';

import {
  getAppleDeletionCode,
  markProfileSetupDone,
  parseOAuthRedirect,
  saveAppleName,
  saveProfileSetup,
  signInWithApple,
  signInWithGoogle,
  useNeedsProfileSetup,
} from '@/lib/auth-providers';
import { i18n } from '@/lib/i18n';

jest.mock('expo-apple-authentication', () => ({
  isAvailableAsync: jest.fn(),
  signInAsync: jest.fn(),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => 'raw-nonce',
  digestStringAsync: jest.fn(async (_algorithm: string, data: string) => `sha256(${data})`),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('expo-linking', () => ({
  createURL: (path: string) => `futtyapp://${path}`,
  useURL: () => null,
}));

// The short-lived PKCE client signInWithGoogle makes for itself.
const mockFlow = { signInWithOAuth: jest.fn(), exchangeCodeForSession: jest.fn() };
const mockCreateClient = jest.fn((..._args: unknown[]) => ({ auth: mockFlow }));
jest.mock('@supabase/supabase-js', () => ({
  ...jest.requireActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js'),
  createClient: (...args: unknown[]) => mockCreateClient(...args),
}));

const mockProfileRead = jest.fn();
const mockProfileUpdate = jest.fn();
const mockAuth = {
  signInWithIdToken: jest.fn(),
  signInWithOAuth: jest.fn(),
  setSession: jest.fn(),
};
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithIdToken: (...a: unknown[]) => mockAuth.signInWithIdToken(...a),
      signInWithOAuth: (...a: unknown[]) => mockAuth.signInWithOAuth(...a),
      setSession: (...a: unknown[]) => mockAuth.setSession(...a),
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => mockProfileRead() }) }),
      update: (values: unknown) => ({
        // Awaitable (saveProfileSetup) or narrowed with .is() (saveAppleName).
        eq: (_c: string, id: string) => ({
          is: (column: string, value: unknown) => mockProfileUpdate(values, id, column, value),
          then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
            Promise.resolve(mockProfileUpdate(values, id)).then(resolve, reject),
        }),
      }),
    }),
  },
}));

const FLAG = (userId: string) => `futty.has_username.${userId}`;

const signInAsync = AppleAuthentication.signInAsync as jest.Mock;
const openAuthSessionAsync = WebBrowser.openAuthSessionAsync as jest.Mock;
const cancelled = Object.assign(new Error('canceled'), { code: 'ERR_REQUEST_CANCELED' });

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockProfileUpdate.mockResolvedValue({ error: null });
  mockAuth.signInWithIdToken.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  mockAuth.signInWithOAuth.mockResolvedValue({ data: { url: 'https://auth/authorize' }, error: null });
  mockAuth.setSession.mockResolvedValue({ error: null });
  mockFlow.signInWithOAuth.mockResolvedValue({ data: { url: 'https://auth/authorize' }, error: null });
  mockFlow.exchangeCodeForSession.mockResolvedValue({
    data: { session: { access_token: 'at', refresh_token: 'rt' } },
    error: null,
  });
});

describe('signInWithApple', () => {
  const credential = {
    identityToken: 'id-token',
    authorizationCode: 'code',
    fullName: { givenName: 'Dimitris', familyName: 'Malas' },
  };

  it('sends Apple the hashed nonce and Supabase the raw one, creating the session', async () => {
    signInAsync.mockResolvedValue(credential);
    await expect(signInWithApple()).resolves.toEqual({ status: 'signed-in' });
    expect(signInAsync).toHaveBeenCalledWith(expect.objectContaining({ nonce: 'sha256(raw-nonce)' }));
    expect(mockAuth.signInWithIdToken).toHaveBeenCalledWith({
      provider: 'apple',
      token: 'id-token',
      nonce: 'raw-nonce',
    });
  });

  it("saves the name from Apple's first sign-in, only into an empty full_name", async () => {
    signInAsync.mockResolvedValue(credential);
    await signInWithApple();
    expect(mockProfileUpdate).toHaveBeenCalledWith({ full_name: 'Dimitris Malas' }, 'u1', 'full_name', null);
  });

  it('a later sign-in (no name from Apple) writes nothing', async () => {
    signInAsync.mockResolvedValue({ ...credential, fullName: { givenName: null, familyName: null } });
    await signInWithApple();
    expect(mockProfileUpdate).not.toHaveBeenCalled();
  });

  it('cancelling is not an error', async () => {
    signInAsync.mockRejectedValue(cancelled);
    await expect(signInWithApple()).resolves.toEqual({ status: 'cancelled' });
    expect(mockAuth.signInWithIdToken).not.toHaveBeenCalled();
  });

  it('a Supabase error is thrown for the screen to show', async () => {
    signInAsync.mockResolvedValue(credential);
    mockAuth.signInWithIdToken.mockResolvedValue({ data: {}, error: new Error('Invalid nonce') });
    await expect(signInWithApple()).rejects.toThrow('Invalid nonce');
  });

  it('a missing identity token is an error', async () => {
    signInAsync.mockResolvedValue({ ...credential, identityToken: null });
    await expect(signInWithApple()).rejects.toThrow('Apple did not return a sign-in token');
  });
});

describe('saveAppleName', () => {
  it('joins whichever parts Apple sent', async () => {
    await saveAppleName('u1', { givenName: ' Dimitris ', familyName: null } as never);
    expect(mockProfileUpdate).toHaveBeenCalledWith({ full_name: 'Dimitris' }, 'u1', 'full_name', null);
  });

  it('a failed write does not fail the sign-in', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockProfileUpdate.mockResolvedValue({ error: { message: 'nope' } });
    await expect(saveAppleName('u1', { givenName: 'D', familyName: 'M' } as never)).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe('getAppleDeletionCode', () => {
  it("returns Apple's fresh authorization code", async () => {
    signInAsync.mockResolvedValue({ authorizationCode: 'fresh-code' });
    await expect(getAppleDeletionCode()).resolves.toBe('fresh-code');
  });

  it('null when the user cancels', async () => {
    signInAsync.mockRejectedValue(cancelled);
    await expect(getAppleDeletionCode()).resolves.toBeNull();
  });

  it('other errors are thrown', async () => {
    signInAsync.mockRejectedValue(new Error('boom'));
    await expect(getAppleDeletionCode()).rejects.toThrow('boom');
  });
});

describe('signInWithGoogle (PKCE on its own short-lived client)', () => {
  const callback = (query: string) => ({ type: 'success', url: `futtyapp://auth/callback${query}` });

  it('exchanges the code on a PKCE client with in-memory storage, then sets the session on the app client', async () => {
    openAuthSessionAsync.mockResolvedValue(callback('?code=the-code'));
    await expect(signInWithGoogle()).resolves.toEqual({ status: 'signed-in' });

    // Its own client: PKCE, nothing persisted, never refreshing the tokens it hands over.
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
    const options = mockCreateClient.mock.calls[0][2] as {
      auth: { storage: { getItem(k: string): unknown; setItem(k: string, v: string): unknown; removeItem(k: string): unknown } };
    };
    expect(options.auth).toMatchObject({
      flowType: 'pkce',
      autoRefreshToken: false,
      detectSessionInUrl: false,
    });
    const storage = options.auth.storage;
    await storage.setItem('k', 'v');
    expect(await storage.getItem('k')).toBe('v');
    await storage.removeItem('k');
    expect(await storage.getItem('k')).toBeNull();

    expect(mockFlow.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'futtyapp://auth/callback', skipBrowserRedirect: true },
    });
    expect(mockAuth.signInWithOAuth).not.toHaveBeenCalled();
    expect(openAuthSessionAsync).toHaveBeenCalledWith('https://auth/authorize', 'futtyapp://auth/callback');
    expect(mockFlow.exchangeCodeForSession).toHaveBeenCalledWith('the-code');
    expect(mockAuth.setSession).toHaveBeenCalledWith({ access_token: 'at', refresh_token: 'rt' });
  });

  it('each sign-in gets a fresh client, so no code verifier is left over', async () => {
    openAuthSessionAsync.mockResolvedValue(callback('?code=c'));
    await signInWithGoogle();
    await signInWithGoogle();
    expect(mockCreateClient).toHaveBeenCalledTimes(2);
  });

  it.each(['cancel', 'dismiss'])('a %s from the browser is cancelled, not an error', async (type) => {
    openAuthSessionAsync.mockResolvedValue({ type });
    await expect(signInWithGoogle()).resolves.toEqual({ status: 'cancelled' });
    expect(mockFlow.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(mockAuth.setSession).not.toHaveBeenCalled();
  });

  it("Supabase's error_description is thrown for the screen to show", async () => {
    openAuthSessionAsync.mockResolvedValue(callback('?error=access_denied&error_description=Email+not+verified'));
    await expect(signInWithGoogle()).rejects.toThrow('Email not verified');
    expect(mockFlow.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('a failed code exchange is thrown, and no session is set', async () => {
    openAuthSessionAsync.mockResolvedValue(callback('?code=used-code'));
    mockFlow.exchangeCodeForSession.mockResolvedValue({ data: { session: null }, error: new Error('Code expired') });
    await expect(signInWithGoogle()).rejects.toThrow('Code expired');
    expect(mockAuth.setSession).not.toHaveBeenCalled();
  });

  it('never reads tokens from a URL fragment', async () => {
    openAuthSessionAsync.mockResolvedValue(callback('#access_token=at&refresh_token=rt'));
    await expect(signInWithGoogle()).rejects.toThrow('Google sign-in did not finish. Try again.');
    expect(mockFlow.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(mockAuth.setSession).not.toHaveBeenCalled();
  });
});

describe('parseOAuthRedirect', () => {
  it('reads the code from the query', () => {
    expect(parseOAuthRedirect('futtyapp://auth/callback?code=a%2Bb')).toEqual({ code: 'a+b' });
  });

  it('reads error_description (or error) from the query or the fragment', () => {
    expect(parseOAuthRedirect('futtyapp://auth/callback#error_description=Denied+by+user')).toEqual({
      error: 'Denied by user',
    });
    expect(parseOAuthRedirect('futtyapp://auth/callback?error=server_error&error_description=Oops')).toEqual({
      error: 'Oops',
    });
    expect(parseOAuthRedirect('futtyapp://auth/callback?error=server_error')).toEqual({ error: 'server_error' });
  });

  it('ignores tokens in a fragment, and a code in a fragment', () => {
    for (const url of [
      'futtyapp://auth/callback#access_token=a&refresh_token=r',
      'futtyapp://auth/callback#code=c',
    ]) {
      expect(parseOAuthRedirect(url)).toEqual({ error: 'Google sign-in did not finish. Try again.' });
    }
  });

  it('no code and no error is still an error', () => {
    expect(parseOAuthRedirect('futtyapp://auth/callback')).toEqual({
      error: 'Google sign-in did not finish. Try again.',
    });
  });
});

describe('useNeedsProfileSetup', () => {
  async function hook(userId: string | null) {
    const result = await renderHook(() => useNeedsProfileSetup(userId));
    await act(async () => {});
    return result.result;
  }

  it('a new Apple or Google user (no username) needs profile setup', async () => {
    mockProfileRead.mockResolvedValue({ data: { username: null }, error: null });
    expect((await hook('u1')).current).toBe(true);
  });

  it('a user with a username does not', async () => {
    mockProfileRead.mockResolvedValue({ data: { username: 'dimitris' }, error: null });
    expect((await hook('u1')).current).toBe(false);
  });

  it('a missing profile row needs profile setup', async () => {
    mockProfileRead.mockResolvedValue({ data: null, error: null });
    expect((await hook('u1')).current).toBe(true);
  });

  it('is loading until the profile has been read', async () => {
    mockProfileRead.mockReturnValue(new Promise(() => {}));
    expect((await hook('u1')).current).toBe('loading');
  });

  it('signed out: false, and no read', async () => {
    expect((await hook(null)).current).toBe(false);
    expect(mockProfileRead).not.toHaveBeenCalled();
  });

  it('turns false as soon as the username is saved', async () => {
    mockProfileRead.mockResolvedValue({ data: { username: null }, error: null });
    const result = await hook('u1');
    expect(result.current).toBe(true);
    await act(async () => markProfileSetupDone());
    expect(result.current).toBe(false);
  });

  describe('the stored "has a username" flag (existing users offline)', () => {
    it('a read that shows a username stores the flag for that user', async () => {
      mockProfileRead.mockResolvedValue({ data: { username: 'dimitris' }, error: null });
      await hook('u1');
      expect(await AsyncStorage.getItem(FLAG('u1'))).toBe('true');
    });

    it('a stored user is let in at once, even while the read keeps failing', async () => {
      await AsyncStorage.setItem(FLAG('u1'), 'true');
      mockProfileRead.mockResolvedValue({ data: null, error: { message: 'offline' } });
      expect((await hook('u1')).current).toBe(false);
    });

    it("another user's flag does not count", async () => {
      await AsyncStorage.setItem(FLAG('someone-else'), 'true');
      mockProfileRead.mockReturnValue(new Promise(() => {}));
      expect((await hook('u1')).current).toBe('loading');
    });

    it('the background re-check still wins: no username after all sends them to setup and clears the flag', async () => {
      await AsyncStorage.setItem(FLAG('u1'), 'true');
      let answer!: (value: unknown) => void;
      mockProfileRead.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const result = await hook('u1');
      expect(result.current).toBe(false);

      await act(async () => answer({ data: { username: null }, error: null }));
      expect(result.current).toBe(true);
      expect(await AsyncStorage.getItem(FLAG('u1'))).toBeNull();
    });

    it('a no-username answer from the server is not overridden by a slower flag read', async () => {
      mockProfileRead.mockResolvedValue({ data: { username: null }, error: null });
      const result = await hook('u1');
      expect(result.current).toBe(true);
    });

    it('saving the username in setup stores the flag', async () => {
      mockProfileRead.mockResolvedValue({ data: { username: null }, error: null });
      await hook('u1');
      await act(async () => markProfileSetupDone());
      expect(await AsyncStorage.getItem(FLAG('u1'))).toBe('true');
    });
  });

  describe('a failed read', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('stays loading and retries until a read succeeds', async () => {
      mockProfileRead
        .mockResolvedValueOnce({ data: null, error: { message: 'offline' } })
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValueOnce({ data: { username: null }, error: null });

      const result = await hook('u1');
      expect(result.current).toBe('loading');
      expect(mockProfileRead).toHaveBeenCalledTimes(1);

      await act(async () => jest.runOnlyPendingTimers());
      expect(result.current).toBe('loading');
      expect(mockProfileRead).toHaveBeenCalledTimes(2);

      await act(async () => jest.runOnlyPendingTimers());
      expect(mockProfileRead).toHaveBeenCalledTimes(3);
      expect(result.current).toBe(true);
    });

    it('stops retrying once unmounted', async () => {
      mockProfileRead.mockResolvedValue({ data: null, error: { message: 'offline' } });
      const { unmount } = await renderHook(() => useNeedsProfileSetup('u1'));
      await act(async () => {});
      await unmount();
      await act(async () => jest.runAllTimers());
      expect(mockProfileRead).toHaveBeenCalledTimes(1);
    });
  });
});

describe('saveProfileSetup', () => {
  it('saves the username and a typed full name, then lets the user in', async () => {
    mockProfileRead.mockResolvedValue({ data: { username: null }, error: null });
    const { result } = await renderHook(() => useNeedsProfileSetup('u1'));
    await act(async () => {});
    expect(result.current).toBe(true);

    await act(async () => {
      await expect(saveProfileSetup('u1', 'new_player', ' Dimitris Malas ')).resolves.toBeNull();
    });
    expect(mockProfileUpdate).toHaveBeenCalledWith({ username: 'new_player', full_name: 'Dimitris Malas' }, 'u1');
    expect(result.current).toBe(false);
  });

  it('a blank full name keeps the name Apple or Google gave', async () => {
    await saveProfileSetup('u1', 'new_player', '  ');
    expect(mockProfileUpdate).toHaveBeenCalledWith({ username: 'new_player' }, 'u1');
  });

  it('a username taken since the check is reported, not thrown', async () => {
    mockProfileUpdate.mockResolvedValue({ error: { code: '23505', message: 'duplicate key' } });
    await expect(saveProfileSetup('u1', 'taken', '')).resolves.toBe('"taken" is already taken.');
  });

  it('any other error is reported', async () => {
    mockProfileUpdate.mockResolvedValue({ error: { code: '42501', message: 'permission denied' } });
    await expect(saveProfileSetup('u1', 'x_y_z', '')).resolves.toBe('permission denied');
  });
});

// N4b-1a: the app's own lines here follow the phone's language; Apple's and
// Google's own messages (and Supabase's) are shown as they come.
describe('on a Greek phone', () => {
  beforeEach(() => i18n.changeLanguage('el'));
  afterEach(() => i18n.changeLanguage('en'));

  it('a missing Apple token or code', async () => {
    signInAsync.mockResolvedValue({ identityToken: null, fullName: null });
    await expect(signInWithApple()).rejects.toThrow('Η Apple δεν έστειλε στοιχεία σύνδεσης. Δοκίμασε ξανά.');
    signInAsync.mockResolvedValue({ authorizationCode: null });
    await expect(getAppleDeletionCode()).rejects.toThrow('Η Apple δεν έστειλε κωδικό επιβεβαίωσης. Δοκίμασε ξανά.');
  });

  it('Google sign-in that did not finish', () => {
    expect(parseOAuthRedirect('futtyapp://auth/callback')).toEqual({
      error: 'Η σύνδεση με Google δεν ολοκληρώθηκε. Δοκίμασε ξανά.',
    });
    // Google's own words stay as they come.
    expect(parseOAuthRedirect('futtyapp://auth/callback#error_description=Denied+by+user')).toEqual({
      error: 'Denied by user',
    });
  });

  it('a username taken since the check', async () => {
    mockProfileUpdate.mockResolvedValue({ error: { code: '23505', message: 'duplicate key' } });
    await expect(saveProfileSetup('u1', 'taken', '')).resolves.toBe('Το «taken» χρησιμοποιείται ήδη.');
  });
});
