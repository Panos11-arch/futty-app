// N4b-1b: Premium and Choose your plan on a Greek phone: the Greek words,
// the store's prices inside them ({price}/μήνα, one key), the rules' perks
// with their plural and the fee in Greek money style, the picked plan
// reported selected, no English left and nothing cut, at 100% and 200%,
// light and dark. English is pinned by tests/account/premium.test.tsx.
import '../account/mocks';

import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { deepLinkToSubscriptions } from 'expo-iap';
import { Platform } from 'react-native';

import GoPremiumScreen from '@/app/account/premium';
import PremiumPlanScreen from '@/app/premium-plan';
import { i18n } from '@/lib/i18n';
import { PERSONAL_PREMIUM_SKU, PREMIUM_PLUS_SKU } from '@/lib/premium';
import { resetPremiumPlayerForTests } from '@/lib/premium-player-store';
import { englishLeft } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';
import { resetPremiumStoreForTests } from '@/lib/premium-store';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);

let mockProfile: Record<string, unknown>;
let mockSubscriptions: { id: string; displayPrice: string }[] = [];
const mockRequestPurchase = jest.fn();
let mockIapOptions: { onError?: (e: { message: string }) => void } = {};

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }),
    }),
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('expo-iap', () => ({
  ErrorCode: { UserCancelled: 'user-cancelled' },
  deepLinkToSubscriptions: jest.fn(),
  initConnection: jest.fn(async () => true),
  endConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(async () => mockSubscriptions),
  useIAP: (options: typeof mockIapOptions) => {
    mockIapOptions = options ?? {};
    return {
      connected: true,
      subscriptions: mockSubscriptions,
      fetchProducts: jest.fn(),
      requestPurchase: mockRequestPurchase,
      finishTransaction: jest.fn(),
      restorePurchases: jest.fn(),
    };
  },
}));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ ...mockProfile, reload: jest.fn() }) }));
jest.mock('@/lib/ads', () => ({ ...jest.requireActual('@/lib/ads'), useAdsLive: () => true }));
jest.mock('@/lib/use-rules', () => {
  const { SPEC_RULES: rules } = jest.requireActual<typeof import('@/lib/rules.fixtures')>('@/lib/rules.fixtures');
  return { useRules: () => ({ state: { status: 'ready', rules: { ...rules, premium_price_label: '3,99 €' } } }) };
});

const originalOS = Platform.OS;
beforeEach(async () => {
  resetPremiumStoreForTests();
  jest.clearAllMocks();
  resetPremiumPlayerForTests();
  Platform.OS = 'ios';
  mockProfile = { status: 'ready', profile: { is_premium: false, premium_tier: 'basic' } };
  mockSubscriptions = [
    { id: PERSONAL_PREMIUM_SKU, displayPrice: '3,99 €' },
    { id: PREMIUM_PLUS_SKU, displayPrice: '5,99 €' },
  ];
  await i18n.changeLanguage('el');
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});
afterAll(() => {
  Platform.OS = originalOS;
});

// Names (Premium, Premium Plus, Futty, the EFEK tournament), the store's prices and iOS stay as they are.
const NAMES = ['Premium Plus', 'Premium', 'Futty', 'EFEK', 'iOS', 'Apple ID', 'La Rouleta'];

describe('Premium (Go Premium)', () => {
  it.each(CASES)('%s, %s: the plan row in Greek, nothing cut', async (scheme, _label, slider, phoneScale) => {
    await show(<GoPremiumScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('Προσωπικό Premium')).toBeTruthy();
    expect(screen.getByText('3,99 €/μήνα')).toBeTruthy();
    expect(screen.getByText('Ανενεργό')).toBeTruthy();
    expect(screen.getByLabelText('Προσωπικό Premium, 3,99 €/μήνα, Ανενεργό')).toBeTruthy();
    for (const text of ['Προσωπικό Premium', '3,99 €/μήνα']) expectNotCut(text);
    expect(englishLeft(NAMES)).toEqual([]);
    await screen.unmount();
  });

  it('a Premium player sees Ενεργό', async () => {
    mockProfile = { status: 'ready', profile: { is_premium: true, premium_tier: 'premium' } };
    await show(<GoPremiumScreen />, 'light', 1, 1);
    expect(screen.getByText('Ενεργό')).toBeTruthy();
    await screen.unmount();
  });
});

describe('Choose your plan', () => {
  it.each(CASES)('%s, %s: every plan in Greek, nothing cut', async (scheme, _label, slider, phoneScale) => {
    await show(<PremiumPlanScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('Διάλεξε πρόγραμμα')).toBeTruthy();
    expect(screen.getByText('Επαναφορά αγορών')).toBeTruthy();
    expect(screen.getByLabelText('Κλείσιμο')).toBeTruthy();
    expect(screen.getByText('Βασικό')).toBeTruthy();
    expect(screen.getByText('Δωρεάν')).toBeTruthy();
    expect(screen.getByText('Τρέχον')).toBeTruthy();
    expect(screen.getByText('3,99 €/μήνα')).toBeTruthy();
    expect(screen.getByText('5,99 €/μήνα')).toBeTruthy();
    // Spec 13's default rules (SPEC_RULES): Premium books 14 days ahead, not 7, and pays no fee on the own spot.
    expect(screen.getByText('Κλείνεις έως 14 ημέρες νωρίτερα, όχι μόνο 7')).toBeTruthy();
    expect(screen.getByText('Όλα όσα έχει το Premium')).toBeTruthy();
    expect(screen.getByText('Χωρίς διαφημίσεις')).toBeTruthy();
    expect(screen.getByLabelText('Βασικό, Δωρεάν, Τρέχον')).toBeTruthy();
    expect(screen.getByLabelText('Premium Plus, 5,99 €/μήνα')).toBeTruthy();
    // Re-check N11: the player's own plan opens selected; Upgrade shows once a better one is picked.
    expect(screen.getByTestId('premium-plan-basic').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('premium-plan-premium_plus'));
    expect(screen.getByTestId('premium-plan-premium_plus').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText('Αναβάθμιση')).toBeTruthy();
    for (const text of ['Διάλεξε πρόγραμμα', 'Βασικό', 'Κλείνεις έως 14 ημέρες νωρίτερα, όχι μόνο 7', 'Αναβάθμιση']) {
      expectNotCut(text);
    }
    expect(englishLeft(NAMES)).toEqual([]);
    await screen.unmount();
  });

  it('picking your own plan offers Διαχείριση, which opens the store', async () => {
    await show(<PremiumPlanScreen />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('premium-plan-basic'));
    expect(screen.getByTestId('premium-plan-basic').props.accessibilityState).toMatchObject({ selected: true });
    await screen.unmount();
    mockProfile = { status: 'ready', profile: { is_premium: true, premium_tier: 'premium_plus' } };
    (deepLinkToSubscriptions as jest.Mock).mockRejectedValueOnce(new Error('no'));
    await show(<PremiumPlanScreen />, 'dark', 2, 1);
    expect(screen.getByText('Διαχείριση')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('premium-action'));
    await waitFor(() =>
      expect(screen.getByText('Οι συνδρομές δεν άνοιξαν. Πήγαινε στις Ρυθμίσεις > το όνομά σου > Συνδρομές.')).toBeTruthy(),
    );
    expect(englishLeft(NAMES)).toEqual([]);
    await screen.unmount();
  });

  it('a purchase that cannot start, in Greek', async () => {
    mockRequestPurchase.mockRejectedValueOnce('nope');
    await show(<PremiumPlanScreen />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('premium-plan-premium_plus'));
    await fireEvent.press(screen.getByTestId('premium-action'));
    await waitFor(() => expect(screen.getByText('Δεν ήταν δυνατή η έναρξη της αγοράς.')).toBeTruthy());
    await screen.unmount();
  });

  // Bug hunt 11–12 December, bug 3: plain Greek, never the store's own text.
  it('a store connection error is one plain Greek line, without the store’s own message', async () => {
    await show(<PremiumPlanScreen />, 'light', 1, 1);
    await act(async () => mockIapOptions.onError?.({ message: 'E_SERVICE' }));
    expect(screen.getByText('Δεν υπάρχει σύνδεση με το κατάστημα. Δοκίμασε ξανά αργότερα.')).toBeTruthy();
    expect(screen.queryByText(/E_SERVICE/)).toBeNull();
    await screen.unmount();
  });

  it('on Android: «Το Premium έρχεται σύντομα στο Android» in Greek, and the price in the app’s money format', async () => {
    Platform.OS = 'android';
    await show(<PremiumPlanScreen />, 'light', 1, 2);
    expect(screen.getByText('Το Premium έρχεται σύντομα στο Android')).toBeTruthy();
    expectNotCut('Το Premium έρχεται σύντομα στο Android');
    expect(String(screen.getByTestId('premium-price').props.children).replace(/\u00a0/g, ' ')).toMatch(/^\d+,\d{2} €\/μήνα$/);
    await screen.unmount();
  });
});
