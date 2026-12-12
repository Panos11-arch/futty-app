import { isAuthApiError, isAuthRetryableFetchError, isAuthSessionMissingError } from '@supabase/supabase-js';

/**
 * Bug hunt 11–12 December, bug 1: when the session can't be refreshed the
 * app must tell two cases apart.
 *  - 'offline': no connection (AuthRetryableFetchError, or a fetch that
 *    failed). The player stays signed in and the refresh is tried again.
 *  - 'expired': Supabase rejected the session (an invalid or expired refresh
 *    token). The app signs out cleanly and says the session expired.
 * Anything we can't place is treated as 'offline': never sign a player out
 * on a guess.
 */
export type SessionHealth = 'ok' | 'offline' | 'expired';

/** Supabase's codes for a refresh token or session it will never accept again. */
const REJECTED_CODES = new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_expired',
  'session_not_found',
  'bad_jwt',
  'user_not_found',
]);

/** What a fetch that never reached the server says, on native and on web. */
const NETWORK_FAILURE = /network request failed|failed to fetch|fetch failed|network ?error|load failed/i;

export function classifySessionError(error: unknown): Exclude<SessionHealth, 'ok'> {
  if (isAuthRetryableFetchError(error)) return 'offline';
  if (isAuthSessionMissingError(error)) return 'expired';
  if (isAuthApiError(error)) {
    if (error.code && REJECTED_CODES.has(error.code)) return 'expired';
    // 400, 401 and 403 from /token: the refresh token itself was refused.
    if (error.status === 400 || error.status === 401 || error.status === 403) return 'expired';
    return 'offline';
  }
  if (error instanceof Error && NETWORK_FAILURE.test(error.message)) return 'offline';
  return 'offline';
}

/** Refresh a little before the access token runs out, as supabase-js does. */
export const REFRESH_MARGIN_MS = 60_000;

type AuthLike = {
  getSession: () => Promise<{
    data: { session: { expires_at?: number } | null };
    error?: unknown;
  }>;
  refreshSession: () => Promise<{ error?: unknown }>;
};

/**
 * Reads the stored session and refreshes it when it is about to run out.
 * 'none' when nobody is signed in. supabase-js may keep a session whose
 * refresh just failed (its access token still looked valid); a stale one
 * like that is refreshed here so a refused refresh token always shows up.
 */
export async function checkSessionHealth(
  auth: AuthLike,
  now: () => number = Date.now,
): Promise<SessionHealth | 'none'> {
  let result;
  try {
    result = await auth.getSession();
  } catch (error) {
    return classifySessionError(error);
  }
  if (result.error) return classifySessionError(result.error);
  const session = result.data.session;
  if (!session) return 'none';

  const expiresAt = (session.expires_at ?? Infinity) * 1000;
  if (expiresAt - now() > REFRESH_MARGIN_MS) return 'ok';

  try {
    const { error } = await auth.refreshSession();
    return error ? classifySessionError(error) : 'ok';
  } catch (error) {
    return classifySessionError(error);
  }
}

/** While offline the refresh is tried again this often, by itself. */
export const OFFLINE_RETRY_MS = 15_000;
