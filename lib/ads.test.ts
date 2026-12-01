import { renderHook, waitFor } from '@testing-library/react-native';

import {
  AD_REQUEST_OPTIONS,
  AD_SETTINGS_TTL_MS,
  BANNER_IDS,
  REWARDED_IDS,
  adsReady,
  rewardedUnitId,
  adsSupported,
  bannerUnitId,
  getAdSettings,
  isLiveAdsBuild,
  prepareAds,
  resetAdsForTesting,
  useAdsLive,
  useAdsReady,
} from './ads';

const mockGather = jest.fn();
const mockInfo = jest.fn();
const mockInitialize = jest.fn();
const mockSetConfig = jest.fn();
const mockRpc = jest.fn();
const mockSession = jest.fn();

jest.mock('react-native-google-mobile-ads', () => ({
  __esModule: true,
  default: () => ({
    initialize: () => mockInitialize(),
    setRequestConfiguration: (c: unknown) => mockSetConfig(c),
  }),
  AdsConsent: {
    gatherConsent: (o: unknown) => mockGather(o),
    getConsentInfo: () => mockInfo(),
  },
  TestIds: { ADAPTIVE_BANNER: 'google-test-adaptive-banner', REWARDED: 'google-test-rewarded' },
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    auth: { getSession: () => mockSession() },
  },
}));

const signedIn = (id: string) => mockSession.mockResolvedValue({ data: { session: { user: { id } } } });

beforeEach(() => {
  jest.clearAllMocks();
  resetAdsForTesting();
  mockGather.mockResolvedValue({ canRequestAds: true });
  mockInfo.mockResolvedValue({ canRequestAds: true });
  mockInitialize.mockResolvedValue([]);
  mockSetConfig.mockResolvedValue(undefined);
  signedIn('me');
  mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: true, under_age: false }, error: null });
});

describe('prepareAds', () => {
  it("asks Google's consent form first (shown only where it's needed, e.g. the EU), then starts the SDK", async () => {
    expect(await prepareAds({ underAge: false })).toEqual({ canRequestAds: true });
    expect(mockGather).toHaveBeenCalledTimes(1);
    expect(mockInitialize).toHaveBeenCalledTimes(1);
    expect(mockGather.mock.invocationCallOrder[0]).toBeLessThan(mockInitialize.mock.invocationCallOrder[0]);
  });

  it('no consent: the SDK is not started and no ad may be requested', async () => {
    mockInfo.mockResolvedValue({ canRequestAds: false });
    expect(await prepareAds({ underAge: false })).toEqual({ canRequestAds: false });
    expect(mockInitialize).not.toHaveBeenCalled();
  });

  it('the consent form failing (offline): still uses any consent already given, as Google advises', async () => {
    mockGather.mockRejectedValue(new Error('offline'));
    expect(await prepareAds({ underAge: false })).toEqual({ canRequestAds: true });
    expect(mockInitialize).toHaveBeenCalled();
  });

  it('the SDK failing to start: no ads, never a crash', async () => {
    mockInitialize.mockRejectedValue(new Error('boom'));
    expect(await prepareAds({ underAge: false })).toEqual({ canRequestAds: false });
  });

  it("under 18: AdMob's under-age setting on every request and on the consent form, before anything loads", async () => {
    await prepareAds({ underAge: true });
    expect(mockSetConfig).toHaveBeenCalledWith({ tagForUnderAgeOfConsent: true });
    expect(mockGather).toHaveBeenCalledWith({ tagForUnderAgeOfConsent: true });
    expect(mockSetConfig.mock.invocationCallOrder[0]).toBeLessThan(mockGather.mock.invocationCallOrder[0]);
    expect(mockSetConfig.mock.invocationCallOrder[0]).toBeLessThan(mockInitialize.mock.invocationCallOrder[0]);
  });

  it('adults: the under-age setting is switched off explicitly (a minor may have used the phone before)', async () => {
    await prepareAds({ underAge: false });
    expect(mockSetConfig).toHaveBeenCalledWith({ tagForUnderAgeOfConsent: false });
    expect(mockGather).toHaveBeenCalledWith({ tagForUnderAgeOfConsent: false });
  });

  it('the under-age setting failing to apply: no ads at all, never an untagged minor', async () => {
    mockSetConfig.mockRejectedValue(new Error('native'));
    expect(await prepareAds({ underAge: true })).toEqual({ canRequestAds: false });
    expect(mockInitialize).not.toHaveBeenCalled();
  });

  it('every ad request is non-personalised, for every age (so no App Tracking Transparency prompt is needed)', () => {
    expect(AD_REQUEST_OPTIONS).toEqual({ requestNonPersonalizedAdsOnly: true });
  });
});

describe('getAdSettings (my_ad_settings, from the server)', () => {
  it('reads the signed-in player’s settings, sending nothing', async () => {
    expect(await getAdSettings()).toEqual({ adsLive: true, adsAllowed: true, underAge: false });
    expect(mockRpc).toHaveBeenCalledWith('my_ad_settings');
  });

  it('Premium Plus: ads not allowed', async () => {
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: false, under_age: false }, error: null });
    expect(await getAdSettings()).toEqual({ adsLive: true, adsAllowed: false, underAge: false });
  });

  it('a minor: under age', async () => {
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: true, under_age: true }, error: null });
    expect(await getAdSettings()).toEqual({ adsLive: true, adsAllowed: true, underAge: true });
  });

  it('an answer without under_age counts as under age; without ads_allowed, as no ads', async () => {
    mockRpc.mockResolvedValue({ data: {}, error: null });
    expect(await getAdSettings()).toEqual({ adsLive: false, adsAllowed: false, underAge: true });
  });

  it('signed out: null, and the server is not asked', async () => {
    mockSession.mockResolvedValue({ data: { session: null } });
    expect(await getAdSettings()).toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('a server error or a throw: null (no ads), never a crash', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await getAdSettings()).toBeNull();
    mockRpc.mockRejectedValue(new Error('offline'));
    expect(await getAdSettings()).toBeNull();
    mockSession.mockRejectedValue(new Error('storage'));
    expect(await getAdSettings()).toBeNull();
  });

  it('asks once per player for a minute (many banners on one screen), then again', async () => {
    await Promise.all([getAdSettings(1_000), getAdSettings(1_000), getAdSettings(1_000)]);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    await getAdSettings(1_000 + AD_SETTINGS_TTL_MS - 1);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: false, under_age: false }, error: null });
    expect(await getAdSettings(1_000 + AD_SETTINGS_TTL_MS)).toEqual({ adsLive: true, adsAllowed: false, underAge: false });
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(AD_SETTINGS_TTL_MS).toBe(60_000);
  });

  it('another player signing in on the same phone is asked about straight away', async () => {
    await getAdSettings(1_000);
    signedIn('someone-else');
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: true, under_age: true }, error: null });
    expect(await getAdSettings(1_001)).toEqual({ adsLive: true, adsAllowed: true, underAge: true });
    expect(mockRpc).toHaveBeenCalledTimes(2);
  });

  it('a failed read is not remembered', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    expect(await getAdSettings(1_000)).toBeNull();
    expect(await getAdSettings(1_001)).toEqual({ adsLive: true, adsAllowed: true, underAge: false });
  });
});

describe('banner IDs', () => {
  it('development, preview and test builds: Google’s test banner, so we never click our own ads', () => {
    expect(bannerUnitId('ios', false)).toBe('google-test-adaptive-banner');
    expect(bannerUnitId('android', false)).toBe('google-test-adaptive-banner');
  });

  it('production builds: Futty’s real banner for each platform', () => {
    expect(bannerUnitId('ios', true)).toBe('ca-app-pub-2436288039660225/6579627774');
    expect(bannerUnitId('android', true)).toBe('ca-app-pub-2436288039660225/3376034886');
    expect(BANNER_IDS).toEqual({
      ios: 'ca-app-pub-2436288039660225/6579627774',
      android: 'ca-app-pub-2436288039660225/3376034886',
    });
  });

  it('only a release build on the production channel is live', () => {
    expect(isLiveAdsBuild({ dev: false, channel: 'production' })).toBe(true);
    expect(isLiveAdsBuild({ dev: true, channel: 'production' })).toBe(false);
    expect(isLiveAdsBuild({ dev: false, channel: 'preview' })).toBe(false);
    expect(isLiveAdsBuild({ dev: false, channel: 'development' })).toBe(false);
    expect(isLiveAdsBuild({ dev: false, channel: null })).toBe(false);
  });

  // TestFlight beta (1 December): a beta build runs on staging, so it only
  // ever shows Google's test units, if ads are ever switched on.
  it('a beta build is never live: its own channel, or even a production channel with the beta flag', () => {
    expect(isLiveAdsBuild({ dev: false, channel: 'beta' })).toBe(false);
    expect(isLiveAdsBuild({ dev: false, channel: 'beta', beta: '1' })).toBe(false);
    expect(isLiveAdsBuild({ dev: false, channel: 'production', beta: '1' })).toBe(false);
    expect(isLiveAdsBuild({ dev: false, channel: 'production', beta: undefined })).toBe(true);
    for (const os of ['ios', 'android']) {
      expect(bannerUnitId(os, isLiveAdsBuild({ dev: false, channel: 'beta', beta: '1' }))).toBe('google-test-adaptive-banner');
      expect(rewardedUnitId(os, isLiveAdsBuild({ dev: false, channel: 'beta', beta: '1' }))).toBe('google-test-rewarded');
    }
  });
});

describe('adsSupported', () => {
  it('iPhone and Android only, never in the e2e build (Maestro journeys stay steady)', () => {
    expect(adsSupported({ os: 'ios', e2e: undefined })).toBe(true);
    expect(adsSupported({ os: 'android', e2e: undefined })).toBe(true);
    expect(adsSupported({ os: 'web', e2e: undefined })).toBe(false);
    expect(adsSupported({ os: 'ios', e2e: '1' })).toBe(false);
  });
});

describe('useAdsReady', () => {
  it('Basic or Premium with consent: ready, and the SDK is prepared once for every banner', async () => {
    const a = await renderHook(() => useAdsReady());
    const b = await renderHook(() => useAdsReady());
    await waitFor(() => expect(a.result.current).toBe(true));
    await waitFor(() => expect(b.result.current).toBe(true));
    expect(mockGather).toHaveBeenCalledTimes(1);
    expect(mockInitialize).toHaveBeenCalledTimes(1);
  });

  it('Premium Plus: never ready, and the SDK is never started', async () => {
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: false, under_age: false }, error: null });
    const { result } = await renderHook(() => useAdsReady());
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    await Promise.resolve();
    expect(result.current).toBe(false);
    expect(mockGather).not.toHaveBeenCalled();
    expect(mockInitialize).not.toHaveBeenCalled();
  });

  it('a minor: ready only with the under-age setting on', async () => {
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: true, under_age: true }, error: null });
    const { result } = await renderHook(() => useAdsReady());
    await waitFor(() => expect(result.current).toBe(true));
    expect(mockSetConfig).toHaveBeenCalledWith({ tagForUnderAgeOfConsent: true });
  });

  it('an adult then a minor on the same phone: the setting follows the player', async () => {
    const first = await renderHook(() => useAdsReady());
    await waitFor(() => expect(first.result.current).toBe(true));
    await first.unmount();
    signedIn('minor');
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: true, under_age: true }, error: null });
    const second = await renderHook(() => useAdsReady());
    await waitFor(() => expect(second.result.current).toBe(true));
    expect(mockSetConfig).toHaveBeenLastCalledWith({ tagForUnderAgeOfConsent: true });
  });

  it('no consent or signed out: not ready', async () => {
    mockInfo.mockResolvedValue({ canRequestAds: false });
    const noConsent = await renderHook(() => useAdsReady());
    await waitFor(() => expect(mockInfo).toHaveBeenCalled());
    expect(noConsent.result.current).toBe(false);

    resetAdsForTesting();
    mockSession.mockResolvedValue({ data: { session: null } });
    const signedOut = await renderHook(() => useAdsReady());
    await waitFor(() => expect(mockSession).toHaveBeenCalled());
    expect(signedOut.result.current).toBe(false);
  });
});

describe('reward video IDs (G4b)', () => {
  it("development, preview and test builds: Google's test rewarded unit", () => {
    expect(rewardedUnitId('ios', false)).toBe('google-test-rewarded');
    expect(rewardedUnitId('android', false)).toBe('google-test-rewarded');
  });

  it("production builds: Futty's real rewarded unit for each platform", () => {
    expect(REWARDED_IDS).toEqual({
      ios: 'ca-app-pub-2436288039660225/9666462714',
      android: 'ca-app-pub-2436288039660225/4246935875',
    });
    expect(rewardedUnitId('ios', true)).toBe('ca-app-pub-2436288039660225/9666462714');
    expect(rewardedUnitId('android', true)).toBe('ca-app-pub-2436288039660225/4246935875');
  });

  it('the real rewarded unit only in a release build on the production channel', () => {
    const unit = (os: string, build: { dev: boolean; channel: string | null }) => rewardedUnitId(os, isLiveAdsBuild(build));
    for (const os of ['ios', 'android']) {
      expect(unit(os, { dev: true, channel: 'production' })).toBe('google-test-rewarded');
      expect(unit(os, { dev: false, channel: 'preview' })).toBe('google-test-rewarded');
      expect(unit(os, { dev: false, channel: 'development' })).toBe('google-test-rewarded');
      expect(unit(os, { dev: false, channel: null })).toBe('google-test-rewarded');
    }
    expect(unit('ios', { dev: false, channel: 'production' })).toBe('ca-app-pub-2436288039660225/9666462714');
    expect(unit('android', { dev: false, channel: 'production' })).toBe('ca-app-pub-2436288039660225/4246935875');
  });

  it('the e2e build: no ads at all, so no reward video either', () => {
    expect(adsSupported({ os: 'ios', e2e: '1' })).toBe(false);
    expect(adsSupported({ os: 'android', e2e: '1' })).toBe(false);
  });

  it('production with no units: no video is offered', () => {
    expect(rewardedUnitId('ios', true, null)).toBeNull();
    expect(rewardedUnitId('android', true, null)).toBeNull();
  });
});

describe('adsReady (banners and the reward video)', () => {
  it('Basic with consent: ready', async () => {
    signedIn('u1');
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: true, under_age: false }, error: null });
    await expect(adsReady()).resolves.toBe(true);
  });

  it('Premium Plus: never, and the SDK is never started', async () => {
    signedIn('u1');
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: false, under_age: false }, error: null });
    await expect(adsReady()).resolves.toBe(false);
    expect(mockInitialize).not.toHaveBeenCalled();
  });

  it('a minor: only with the under-age setting on', async () => {
    signedIn('u2');
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: true, under_age: true }, error: null });
    await expect(adsReady()).resolves.toBe(true);
    expect(mockSetConfig).toHaveBeenCalledWith({ tagForUnderAgeOfConsent: true });
  });
});

// One switch for ads (app_rules.ads_live, decided by Panos on 1 December):
// off until AdMob approves Futty. The server says so; the app never decides.
describe('ads switched off (ads_live false)', () => {
  const off = { data: { ads_live: false, ads_allowed: false, under_age: false }, error: null };

  it('getAdSettings says so', async () => {
    mockRpc.mockResolvedValue(off);
    expect(await getAdSettings()).toEqual({ adsLive: false, adsAllowed: false, underAge: false });
  });

  it('no ad is ever requested: the SDK and the consent form are never started', async () => {
    mockRpc.mockResolvedValue(off);
    await expect(adsReady()).resolves.toBe(false);
    const { result } = await renderHook(() => useAdsReady());
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    await Promise.resolve();
    expect(result.current).toBe(false);
    expect(mockSetConfig).not.toHaveBeenCalled();
    expect(mockGather).not.toHaveBeenCalled();
    expect(mockInitialize).not.toHaveBeenCalled();
  });

  it('only a clear true is on', async () => {
    mockRpc.mockResolvedValue({ data: { ads_live: 'yes', ads_allowed: true, under_age: false }, error: null });
    expect((await getAdSettings())?.adsLive).toBe(false);
  });
});

describe('useAdsLive (the Watch card and the Premium Plus offer)', () => {
  it('on: true, from the same cached read as the banners', async () => {
    const { result } = await renderHook(() => useAdsLive());
    await waitFor(() => expect(result.current).toBe(true));
    await adsReady();
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });

  it('on for a Premium Plus player too (he sees no ads, but ads are live)', async () => {
    mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: false, under_age: false }, error: null });
    const { result } = await renderHook(() => useAdsLive());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('off: false', async () => {
    mockRpc.mockResolvedValue({ data: { ads_live: false, ads_allowed: false, under_age: false }, error: null });
    const { result } = await renderHook(() => useAdsLive());
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    await Promise.resolve();
    expect(result.current).toBe(false);
  });

  it('not known yet, signed out or a failed read: false (hidden, never offered by guess)', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const failed = await renderHook(() => useAdsLive());
    expect(failed.result.current).toBe(false);
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    await Promise.resolve();
    expect(failed.result.current).toBe(false);

    resetAdsForTesting();
    mockSession.mockResolvedValue({ data: { session: null } });
    const signedOut = await renderHook(() => useAdsLive());
    await Promise.resolve();
    expect(signedOut.result.current).toBe(false);
  });

  it('is not limited to phones that show ads (the e2e build still reads the switch)', async () => {
    const prev = process.env.EXPO_PUBLIC_E2E;
    process.env.EXPO_PUBLIC_E2E = '1';
    try {
      const { result } = await renderHook(() => useAdsLive());
      await waitFor(() => expect(result.current).toBe(true));
      expect(mockInitialize).not.toHaveBeenCalled();
    } finally {
      process.env.EXPO_PUBLIC_E2E = prev;
    }
  });
});
