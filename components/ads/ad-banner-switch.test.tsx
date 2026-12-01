// One switch for ads (app_rules.ads_live, decided by Panos on 1 December):
// the real chain from the server's answer to the banner, with only Supabase
// and the SDK mocked. Off: nothing renders, no space is left, and neither the
// SDK nor the consent form starts. On: the banner as before.
import { render, screen, waitFor } from '@testing-library/react-native';
import { View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { resetAdsForTesting } from '@/lib/ads';

const mockRpc = jest.fn();
const mockInitialize = jest.fn();
const mockSetConfig = jest.fn();
const mockGather = jest.fn();
const mockInfo = jest.fn();

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'me' } } } }) },
  },
}));

jest.mock('react-native-google-mobile-ads', () => {
  // The repo's stand-in (__mocks__/), with the SDK start and consent form spied on.
  const standIn = jest.requireActual<Record<string, unknown>>('../../__mocks__/react-native-google-mobile-ads');
  return {
    ...standIn,
    __esModule: true,
    default: () => ({
      initialize: () => mockInitialize(),
      setRequestConfiguration: (c: unknown) => mockSetConfig(c),
    }),
    AdsConsent: { gatherConsent: (o: unknown) => mockGather(o), getConsentInfo: () => mockInfo() },
  };
});

function Screen() {
  return (
    <View testID="screen">
      <AdBanner testID="home-ad" />
    </View>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  resetAdsForTesting();
  mockInitialize.mockResolvedValue([]);
  mockSetConfig.mockResolvedValue(undefined);
  mockGather.mockResolvedValue({ canRequestAds: true });
  mockInfo.mockResolvedValue({ canRequestAds: true });
});

it('ads off: no banner, no empty space, and the SDK and consent form never start', async () => {
  mockRpc.mockResolvedValue({ data: { ads_live: false, ads_allowed: false, under_age: false }, error: null });
  await render(<Screen />);
  await waitFor(() => expect(mockRpc).toHaveBeenCalledWith('my_ad_settings'));
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByTestId('home-ad')).toBeNull();
  expect(screen.queryByTestId('admob-banner')).toBeNull();
  expect(mockSetConfig).not.toHaveBeenCalled();
  expect(mockGather).not.toHaveBeenCalled();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('ads on: the banner as before, after the consent form and the SDK start', async () => {
  mockRpc.mockResolvedValue({ data: { ads_live: true, ads_allowed: true, under_age: false }, error: null });
  await render(<Screen />);
  await waitFor(() => expect(screen.getByTestId('home-ad')).toBeTruthy());
  expect(screen.getByTestId('admob-banner')).toBeTruthy();
  expect(mockGather).toHaveBeenCalledTimes(1);
  expect(mockInitialize).toHaveBeenCalledTimes(1);
});
