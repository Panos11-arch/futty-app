import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError } from '@supabase/supabase-js';

import { checkSessionHealth, classifySessionError, REFRESH_MARGIN_MS } from '@/lib/session-health';

// Bug hunt 11–12 December, bug 1: no connection keeps the player signed in;
// a session Supabase rejects signs them out.
describe('classifySessionError', () => {
  it('no connection: AuthRetryableFetchError', () => {
    expect(classifySessionError(new AuthRetryableFetchError('Failed to fetch', 0))).toBe('offline');
  });

  it('no connection: a fetch that failed', () => {
    expect(classifySessionError(new TypeError('Network request failed'))).toBe('offline');
  });

  it('a server error (5xx comes back retryable) keeps the player signed in', () => {
    expect(classifySessionError(new AuthRetryableFetchError('{}', 503))).toBe('offline');
  });

  it('an invalid refresh token is a rejected session', () => {
    expect(
      classifySessionError(new AuthApiError('Invalid Refresh Token: Refresh Token Not Found', 400, 'refresh_token_not_found')),
    ).toBe('expired');
  });

  it('an already used refresh token is a rejected session', () => {
    expect(classifySessionError(new AuthApiError('Already used', 400, 'refresh_token_already_used'))).toBe('expired');
  });

  it('an expired session is a rejected session', () => {
    expect(classifySessionError(new AuthApiError('Session expired', 403, 'session_expired'))).toBe('expired');
  });

  it('no session left is a rejected session', () => {
    expect(classifySessionError(new AuthSessionMissingError())).toBe('expired');
  });

  it('a 429 from Supabase is not a reason to sign out', () => {
    expect(classifySessionError(new AuthApiError('Too many', 429, 'over_request_rate_limit'))).toBe('offline');
  });

  it('anything unknown never signs the player out', () => {
    expect(classifySessionError(new Error('weird'))).toBe('offline');
    expect(classifySessionError('weird')).toBe('offline');
  });
});

describe('checkSessionHealth', () => {
  const now = 1_000_000_000_000;
  const clock = () => now;
  const fresh = { expires_at: (now + 30 * 60_000) / 1000 };
  const stale = { expires_at: (now + REFRESH_MARGIN_MS / 2) / 1000 };

  function auth(
    session: { expires_at?: number } | null,
    opts: { getError?: unknown; refreshError?: unknown; refreshThrows?: unknown } = {},
  ) {
    const refreshSession = jest.fn(async () => {
      if (opts.refreshThrows) throw opts.refreshThrows;
      return { error: opts.refreshError ?? null };
    });
    return {
      getSession: jest.fn(async () => ({ data: { session }, error: opts.getError ?? null })),
      refreshSession,
    };
  }

  it('nobody signed in', async () => {
    expect(await checkSessionHealth(auth(null), clock)).toBe('none');
  });

  it('a fresh session is fine and is not refreshed', async () => {
    const a = auth(fresh);
    expect(await checkSessionHealth(a, clock)).toBe('ok');
    expect(a.refreshSession).not.toHaveBeenCalled();
  });

  it('a stale session is refreshed', async () => {
    const a = auth(stale);
    expect(await checkSessionHealth(a, clock)).toBe('ok');
    expect(a.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('a refresh that fails with no connection is offline', async () => {
    const a = auth(stale, { refreshError: new AuthRetryableFetchError('Failed to fetch', 0) });
    expect(await checkSessionHealth(a, clock)).toBe('offline');
  });

  it('a refresh Supabase refuses is expired', async () => {
    const a = auth(stale, { refreshError: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found') });
    expect(await checkSessionHealth(a, clock)).toBe('expired');
  });

  it('getSession failing its own refresh is classified the same way', async () => {
    expect(await checkSessionHealth(auth(null, { getError: new AuthRetryableFetchError('x', 0) }), clock)).toBe('offline');
    expect(
      await checkSessionHealth(auth(null, { getError: new AuthApiError('x', 400, 'refresh_token_not_found') }), clock),
    ).toBe('expired');
  });

  it('a thrown network failure is offline', async () => {
    const a = auth(stale, { refreshThrows: new TypeError('Network request failed') });
    expect(await checkSessionHealth(a, clock)).toBe('offline');
  });
});
