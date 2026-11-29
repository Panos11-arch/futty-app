// Jest: AdMob has no native module under Jest, so every test that renders a
// screen with an AdBanner gets this stand-in automatically. A test that
// needs other behaviour still calls jest.mock('react-native-google-mobile-ads', ...).
import { View } from 'react-native';

type BannerProps = {
  unitId: string;
  size: string;
  requestOptions?: unknown;
  onAdLoaded?: () => void;
  onAdFailedToLoad?: (error: Error) => void;
};

export function BannerAd(props: BannerProps) {
  return <View testID="admob-banner" {...(props as object)} />;
}

export const BannerAdSize = {
  BANNER: 'BANNER',
  ANCHORED_ADAPTIVE_BANNER: 'ANCHORED_ADAPTIVE_BANNER',
  INLINE_ADAPTIVE_BANNER: 'INLINE_ADAPTIVE_BANNER',
};

export const TestIds = {
  ADAPTIVE_BANNER: 'ca-app-pub-3940256099942544/2435281174',
  BANNER: 'ca-app-pub-3940256099942544/2934735716',
  REWARDED: 'ca-app-pub-3940256099942544/5224354917',
};

export const AdsConsent = {
  gatherConsent: jest.fn(() => Promise.resolve({ canRequestAds: false })),
  getConsentInfo: jest.fn(() => Promise.resolve({ canRequestAds: false })),
};

const mobileAds = () => ({
  initialize: jest.fn(() => Promise.resolve([])),
  setRequestConfiguration: jest.fn(() => Promise.resolve()),
});

export default mobileAds;

// G4b: the reward video. Tests drive it through `RewardedAd.mock`: the last
// ad created, and emit(type) to fire one of its events.
export const AdEventType = { LOADED: 'loaded', ERROR: 'error', OPENED: 'opened', CLICKED: 'clicked', CLOSED: 'closed' };
export const RewardedAdEventType = { LOADED: 'rewarded_loaded', EARNED_REWARD: 'rewarded_earned_reward' };

type Listener = (payload?: unknown) => void;

class MockRewardedAd {
  unitId: string;
  options: unknown;
  listeners = new Map<string, Set<Listener>>();
  load = jest.fn();
  show = jest.fn(() => Promise.resolve());
  constructor(unitId: string, options: unknown) {
    this.unitId = unitId;
    this.options = options;
  }
  addAdEventListener(type: string, listener: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
    return () => this.listeners.get(type)!.delete(listener);
  }
  emit(type: string, payload?: unknown) {
    [...(this.listeners.get(type) ?? [])].forEach((l) => l(payload));
  }
}

export const RewardedAd: { last: MockRewardedAd | null; createForAdRequest: jest.Mock<MockRewardedAd, [string, unknown]> } = {
  last: null as MockRewardedAd | null,
  createForAdRequest: jest.fn((unitId: string, options: unknown): MockRewardedAd => {
    RewardedAd.last = new MockRewardedAd(unitId, options);
    return RewardedAd.last;
  }),
};
