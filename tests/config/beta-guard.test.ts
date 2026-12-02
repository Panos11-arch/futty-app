// The TestFlight beta's safety catch: a beta build (EXPO_PUBLIC_BETA=1, set
// only by eas.json's beta profile) talks to STAGING with a Stripe TEST key,
// or stops before any Supabase client exists, even if an Expo environment
// overrode the profile's values. Other builds are unaffected.
import { assertBetaAppTarget, PRODUCTION_PROJECT_REF, STAGING_SUPABASE_URL } from '@/lib/e2e-guard';

// The SQLite session store is native; only the client's construction matters here.
jest.mock('@/lib/auth-storage', () => ({ authStorage: undefined }));

const PROD_URL = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const OTHER_URL = 'https://someotherproject.supabase.co';

describe('assertBetaAppTarget', () => {
  it('passes staging with a Stripe test key', () => {
    expect(() => assertBetaAppTarget('1', STAGING_SUPABASE_URL, 'pk_test_abc')).not.toThrow();
    expect(() => assertBetaAppTarget('1', `${STAGING_SUPABASE_URL}/`, ' pk_test_abc ')).not.toThrow();
    expect(() => assertBetaAppTarget('1', STAGING_SUPABASE_URL.toUpperCase(), 'pk_test_abc')).not.toThrow();
  });

  it("refuses production's Supabase project", () => {
    expect(() => assertBetaAppTarget('1', PROD_URL, 'pk_test_abc')).toThrow(/staging/i);
  });

  it("refuses any project that isn't staging's, or none", () => {
    expect(() => assertBetaAppTarget('1', OTHER_URL, 'pk_test_abc')).toThrow(/staging/i);
    expect(() => assertBetaAppTarget('1', undefined, 'pk_test_abc')).toThrow(/staging/i);
    expect(() => assertBetaAppTarget('1', `${STAGING_SUPABASE_URL}.evil.example`, 'pk_test_abc')).toThrow(/staging/i);
  });

  it("refuses a live Stripe key, or any key that isn't pk_test", () => {
    expect(() => assertBetaAppTarget('1', STAGING_SUPABASE_URL, 'pk_live_abc')).toThrow(/pk_test/);
    expect(() => assertBetaAppTarget('1', STAGING_SUPABASE_URL, 'sk_test_abc')).toThrow(/pk_test/);
    expect(() => assertBetaAppTarget('1', STAGING_SUPABASE_URL, undefined)).toThrow(/pk_test/);
    expect(() => assertBetaAppTarget('1', STAGING_SUPABASE_URL, '')).toThrow(/pk_test/);
  });

  it('never prints the key it refused', () => {
    expect(() => assertBetaAppTarget('1', STAGING_SUPABASE_URL, 'pk_live_secretvalue')).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('secretvalue') }),
    );
  });

  it.each([undefined, '0', '', 'true'])('does nothing without the flag (%p)', (flag) => {
    expect(() => assertBetaAppTarget(flag, PROD_URL, 'pk_live_abc')).not.toThrow();
  });
});

describe('lib/supabase.ts: a beta build (EXPO_PUBLIC_BETA=1) never talks to production', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    jest.resetModules();
  });

  const createClient = jest.fn(() => ({ auth: { startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn() } }));
  const load = () =>
    jest.isolateModules(() => {
      jest.doMock('@supabase/supabase-js', () => ({ createClient }));
      require('@/lib/supabase');
    });
  function env(vars: Record<string, string | undefined>) {
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_abc123';
    for (const [k, v] of Object.entries(vars)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  beforeEach(() => createClient.mockClear());

  it('refuses production, before any client exists', () => {
    env({ EXPO_PUBLIC_BETA: '1', EXPO_PUBLIC_E2E: undefined, EXPO_PUBLIC_SUPABASE_URL: PROD_URL, EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_abc' });
    expect(load).toThrow(/staging/i);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('refuses a pk_live key, before any client exists', () => {
    env({ EXPO_PUBLIC_BETA: '1', EXPO_PUBLIC_E2E: undefined, EXPO_PUBLIC_SUPABASE_URL: STAGING_SUPABASE_URL, EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_live_abc' });
    expect(load).toThrow(/pk_test/);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('starts with staging and pk_test', () => {
    env({ EXPO_PUBLIC_BETA: '1', EXPO_PUBLIC_E2E: undefined, EXPO_PUBLIC_SUPABASE_URL: STAGING_SUPABASE_URL, EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_abc' });
    expect(load).not.toThrow();
    expect(createClient).toHaveBeenCalledTimes(1);
  });

  it('a store build that is neither beta nor e2e is unaffected (production stays production)', () => {
    const dev = (global as { __DEV__?: boolean }).__DEV__;
    (global as { __DEV__?: boolean }).__DEV__ = false;
    try {
      env({ EXPO_PUBLIC_BETA: undefined, EXPO_PUBLIC_E2E: undefined, EXPO_PUBLIC_SUPABASE_URL: PROD_URL, EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_live_abc' });
      expect(load).not.toThrow();
      expect(createClient).toHaveBeenCalledTimes(1);
    } finally {
      (global as { __DEV__?: boolean }).__DEV__ = dev;
    }
  });

  it('the e2e guard still works as before', () => {
    env({ EXPO_PUBLIC_BETA: undefined, EXPO_PUBLIC_E2E: '1', EXPO_PUBLIC_SUPABASE_URL: PROD_URL, EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_abc' });
    expect(load).toThrow(/production/i);
  });
});
