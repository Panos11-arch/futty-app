// The TestFlight beta (decided by Panos, 1 December): friends test Futty
// through TestFlight before the App Store submission. The "beta" build
// profile runs on STAGING with Stripe test keys only, and never reaches
// production data or real money (docs/beta-testing.md).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PRODUCTION_PROJECT_REF, STAGING_PROJECT_REF, STAGING_SUPABASE_URL } from '@/lib/e2e-guard';

const raw = readFileSync(join(__dirname, '..', '..', 'eas.json'), 'utf8');
const eas = JSON.parse(raw);
const beta = eas.build.beta;

describe('eas.json: the beta profile', () => {
  it('is a store build for TestFlight on the beta channel, with its own build numbers', () => {
    expect(beta).toBeDefined();
    expect(beta.distribution).toBe('store');
    expect(beta.channel).toBe('beta');
    expect(beta.autoIncrement).toBe(true);
    // A store build with no "environment" reads EAS's production environment:
    // the beta reads preview's, as e2e-test does, never production's.
    expect(beta.environment).toBe('preview');
    // Not a simulator build, not an internal one, not a development client.
    expect(beta.ios?.simulator).toBeUndefined();
    expect(beta.developmentClient).toBeUndefined();
    expect(beta.withoutCredentials).toBeUndefined();
  });

  it('points at staging with the same public keys as e2e-test, plus EXPO_PUBLIC_BETA=1 (never EXPO_PUBLIC_E2E)', () => {
    const e2e = eas.build['e2e-test'].env;
    expect(beta.env.EXPO_PUBLIC_SUPABASE_URL).toBe(STAGING_SUPABASE_URL);
    expect(beta.env.EXPO_PUBLIC_SUPABASE_URL).toBe(e2e.EXPO_PUBLIC_SUPABASE_URL);
    expect(beta.env.EXPO_PUBLIC_SUPABASE_ANON_KEY).toBe(e2e.EXPO_PUBLIC_SUPABASE_ANON_KEY);
    expect(beta.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY).toBe(e2e.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY);
    expect(beta.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY.startsWith('pk_test_')).toBe(true);
    expect(beta.env.EXPO_PUBLIC_BETA).toBe('1');
    expect(beta.env.EXPO_PUBLIC_E2E).toBeUndefined();
    expect(Object.keys(beta.env).sort()).toEqual([
      'EXPO_PUBLIC_BETA',
      'EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY',
      'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      'EXPO_PUBLIC_SUPABASE_URL',
    ]);
  });

  it('submits to the same App Store Connect app', () => {
    expect(eas.submit.beta).toEqual({ ios: { ascAppId: '6797282773' } });
    expect(eas.submit.production).toEqual({ ios: { ascAppId: '6797282773' } });
  });
});

describe('eas.json: the other profiles are unchanged', () => {
  it('development, preview and production as before; e2e-test as before', () => {
    expect(Object.keys(eas.build).sort()).toEqual(['beta', 'development', 'e2e-test', 'preview', 'production']);
    expect(eas.build.development).toEqual({ developmentClient: true, distribution: 'internal', channel: 'development' });
    expect(eas.build.preview).toEqual({ distribution: 'internal', env: { EXPO_ROUTER_IMPORT_MODE: 'sync' }, channel: 'preview' });
    expect(eas.build.production).toEqual({ autoIncrement: true, channel: 'production' });
    expect(eas.build['e2e-test'].env.EXPO_PUBLIC_E2E).toBe('1');
    expect(eas.build['e2e-test'].env.EXPO_PUBLIC_BETA).toBeUndefined();
  });

  it('production has no staging project, no Stripe test key, and neither the beta nor the e2e flag', () => {
    const production = JSON.stringify(eas.build.production);
    expect(production).not.toContain(STAGING_PROJECT_REF);
    expect(production).not.toContain('pk_test_');
    expect(production).not.toContain('EXPO_PUBLIC_BETA');
    expect(production).not.toContain('EXPO_PUBLIC_E2E');
  });

  it('only beta sets EXPO_PUBLIC_BETA', () => {
    for (const [name, profile] of Object.entries(eas.build as Record<string, { env?: Record<string, string> }>)) {
      if (name !== 'beta') expect(profile.env?.EXPO_PUBLIC_BETA).toBeUndefined();
    }
  });
});

describe('eas.json: no production project or secret key anywhere', () => {
  it("never production's project ref", () => {
    expect(raw).not.toContain(PRODUCTION_PROJECT_REF);
  });

  it('never a live Stripe key or any secret (sk_) or restricted (rk_) key', () => {
    expect(raw).not.toMatch(/pk_live_/);
    expect(raw).not.toMatch(/\bsk_/);
    expect(raw).not.toMatch(/\brk_/);
  });
});
