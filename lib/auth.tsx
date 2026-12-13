import { isAuthRetryableFetchError, type Session, type User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState, Platform } from 'react-native';

import { EmailTakenError, linkExpiredMessage, linkFailedMessage } from '@/lib/auth-errors';
import { currentLanguage } from '@/lib/i18n';
import { clearHasUsername } from '@/lib/profile-setup-flag';
import { checkSessionHealth, OFFLINE_RETRY_MS } from '@/lib/session-health';
import { supabase } from '@/lib/supabase';

/** Hand-rolled rather than URLSearchParams, whose React Native polyfill has
 *  historically been incomplete. The fragment format is simple enough. */
function parseFragment(fragment: string) {
  const out: Record<string, string> = {};

  for (const pair of fragment.split('&')) {
    if (!pair) continue;
    const separator = pair.indexOf('=');
    const key = separator === -1 ? pair : pair.slice(0, separator);
    const value = separator === -1 ? '' : pair.slice(separator + 1);
    out[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
  }

  return out;
}

export type SignUpParams = {
  email: string;
  password: string;
  username?: string;
  fullName?: string;
  /** YYYY-MM-DD (S12, A1). The server refuses under 14. */
  dateOfBirth?: string;
  /** "+357 99123456", as the country-code picker writes it (spec 13, phone
   *  numbers). The server keeps it unless another account uses it; the
   *  player is then asked again before their first booking. */
  phone?: string;
};

type SignUpResult = {
  /** True when Supabase withheld the session pending email confirmation. */
  needsEmailConfirmation: boolean;
};

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  /** True until the persisted session has been read off disk. */
  initializing: boolean;
  /**
   * True while a password-recovery session is active. The user is technically
   * signed in at that point, so without this the route guards would drop them
   * into the app before they had set a new password.
   */
  isRecovering: boolean;
  /** Set when a native recovery deep link is expired or already used. */
  recoveryError: string | null;
  /** Set when a native sign-up or email-change link is expired, used or fails.
   *  Shown on the sign-in screen with a way to resend. */
  linkError: string | null;
  clearLinkError: () => void;
  /**
   * Bug hunt bug 1: 'offline' while the session can't be refreshed for want
   * of a connection. The player stays signed in; the refresh is tried again
   * by itself (every OFFLINE_RETRY_MS and on the way back to the front).
   */
  connection: 'online' | 'offline';
  /** Counts each return from 'offline' to 'online', for screens that reload then. */
  reconnects: number;
  /** True after Supabase rejected the session and the app signed out:
   *  the sign-in screen says the session expired. */
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  signUp: (params: SignUpParams) => Promise<SignUpResult>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  resendConfirmation: (email: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  isUsernameAvailable: (username: string) => Promise<boolean>;
  beginRecovery: () => void;
  endRecovery: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** The path Google sign-in redirects back to (lib/auth-providers.ts). That
 *  flow reads its own redirect, so the email-link handler below skips it. */
export const OAUTH_CALLBACK_PATH = 'auth/callback';

/** True for futtyapp://auth/callback and the exp://…/--/auth/callback dev form. */
export function isOAuthCallbackUrl(url: string) {
  return new RegExp(`(^|/)${OAUTH_CALLBACK_PATH}$`).test(url.split(/[?#]/)[0]);
}

/** Email-link types that sign the user in (the guards then route them on). */
const SIGN_IN_LINK_TYPES = new Set(['signup', 'email_change']);

export type AuthLink =
  | { kind: 'none' }
  | { kind: 'session'; type: string; accessToken: string; refreshToken: string }
  | { kind: 'error'; code: string | null; description: string; forRecovery: boolean };

/**
 * Reads an emailed Supabase link (implicit flow: tokens in the fragment).
 * Google's auth/callback is not an email link and reads its own redirect, so
 * it is 'none' here. An error on the reset-password path belongs to the
 * reset screen; any other error belongs to the sign-in screen.
 */
export function parseAuthLink(url: string): AuthLink {
  if (isOAuthCallbackUrl(url)) return { kind: 'none' };

  const hashIndex = url.indexOf('#');
  if (hashIndex === -1) return { kind: 'none' };
  const params = parseFragment(url.slice(hashIndex + 1));

  if (params.error_description || params.error) {
    return {
      kind: 'error',
      code: params.error_code || null,
      description: params.error_description || params.error,
      forRecovery: /(^|\/)reset-password$/.test(url.slice(0, hashIndex).split('?')[0]),
    };
  }

  if (!params.access_token || !params.refresh_token || !params.type) return { kind: 'none' };
  return {
    kind: 'session',
    type: params.type,
    accessToken: params.access_token,
    refreshToken: params.refresh_token,
  };
}

type SignInMode = 'sign-in' | 'sign-up';

/** The confirm-email screen's email, handed to sign-in in memory on web so it
 *  never lands in the address bar or browser history. */
let handedOff: string | null = null;

export function handedOffEmail() {
  return handedOff;
}

export function clearHandedOffEmail() {
  handedOff = null;
}

/** The sign-in route in a given mode with the email filled in. Native passes
 *  the email as a route param; web keeps it out of the URL. */
export function signInHref(mode: SignInMode, email?: string) {
  if (Platform.OS === 'web') {
    handedOff = email ?? null;
    return { pathname: '/sign-in' as const, params: { mode } };
  }
  return { pathname: '/sign-in' as const, params: email ? { mode, email } : { mode } };
}

/** Where Supabase should send the user after they click an emailed link. */
export function authRedirectTo(path: string) {
  // A stable callback is required by Supabase's redirect allowlist. Without
  // an explicit scheme, Expo Go can generate an exp:// URL that changes with
  // the current dev server and is rejected by Supabase.
  return Linking.createURL(path, { scheme: 'futtyapp' });
}

/**
 * Writes the caller's own `profiles` row. Upserted rather than inserted so it
 * stays correct alongside the `on auth.users` trigger in supabase/schema.sql —
 * whichever runs second is a no-op instead of a duplicate-key error.
 * The phone isn't written here: the trigger copied it from the sign-up
 * metadata, or left it out when another account uses it (the player is then
 * asked before their first booking), and an upsert would fail on that.
 */
async function ensureProfile(user: User, params: SignUpParams) {
  const { error } = await supabase.from('profiles').upsert(
    {
      id: user.id,
      email: user.email,
      username: params.username?.trim() || null,
      full_name: params.fullName?.trim() || null,
      date_of_birth: params.dateOfBirth || null,
    },
    { onConflict: 'id' }
  );

  if (error) throw error;
}

/** The most sign-out waits for releaseThisPhone, in all. */
export const SIGN_OUT_RELEASE_MS = 3000;

/** Sign-out on a phone (decided by Panos, 30 November): this phone's Expo
 *  push token and iPhone push-to-start token come off the player who
 *  leaves, and the lock screen's next game (and Android's notification) is
 *  cleared at once. Best effort, together, for at most SIGN_OUT_RELEASE_MS:
 *  offline, an error or a hang never stops sign-out. Nothing on web. The
 *  player who signs in next registers the tokens again, as before. */
async function releaseThisPhone(profileId: string) {
  if (Platform.OS === 'web') return;
  const attempt = (run: () => Promise<unknown>) => Promise.resolve().then(run).catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SIGN_OUT_RELEASE_MS);
  });
  // Required here, not imported at the top: only sign-out needs these
  // native modules, and every screen loads this file.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const all = Promise.all([
    attempt(() =>
      (require('@/lib/push-notifications') as typeof import('@/lib/push-notifications')).unregisterPushNotifications(
        profileId,
      ),
    ),
    attempt(() => (require('@/lib/next-game') as typeof import('@/lib/next-game')).unregisterStartToken()),
    attempt(() => (require('@/lib/next-game-sync') as typeof import('@/lib/next-game-sync')).clearNextGame()),
  ]);
  /* eslint-enable @typescript-eslint/no-require-imports */
  await Promise.race([all, timeUp]);
  clearTimeout(timer);
}

/** What a fetch that never reached a server says, on native and on web. */
const NO_CONNECTION = /network request failed|failed to fetch|fetch failed|network ?error|load failed/i;

/** True when a fetch failed for want of a connection: not an abort, and not
 *  an HTTP error (the server answered those). */
export function isNoConnectionError(error: unknown) {
  if (!(error instanceof Error) || error.name === 'AbortError') return false;
  return error instanceof TypeError || NO_CONNECTION.test(error.message);
}

/**
 * Re-check 12 December: screens reload by themselves only on a return from
 * offline, and the session check alone notices offline only at a refresh
 * (about hourly). So every fetch the app makes is watched while signed in:
 * one that fails for want of a connection reports onFailure, and one that
 * gets an answer reports onSuccess. Responses and errors pass through
 * untouched. supabase-js reads the global fetch on each call, so its data,
 * function and storage calls are all seen. Returns the undo.
 */
export function watchFetch(
  handlers: { onFailure: () => void; onSuccess: () => void },
  target: { fetch: typeof fetch } = globalThis,
) {
  const original = target.fetch;
  const watched: typeof fetch = (...args) =>
    original(...args).then(
      (response) => {
        handlers.onSuccess();
        return response;
      },
      (error: unknown) => {
        if (isNoConnectionError(error)) handlers.onFailure();
        throw error;
      },
    );
  target.fetch = watched;
  return () => {
    // Only if nothing has wrapped it since; otherwise leave theirs in place.
    if (target.fetch === watched) target.fetch = original;
  };
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [isRecovering, setIsRecovering] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  const [linkError, setLinkError] = useState<string | null>(null);
  const [connection, setConnection] = useState<'online' | 'offline'>('online');
  const [reconnects, setReconnects] = useState(0);
  const [sessionExpired, setSessionExpired] = useState(false);
  // Set while the player signs out on purpose, so that SIGNED_OUT isn't read
  // as Supabase rejecting the session.
  const signingOut = useRef(false);
  const hadSession = useRef(false);

  // Native companion to `detectSessionInUrl`. Supabase sends emailed links
  // back with tokens in the URL fragment; supabase-js reads those off
  // `window.location` on web, but there is no such URL on native, so exchange
  // them for a session by hand. Lives here — always mounted — rather than in
  // a screen: the screens only render once the route guards let them
  // through, and while the app-lock screen is up (see app/_layout.tsx)
  // nothing under it mounts, so a hook parked in a screen would never see the
  // link.
  //
  // The URL is read with getInitialURL and the 'url' event, not useURL, so it
  // and its tokens live only in this call and are never kept in React state.
  // Nothing here logs a URL or a token.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;

    function handle(url: string | null) {
      if (!active || !url) return;
      const link = parseAuthLink(url);

      if (link.kind === 'error') {
        // Supabase reports expired or already-used links this way.
        if (link.forRecovery) setRecoveryError(link.description);
        else setLinkError(linkExpiredMessage());
        return;
      }
      if (link.kind !== 'session') return;

      const isRecovery = link.type === 'recovery';
      // Only type=recovery is a password reset. Anything else that isn't a
      // sign-in link is ignored rather than guessed at.
      if (!isRecovery && !SIGN_IN_LINK_TYPES.has(link.type)) return;

      // Set before the exchange: the moment a session lands the route guards
      // re-evaluate, and without it they would treat a recovery as a normal
      // sign-in and drop the user straight into the app.
      if (isRecovery) setIsRecovering(true);
      else setLinkError(null);

      supabase.auth
        .setSession({ access_token: link.accessToken, refresh_token: link.refreshToken })
        .then(({ error: sessionError }) => {
          if (!sessionError || !active) return;
          if (isRecovery) setRecoveryError(sessionError.message);
          else setLinkError(linkFailedMessage());
        });
    }

    Linking.getInitialURL().then(handle, () => {});
    const subscription = Linking.addEventListener('url', (event) => handle(event.url));

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      hadSession.current = hadSession.current || !!data.session;
      setInitializing(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);

      // Bug hunt bug 1: supabase-js signs out by itself when the server
      // refuses the refresh token. Say so on sign-in, rather than nothing.
      if (event === 'SIGNED_OUT' && hadSession.current && !signingOut.current) {
        setSessionExpired(true);
      }
      if (event === 'SIGNED_IN') setSessionExpired(false);
      if (event === 'SIGNED_OUT') setConnection('online');
      hadSession.current = !!nextSession;

      // Fired on web, where supabase-js consumes the recovery link itself.
      if (event === 'PASSWORD_RECOVERY') {
        setIsRecovering(true);
      }
      if (event === 'SIGNED_OUT') {
        setIsRecovering(false);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Bug hunt bug 1: while signed in, check the session at launch, each time
  // the app comes back to the front, and again and again while offline. No
  // connection keeps the player signed in; a session Supabase rejects signs
  // out cleanly. (lib/supabase.ts also restarts supabase-js's own refresh
  // timer on the way back to the front, as Supabase's React Native guide does.)
  //
  // Re-check 12 December: a data fetch that fails for want of a connection
  // also says offline (watchFetch above). Then the connection is probed with
  // getUser every OFFLINE_RETRY_MS, or a fetch that gets through ends it at
  // once; either way reconnects counts up and screens reload. That path never
  // signs anyone out: any answer from the server only means the connection
  // is back.
  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (!userId) return;
    let active = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let probe: ReturnType<typeof setTimeout> | null = null;
    // Offline is either the session check's or a failed fetch's; online
    // again only once neither says so.
    const offline = { session: false, fetch: false };
    let wasOffline = false;

    function update() {
      if (!active) return;
      if (offline.session || offline.fetch) {
        wasOffline = true;
        setConnection('offline');
        return;
      }
      setConnection('online');
      if (wasOffline) setReconnects((n) => n + 1);
      wasOffline = false;
    }

    function fetchBack() {
      if (probe) clearTimeout(probe);
      probe = null;
      if (!offline.fetch) return;
      offline.fetch = false;
      update();
    }

    async function probeConnection() {
      probe = null;
      let reached = false;
      try {
        const { error } = await supabase.auth.getUser();
        reached = !error || !isAuthRetryableFetchError(error);
      } catch (error) {
        reached = !isNoConnectionError(error);
      }
      if (!active || !offline.fetch) return;
      if (reached) fetchBack();
      else if (!probe) probe = setTimeout(probeConnection, OFFLINE_RETRY_MS);
    }

    const unwatch = watchFetch({
      onFailure() {
        if (!active) return;
        if (!offline.fetch) {
          offline.fetch = true;
          update();
        }
        if (!probe) probe = setTimeout(probeConnection, OFFLINE_RETRY_MS);
      },
      onSuccess() {
        if (active && offline.fetch) fetchBack();
      },
    });

    async function check() {
      if (retry) clearTimeout(retry);
      retry = null;
      const health = await checkSessionHealth(supabase.auth);
      if (!active) return;
      if (health === 'offline') {
        offline.session = true;
        update();
        retry = setTimeout(check, OFFLINE_RETRY_MS);
      } else if (health === 'ok') {
        offline.session = false;
        update();
      } else if (health === 'expired') {
        offline.session = false;
        offline.fetch = false;
        wasOffline = false;
        setSessionExpired(true);
        setConnection('online');
        // Local only: the server already refused this session.
        signingOut.current = true;
        try {
          await supabase.auth.signOut({ scope: 'local' });
        } catch {
          // Already gone from storage: nothing left to clear.
        } finally {
          signingOut.current = false;
        }
      }
    }

    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => {
      active = false;
      if (retry) clearTimeout(retry);
      if (probe) clearTimeout(probe);
      unwatch();
      sub.remove();
    };
  }, [userId]);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);
  const beginRecovery = useCallback(() => setIsRecovering(true), []);
  const endRecovery = useCallback(() => setIsRecovering(false), []);
  const clearLinkError = useCallback(() => setLinkError(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      initializing,
      isRecovering,
      recoveryError,
      linkError,
      clearLinkError,
      connection,
      reconnects,
      sessionExpired,
      clearSessionExpired,
      beginRecovery,
      endRecovery,

      async signUp(params) {
        const username = params.username?.trim() || undefined;
        const fullName = params.fullName?.trim() || undefined;

        const { data, error } = await supabase.auth.signUp({
          email: params.email,
          password: params.password,
          options: {
            // With confirmation enabled there is no session at sign-up, so the
            // client cannot write these to `profiles` itself. Stashing them in
            // user metadata lets the database trigger copy them across.
            data: {
              username: username ?? null,
              full_name: fullName ?? null,
              date_of_birth: params.dateOfBirth || null,
              phone: params.phone?.trim() || null,
              // N4c-2c: the confirm-email template picks its language from this.
              language: currentLanguage(),
            },
            emailRedirectTo: authRedirectTo('/'),
          },
        });
        if (error) throw error;

        // An email that already has a confirmed account: Supabase answers
        // with a user that has no identities and sends no email.
        if (data.user && !data.session && data.user.identities?.length === 0) {
          throw new EmailTakenError();
        }

        // Only reachable with confirmation disabled, where a session comes back
        // immediately and RLS will accept the write.
        if (data.session && data.user) {
          await ensureProfile(data.user, params);
        }

        return { needsEmailConfirmation: !data.session };
      },

      async signIn(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      },

      async signOut() {
        // The next person on this device must not inherit "has a username" (P13).
        if (session) await clearHasUsername(session.user.id);
        // Nor the last player's pushes. Before signing out: these calls need the session.
        if (session) await releaseThisPhone(session.user.id);
        signingOut.current = true;
        try {
          const { error } = await supabase.auth.signOut();
          if (error) throw error;
        } finally {
          signingOut.current = false;
        }
      },

      async resendConfirmation(email) {
        const { error } = await supabase.auth.resend({
          type: 'signup',
          email,
          options: { emailRedirectTo: authRedirectTo('/') },
        });
        if (error) throw error;
      },

      async requestPasswordReset(email) {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: authRedirectTo('/reset-password'),
        });
        if (error) throw error;
      },

      async updatePassword(password) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
      },

      async isUsernameAvailable(username) {
        const { data, error } = await supabase.rpc('is_username_available', {
          candidate: username,
        });
        if (error) throw error;
        return data === true;
      },
    }),
    [
      session,
      initializing,
      isRecovering,
      recoveryError,
      linkError,
      clearLinkError,
      connection,
      reconnects,
      sessionExpired,
      clearSessionExpired,
      beginRecovery,
      endRecovery,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside an <AuthProvider>.');
  }
  return context;
}
