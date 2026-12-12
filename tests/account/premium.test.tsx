import './mocks';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import GoPremiumScreen from '@/app/account/premium';
import PremiumPlanScreen from '@/app/premium-plan';
import { PERSONAL_PREMIUM_SKU, PERSONAL_PREMIUM_SKUS, PREMIUM_PLUS_SKU } from '@/lib/premium';
import { resetPremiumPlayerForTests } from '@/lib/premium-player-store';
import { resetPremiumStoreForTests } from '@/lib/premium-store';

const g = globalThis as { mockSearchParams?: Record<string, string> };
let mockProfile: Record<string, unknown>;
let mockSubscriptions: { id: string; displayPrice: string }[] = [];
let mockConnected = true;
const mockRequestPurchase = jest.fn();
const mockRestore = jest.fn();
const mockFetchProducts = jest.fn();
let mockIapOptions: { onPurchaseError?: (e: { code: string; message: string }) => void; onError?: (e: Error) => void } = {};

// The logo's Premium comes from the shared read of the player's profile
// (lib/premium-player-store.ts); the rest of these screens read useProfile.
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve(
              mockProfile.status === 'ready' ? { data: mockProfile.profile, error: null } : { data: null, error: null },
            ),
        }),
      }),
    }),
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('expo-iap', () => ({
  ErrorCode: { UserCancelled: 'user-cancelled' },
  deepLinkToSubscriptions: jest.fn(),
  // The shared store (lib/premium-store.ts) and Account > Premium's price.
  initConnection: jest.fn(async () => mockConnected),
  endConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(async () => mockSubscriptions),
  useIAP: (options: typeof mockIapOptions) => {
    mockIapOptions = options;
    return {
    connected: mockConnected,
    subscriptions: mockSubscriptions,
    fetchProducts: mockFetchProducts,
    requestPurchase: mockRequestPurchase,
    finishTransaction: jest.fn(),
    restorePurchases: mockRestore,
    };
  },
}));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ ...mockProfile, reload: jest.fn() }) }));
// One switch for ads (app_rules.ads_live): on unless a test switches it off.
let mockAdsLive = true;
jest.mock('@/lib/ads', () => ({ ...jest.requireActual('@/lib/ads'), useAdsLive: () => mockAdsLive }));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ status: 'ready', teams: [], reload: jest.fn() }) }));
jest.mock('@/lib/use-rules', () => {
  const { SPEC_RULES: rules } = jest.requireActual<typeof import('@/lib/rules.fixtures')>('@/lib/rules.fixtures');
  return { useRules: () => ({ state: { status: 'ready', rules: { ...rules, premium_price_label: '€3.99' } } }) };
});

const originalOS = Platform.OS;
beforeEach(() => {
  resetPremiumStoreForTests();
  jest.clearAllMocks();
  resetPremiumPlayerForTests();
  Platform.OS = 'ios';
  g.mockSearchParams = { plan: 'personal' };
  mockProfile = { status: 'ready', profile: { is_premium: false } };
  mockSubscriptions = [];
  mockConnected = true;
  mockRequestPurchase.mockResolvedValue(undefined);
  mockAdsLive = true;
});
afterAll(() => {
  Platform.OS = originalOS;
});

// P1 (decided by Panos, 22 November): Basic, Premium and Premium Plus on one
// screen (image 22), the store's live prices, the current plan marked.
describe('Premium plan', () => {
  const both = () => [
    { id: PERSONAL_PREMIUM_SKU, displayPrice: '£2.79' },
    { id: PREMIUM_PLUS_SKU, displayPrice: '£4.49' },
  ];

  it('asks the store for both plans and shows the prices it returns, not hard-coded ones', async () => {
    mockSubscriptions = both();
    await render(<PremiumPlanScreen />);
    expect(mockFetchProducts).toHaveBeenCalledWith({ skus: PERSONAL_PREMIUM_SKUS, type: 'subs' });
    expect(screen.getByTestId('premium-price').props.children).toBe('£2.79/mo');
    expect(screen.getByText('£4.49/mo')).toBeTruthy();
    expect(screen.queryByText(/€4\.99|€7\.99|€3\.99/)).toBeNull();
  });

  it('before the store answers, the rules’ label stands in for Premium, and Plus waits', async () => {
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-price').props.children).toBe('€3.99/mo');
    expect(screen.queryByTestId('premium-plan-premium_plus')).toBeNull();
  });

  it('no Premium Plus product from the store (not on sale yet): only Basic and Premium, no broken Plus card', async () => {
    mockSubscriptions = [{ id: PERSONAL_PREMIUM_SKU, displayPrice: '€4.99' }];
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-plan-basic')).toBeTruthy();
    expect(screen.getByTestId('premium-plan-premium')).toBeTruthy();
    expect(screen.queryByTestId('premium-plan-premium_plus')).toBeNull();
    expect(screen.queryByText(/Premium Plus|No ads/)).toBeNull();
    // Re-check N11: the current plan opens selected; the player picks the one to buy.
    await fireEvent.press(screen.getByTestId('premium-plan-premium'));
    await fireEvent.press(screen.getByTestId('premium-action'));
    expect(mockRequestPurchase).toHaveBeenCalledWith({ request: { apple: { sku: PERSONAL_PREMIUM_SKU } }, type: 'subs' });
  });

  it('a Basic player: Basic marked current; Upgrade buys Premium Plus with the same request', async () => {
    mockSubscriptions = both();
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-plan-basic').props.accessibilityLabel).toBe('Basic, Free, Current');
    await fireEvent.press(screen.getByTestId('premium-plan-premium_plus'));
    await fireEvent.press(screen.getByTestId('premium-action'));
    expect(mockRequestPurchase).toHaveBeenCalledWith({ request: { apple: { sku: PREMIUM_PLUS_SKU } }, type: 'subs' });
  });

  it('a Premium player: Premium marked current, Upgrade to Plus', async () => {
    mockSubscriptions = both();
    mockProfile = { status: 'ready', profile: { is_premium: true, premium_tier: 'premium' } };
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-plan-premium').props.accessibilityLabel).toBe('Premium, £2.79/mo, Current');
    expect(screen.getByRole('button', { name: 'Manage' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('premium-plan-premium_plus'));
    expect(screen.getByRole('button', { name: 'Upgrade' })).toBeTruthy();
  });

  it('a Premium Plus player: Plus marked current, Manage', async () => {
    mockSubscriptions = both();
    mockProfile = { status: 'ready', profile: { is_premium: true, premium_tier: 'premium_plus' } };
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-plan-premium_plus').props.accessibilityLabel).toBe('Premium Plus, £4.49/mo, Current');
    expect(screen.getByRole('button', { name: 'Manage' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Upgrade' })).toBeNull();
  });

  it('Upgrade stays off until the store connects; Close works as before', async () => {
    mockConnected = false;
    await render(<PremiumPlanScreen />);
    await fireEvent.press(screen.getByTestId('premium-plan-premium'));
    await fireEvent.press(screen.getByTestId('premium-action'));
    expect(mockRequestPurchase).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(router.back).toHaveBeenCalled();
  });

  it('restores purchases when connected', async () => {
    await render(<PremiumPlanScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Restore purchases' }));
    expect(mockRestore).toHaveBeenCalled();
  });

  // Bug hunt 11–12 December, bug 3: Premium on Android.
  it('off iOS: the perks, the rules\' price, "coming soon" in place of the button, and no store at all', async () => {
    Platform.OS = 'android';
    const iap = jest.requireMock<{ initConnection: jest.Mock; fetchProducts: jest.Mock }>('expo-iap');
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-android-soon').props.children).toBe('Premium is coming to Android soon');
    expect(screen.queryByTestId('premium-action')).toBeNull();
    expect(screen.queryByTestId('premium-restore')).toBeNull();
    expect(screen.getByText('Play in leagues and tournaments')).toBeTruthy();
    expect(screen.getByTestId('premium-price').props.children).toBe('€3.99/mo');
    expect(iap.initConnection).not.toHaveBeenCalled();
    expect(iap.fetchProducts).not.toHaveBeenCalled();
    expect(mockFetchProducts).not.toHaveBeenCalled();
  });

  it("a purchase error shows in plain words, never the store's own text", async () => {
    await render(<PremiumPlanScreen />);
    await act(async () => mockIapOptions.onPurchaseError?.({ code: 'query-product', message: 'Failed to query product' }));
    expect(screen.getByText("The purchase didn't go through. Try again.")).toBeTruthy();
    expect(screen.queryByText(/Failed to query product/)).toBeNull();
  });

  it("a store that can't be reached shows in plain words, never the store's own text", async () => {
    jest.requireMock<{ initConnection: jest.Mock }>('expo-iap').initConnection.mockRejectedValueOnce(
      new Error('Failed to query product'),
    );
    await render(<PremiumPlanScreen />);
    expect(await screen.findByText("Couldn't reach the store. Try again later.")).toBeTruthy();
    expect(screen.queryByText(/Failed to query product/)).toBeNull();
  });
});

// One switch for ads (decided by Panos, 1 December): Premium Plus sells "No
// ads", so it isn't offered while ads are off. A player already on it keeps it.
describe('Premium plan: ads switched off', () => {
  const both = () => [
    { id: PERSONAL_PREMIUM_SKU, displayPrice: '£2.79' },
    { id: PREMIUM_PLUS_SKU, displayPrice: '£4.49' },
  ];
  beforeEach(() => {
    mockAdsLive = false;
    mockSubscriptions = both();
  });

  it('a Basic player: no Premium Plus plan, even on sale in the store; Upgrade buys Premium', async () => {
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-plan-basic').props.accessibilityLabel).toBe('Basic, Free, Current');
    expect(screen.getByTestId('premium-plan-premium')).toBeTruthy();
    expect(screen.queryByTestId('premium-plan-premium_plus')).toBeNull();
    expect(screen.queryByText(/Premium Plus|No ads/)).toBeNull();
    await fireEvent.press(screen.getByTestId('premium-plan-premium'));
    await fireEvent.press(screen.getByTestId('premium-action'));
    expect(mockRequestPurchase).toHaveBeenCalledWith({ request: { apple: { sku: PERSONAL_PREMIUM_SKU } }, type: 'subs' });
  });

  it('a Premium player: Premium as before, no Upgrade to Plus', async () => {
    mockProfile = { status: 'ready', profile: { is_premium: true, premium_tier: 'premium' } };
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-plan-premium').props.accessibilityLabel).toBe('Premium, £2.79/mo, Current');
    expect(screen.queryByTestId('premium-plan-premium_plus')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Upgrade' })).toBeNull();
  });

  it('a Premium Plus subscriber still sees his plan, marked current, with Manage', async () => {
    mockProfile = { status: 'ready', profile: { is_premium: true, premium_tier: 'premium_plus' } };
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-plan-premium_plus').props.accessibilityLabel).toBe('Premium Plus, £4.49/mo, Current');
    expect(screen.getByRole('button', { name: 'Manage' })).toBeTruthy();
    expect(mockRequestPurchase).not.toHaveBeenCalled();
  });

  it('the store is still asked for both plans (the purchase code is unchanged)', async () => {
    await render(<PremiumPlanScreen />);
    expect(mockFetchProducts).toHaveBeenCalledWith({ skus: PERSONAL_PREMIUM_SKUS, type: 'subs' });
  });
});

describe('Go Premium list', () => {
  it('loading shows a skeleton', async () => {
    mockProfile = { status: 'loading' };
    await render(<GoPremiumScreen />);
    expect(screen.getByTestId('premium-skeleton')).toBeTruthy();
  });

  it('lists Personal Premium with its rules price and opens the same plan page', async () => {
    const view = await render(<GoPremiumScreen />);
    expect(view.toJSON()).toMatchSnapshot();
    expect(screen.getByText('€3.99/mo')).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Personal Premium, €3.99/mo, Off' }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({ pathname: '/premium-plan', params: { plan: 'personal' } })
    );
  });

  it('shows the App Store\'s live price once it loads, the same string as the plan sheet (F6)', async () => {
    mockSubscriptions = [{ id: PERSONAL_PREMIUM_SKU, displayPrice: '5,99 €' }];
    await render(<GoPremiumScreen />);
    // In the app's money format (bug hunt bug 3): English writes €5.99.
    expect(await screen.findByText('€5.99/mo')).toBeTruthy();
    expect(screen.queryByText('€3.99/mo')).toBeNull();
    // One fetch through the shared store, not a useIAP of its own (10 December).
    expect(jest.requireMock<{ fetchProducts: jest.Mock }>('expo-iap').fetchProducts).toHaveBeenCalledWith({
      skus: [PERSONAL_PREMIUM_SKU],
      type: 'subs',
    });
  });

  it('the plan sheet shows the very same string for that live price (F6)', async () => {
    mockSubscriptions = [{ id: PERSONAL_PREMIUM_SKU, displayPrice: '5,99 €' }];
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-price').props.children).toBe('€5.99/mo');
  });

  it('while the store loads (or is not connected), the rules\' label stands in', async () => {
    mockConnected = false;
    await render(<GoPremiumScreen />);
    expect(screen.getByText('€3.99/mo')).toBeTruthy();
    expect(jest.requireMock<{ fetchProducts: jest.Mock }>('expo-iap').fetchProducts).not.toHaveBeenCalled();
  });

  // Bug hunt 11–12 December, bug 3: the first Premium screen lists what Premium gives.
  it('lists the perks under the plan', async () => {
    await render(<GoPremiumScreen />);
    expect(screen.getByTestId('premium-perks')).toBeTruthy();
    expect(screen.getByText('Play in leagues and tournaments')).toBeTruthy();
  });

  it('on Android: the rules\' price and the perks, and the store is never asked', async () => {
    Platform.OS = 'android';
    await render(<GoPremiumScreen />);
    expect(screen.getByText('€3.99/mo')).toBeTruthy();
    expect(screen.getByTestId('premium-perks')).toBeTruthy();
    const iap = jest.requireMock<{ initConnection: jest.Mock; fetchProducts: jest.Mock }>('expo-iap');
    expect(iap.initConnection).not.toHaveBeenCalled();
    expect(iap.fetchProducts).not.toHaveBeenCalled();
  });

  it('shows the basic logo to a basic player (U9)', async () => {
    await render(<GoPremiumScreen />);
    expect(screen.getByTestId('futty-logo-basic')).toBeTruthy();
    expect(screen.queryByTestId('futty-logo-premium')).toBeNull();
  });

  it('shows the Premium logo to a Premium player (U9)', async () => {
    mockProfile = { status: 'ready', profile: { is_premium: true } };
    await render(<GoPremiumScreen />);
    expect(await screen.findByTestId('futty-logo-premium')).toBeTruthy();
    expect(screen.queryByTestId('futty-logo-basic')).toBeNull();
  });
});

describe('Premium plan: manage and double taps', () => {
  it('Manage opens the App Store subscriptions page, as before', async () => {
    const { deepLinkToSubscriptions } = jest.requireMock<{ deepLinkToSubscriptions: jest.Mock }>('expo-iap');
    mockProfile = { status: 'ready', profile: { is_premium: true, premium_tier: 'premium' } };
    await render(<PremiumPlanScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Manage' }));
    expect(deepLinkToSubscriptions).toHaveBeenCalledTimes(1);
  });

  it('Upgrade asks the store once, however often it is tapped while the purchase is open', async () => {
    mockRequestPurchase.mockReturnValue(new Promise(() => {}));
    await render(<PremiumPlanScreen />);
    await fireEvent.press(screen.getByTestId('premium-plan-premium'));
    const upgrade = screen.getByTestId('premium-action');
    await fireEvent.press(upgrade);
    await fireEvent.press(upgrade);
    expect(mockRequestPurchase).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Restore purchases' }));
    expect(mockRestore).not.toHaveBeenCalled();
  });
});
