// Decided by Panos, 2 December: development never touches production. A
// laptop's .env had production's values, so the development build read (and
// could change) real data. A development build or Expo Go (__DEV__) now stops
// before any Supabase client exists if it is pointed at production or given a
// live Stripe key. Store builds (__DEV__ false) are unaffected.
import { assertDevAppTarget, PRODUCTION_PROJECT_REF, STAGING_SUPABASE_URL } from '@/lib/e2e-guard';

jest.mock('@/lib/auth-storage', () => ({ authStorage: undefined }));

const PROD_URL = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;

describe('assertDevAppTarget', () => {
  it('lets development use staging with a test key', () => {
    expect(() => assertDevAppTarget(true, STAGING_SUPABASE_URL, 'pk_test_abc')).not.toThrow();
    expect(() => assertDevAppTarget(true, STAGING_SUPABASE_URL, undefined)).not.toThrow();
  });

  it.each([PROD_URL, PROD_URL.toUpperCase(), `${PROD_URL}/`])('refuses production in development: %s', (url) => {
    expect(() => assertDevAppTarget(true, url, 'pk_test_abc')).toThrow(/PRODUCTION/);
    expect(() => assertDevAppTarget(true, url, 'pk_test_abc')).toThrow(/\.env\.local/);
  });

  it('refuses a live Stripe key in development, without printing it', () => {
    expect(() => assertDevAppTarget(true, STAGING_SUPABASE_URL, 'pk_live_secretvalue')).toThrow(/LIVE/);
    expect(() => assertDevAppTarget(true, STAGING_SUPABASE_URL, 'pk_live_secretvalue')).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('secretvalue') }),
    );
  });

  it('does nothing in a store build (__DEV__ false)', () => {
    expect(() => assertDevAppTarget(false, PROD_URL, 'pk_live_abc')).not.toThrow();
  });
});

describe('lib/supabase.ts: development never talks to production', () => {
  const saved = { ...process.env };
  const savedDev = (global as { __DEV__?: boolean }).__DEV__;
  afterEach(() => {
    process.env = { ...saved };
    (global as { __DEV__?: boolean }).__DEV__ = savedDev;
    jest.resetModules();
  });

  const createClient = jest.fn(() => ({ auth: { startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn() } }));
  const load = () =>
    jest.isolateModules(() => {
      jest.doMock('@supabase/supabase-js', () => ({ createClient }));
      require('@/lib/supabase');
    });

  function env(url: string, pk: string, dev: boolean) {
    (global as { __DEV__?: boolean }).__DEV__ = dev;
    process.env.EXPO_PUBLIC_SUPABASE_URL = url;
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_abc123';
    process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY = pk;
    delete process.env.EXPO_PUBLIC_BETA;
    delete process.env.EXPO_PUBLIC_E2E;
  }

  beforeEach(() => createClient.mockClear());

  it('stops before any client exists when development points at production', () => {
    env(PROD_URL, 'pk_test_abc', true);
    expect(load).toThrow(/PRODUCTION/);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('starts on staging in development', () => {
    env(STAGING_SUPABASE_URL, 'pk_test_abc', true);
    expect(load).not.toThrow();
    expect(createClient).toHaveBeenCalledTimes(1);
  });

  it('a store build on production starts as before', () => {
    env(PROD_URL, 'pk_live_abc', false);
    expect(load).not.toThrow();
    expect(createClient).toHaveBeenCalledTimes(1);
  });
});
