// G4b: the reward video. Shown only when the server says this player may see
// ads (lib/ads.ts adsReady), always non-personalised, with the player's id
// and the grant id for AdMob's server-side verification. Only a video watched
// to the end counts as earned; the life itself comes from the server.
import { RewardedAd } from 'react-native-google-mobile-ads';

import { rewardedVideoAvailable, showRewardedVideo } from './rewarded-ad';

const mockReady = jest.fn();
const mockSupported = jest.fn();
const mockUnit = jest.fn();
const mockSession = jest.fn();

jest.mock('@/lib/ads', () => ({
  AD_REQUEST_OPTIONS: { requestNonPersonalizedAdsOnly: true },
  adsReady: () => mockReady(),
  adsSupported: () => mockSupported(),
  isLiveAdsBuild: () => false,
  rewardedUnitId: () => mockUnit(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: () => mockSession() } } }));

type MockAd = {
  unitId: string;
  options: Record<string, unknown>;
  load: jest.Mock;
  show: jest.Mock;
  emit: (type: string) => void;
  listeners: Map<string, Set<unknown>>;
};
const rewarded = RewardedAd as unknown as { last: MockAd | null; createForAdRequest: jest.Mock };
const lastAd = () => rewarded.last!;
const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  jest.clearAllMocks();
  rewarded.last = null;
  mockReady.mockResolvedValue(true);
  mockSupported.mockReturnValue(true);
  mockUnit.mockReturnValue('test-rewarded');
  mockSession.mockResolvedValue({ data: { session: { user: { id: 'player-1' } } } });
});

async function started(): Promise<{ result: Promise<string> }> {
  const result = showRewardedVideo('grant-1');
  await flush();
  return { result };
}

describe('showRewardedVideo', () => {
  it("loads the test unit, non-personalised, with the player's id and the grant for AdMob's callback", async () => {
    const { result } = await started();
    expect(rewarded.createForAdRequest).toHaveBeenCalledWith('test-rewarded', {
      requestNonPersonalizedAdsOnly: true,
      serverSideVerificationOptions: { userId: 'player-1', customData: 'grant-1' },
    });
    expect(lastAd().load).toHaveBeenCalled();
    lastAd().emit('rewarded_loaded');
    expect(lastAd().show).toHaveBeenCalled();
    lastAd().emit('rewarded_earned_reward');
    lastAd().emit('closed');
    await expect(result).resolves.toBe('earned');
  });

  it('closed before the end: closed, no reward', async () => {
    const { result } = await started();
    lastAd().emit('rewarded_loaded');
    lastAd().emit('closed');
    await expect(result).resolves.toBe('closed');
  });

  it('no ad to show (no fill, offline): failed', async () => {
    const { result } = await started();
    lastAd().emit('error');
    await expect(result).resolves.toBe('failed');
  });

  it('show failing: failed', async () => {
    const { result } = await started();
    lastAd().show.mockReturnValueOnce(Promise.reject(new Error('not ready')));
    lastAd().emit('rewarded_loaded');
    await expect(result).resolves.toBe('failed');
  });

  it('load throwing: failed, never a crash', async () => {
    rewarded.createForAdRequest.mockImplementationOnce((unitId: string, options: unknown) => {
      const ad = { unitId, options, load: jest.fn(() => { throw new Error('native'); }), show: jest.fn(), addAdEventListener: () => () => {} };
      return ad;
    });
    await expect(showRewardedVideo('grant-1')).resolves.toBe('failed');
  });

  it('creating the ad throwing: failed', async () => {
    rewarded.createForAdRequest.mockImplementationOnce(() => {
      throw new Error('bad unit');
    });
    await expect(showRewardedVideo('grant-1')).resolves.toBe('failed');
  });

  it('stops listening once finished', async () => {
    const { result } = await started();
    lastAd().emit('error');
    await result;
    const left = [...lastAd().listeners.values()].reduce((n, set) => n + set.size, 0);
    expect(left).toBe(0);
  });

  it('Premium Plus, no consent, or a minor without the under-age setting (adsReady false): no video', async () => {
    mockReady.mockResolvedValue(false);
    await expect(showRewardedVideo('grant-1')).resolves.toBe('failed');
    expect(rewarded.createForAdRequest).not.toHaveBeenCalled();
  });

  it('signed out or the session failing: no video', async () => {
    mockSession.mockResolvedValueOnce({ data: { session: null } });
    await expect(showRewardedVideo('grant-1')).resolves.toBe('failed');
    mockSession.mockRejectedValueOnce(new Error('offline'));
    await expect(showRewardedVideo('grant-1')).resolves.toBe('failed');
    expect(rewarded.createForAdRequest).not.toHaveBeenCalled();
  });

  it('no rewarded unit (production today) or the e2e build: no video', async () => {
    mockUnit.mockReturnValueOnce(null);
    await expect(showRewardedVideo('grant-1')).resolves.toBe('failed');
    mockSupported.mockReturnValueOnce(false);
    await expect(showRewardedVideo('grant-1')).resolves.toBe('failed');
    expect(rewarded.createForAdRequest).not.toHaveBeenCalled();
  });
});

describe('rewardedVideoAvailable', () => {
  it('a phone build with a rewarded unit', () => {
    expect(rewardedVideoAvailable({ supported: true, unitId: 'u' })).toBe(true);
    expect(rewardedVideoAvailable({ supported: true, unitId: null })).toBe(false);
    expect(rewardedVideoAvailable({ supported: false, unitId: 'u' })).toBe(false);
  });

  it('defaults to this build', () => {
    expect(rewardedVideoAvailable()).toBe(true);
    mockUnit.mockReturnValueOnce(null);
    expect(rewardedVideoAvailable()).toBe(false);
  });
});
