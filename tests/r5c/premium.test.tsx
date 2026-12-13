// R5c part 2 (restyle only, image 25 "Premium, Your activity and Saved
// searches"): Premium is the app's Futty logo then one pill row per plan
// sold today, Active / Off as a pill; Choose your plan is a light screen with
// white plan cards (radius 24), the picked one the one night card with a
// green radio, perks with small check circles, Current as a pill, Upgrade or
// Manage the one main pill, Close a 44 pt circle and Restore purchases a
// small pill. Which plans, prices and buttons show is today's
// (tests/account/premium.test.tsx and components/premium/plans-view.test.tsx).
import '../account/mocks';

import { fireEvent, screen } from '@testing-library/react-native';

import GoPremiumScreen from '@/app/account/premium';
import { PlansView, type PlansViewProps } from '@/components/premium/plans-view';
import { flatStyle } from '@/components/ui/test-utils';
import { controlSize, radius } from '@/constants/futty-theme';
import { premiumPlans, type PremiumTier } from '@/lib/premium';
import { resetPremiumPlayerForTests } from '@/lib/premium-player-store';
import { SPEC_RULES } from '@/lib/rules.fixtures';
import { resetPremiumStoreForTests } from '@/lib/premium-store';

import { A11Y_CASES, expectFollows, showWith } from './a11y';
import { CASES, expectNotCut, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
let mockPremium = false;
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { is_premium: mockPremium }, error: null }) }) }),
    }),
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: 'ready', profile: { is_premium: mockPremium }, reload: jest.fn() }),
}));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ status: 'ready', teams: [], reload: jest.fn() }) }));
jest.mock('@/lib/use-rules', () => {
  const { SPEC_RULES: rules } = jest.requireActual<typeof import('@/lib/rules.fixtures')>('@/lib/rules.fixtures');
  return { useRules: () => ({ state: { status: 'ready', rules: { ...rules, premium_price_label: '€3.99' } } }) };
});
jest.mock('expo-iap', () => ({
  ErrorCode: { UserCancelled: 'user-cancelled' },
  deepLinkToSubscriptions: jest.fn(),
  initConnection: jest.fn(async () => true),
  endConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(async () => []),
  useIAP: () => ({ connected: true, subscriptions: [], fetchProducts: jest.fn(), requestPurchase: jest.fn(), finishTransaction: jest.fn(), restorePurchases: jest.fn() }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));

const hidden = { includeHiddenElements: true };
const byId = (testID: string) => screen.getByTestId(testID, hidden);

beforeEach(() => {
  resetPremiumStoreForTests();
  resetPremiumPlayerForTests();
  mockPremium = false;
});

describe('Premium (image 25)', () => {
  it.each(['light', 'dark'] as const)('%s: one pill row per plan with a green circle and Off as a pill', async (scheme) => {
    await show(<GoPremiumScreen />, scheme, 1, 1);
    const p = palette(scheme);
    const row = screen.getByRole('button', { name: 'Personal Premium, €3.99/mo, Off' });
    expect(flatStyle(row).borderRadius).toBe(radius.pill);
    expect(flatStyle(byId('plan-personal-circle')).backgroundColor).toBe(p.greenSoft);
    expect(flatStyle(byId('plan-personal-status')).backgroundColor).toBe(p.fill);
    expect(screen.getByText('Off', hidden)).toBeTruthy();
    expect(screen.queryByText(/Team Premium/)).toBeNull();
  });

  it('Active is a green pill', async () => {
    mockPremium = true;
    await show(<GoPremiumScreen />, 'light', 1, 1);
    expect(flatStyle(byId('plan-personal-status')).backgroundColor).toBe(palette('light').greenSoft);
    expect(screen.getByText('Active', hidden)).toBeTruthy();
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<GoPremiumScreen />, scheme, slider, phone);
    for (const label of ['Personal Premium', '€3.99/mo']) expectNotCut(label);
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<GoPremiumScreen />, scheme, key);
    expectFollows('Personal Premium', key);
  });
});

const prices = { premium_monthly_v2: '€4.99', premium_plus_monthly: '€7.99' };
function props(tier: PremiumTier, over: Partial<PlansViewProps> = {}): PlansViewProps {
  return {
    plans: premiumPlans({ adsLive: true, rules: SPEC_RULES, prices, tier }),
    tier,
    busy: false,
    error: null,
    purchasable: true,
    connected: true,
    onUpgrade: jest.fn(),
    onManage: jest.fn(),
    onRestore: jest.fn(),
    onClose: jest.fn(),
    ...over,
  };
}

describe('Choose your plan (image 25)', () => {
  it.each(['light', 'dark'] as const)('%s: a light screen, white cards, the picked one the one night card', async (scheme) => {
    await show(<PlansView {...props('basic')} />, scheme, 1, 1);
    const p = palette(scheme);
    expect(flatStyle(screen.getByTestId('premium-plans-screen')).backgroundColor).toBe(p.canvas);
    const cards = screen.getAllByTestId(/^premium-plan-(basic|premium|premium_plus)$/);
    const picked = cards.filter((c) => c.props.accessibilityState?.checked);
    expect(picked).toHaveLength(1);
    for (const card of cards) {
      expect(flatStyle(card).borderRadius).toBe(radius.card);
      expect(flatStyle(card).backgroundColor).toBe(card === picked[0] ? p.night : p.surface);
    }
    expect(screen.getAllByTestId(/-radio-dot$/, hidden)).toHaveLength(1);
    // Picking another plan makes it the night card.
    const other = cards.find((c) => c !== picked[0])!;
    const otherId = other.props.testID as string;
    await fireEvent.press(other);
    expect(flatStyle(screen.getByTestId(otherId)).backgroundColor).toBe(p.night);
    expect(byId(`${otherId}-radio-dot`)).toBeTruthy();
    expect(screen.getAllByTestId(/-radio-dot$/, hidden)).toHaveLength(1);
  });

  it('Current is a pill; perks have small check circles; Close is a circle; Restore a small pill; Upgrade the main pill', async () => {
    await show(<PlansView {...props('basic')} />, 'light', 1, 1);
    expect(flatStyle(byId('premium-plan-basic-current')).borderRadius).toBe(radius.pill);
    expect(screen.getAllByTestId(/^perk-check-/, hidden).length).toBeGreaterThan(0);
    const close = screen.getByRole('button', { name: 'Close' });
    expect(flatStyle(close).width).toBe(controlSize.circle.md);
    const restore = screen.getByTestId('premium-restore');
    expect(flatStyle(restore).borderRadius).toBe(radius.pill);
    expect(flatStyle(restore).backgroundColor).toBe(palette('light').surface);
    // Re-check N11: the current plan opens selected; Upgrade shows once another is picked.
    await fireEvent.press(screen.getByTestId('premium-plan-premium'));
    expect(flatStyle(screen.getByTestId('premium-action')).minHeight).toBe(controlSize.pill.lg);
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<PlansView {...props('basic')} />, scheme, slider, phone);
    await fireEvent.press(screen.getByTestId('premium-plan-premium'));
    for (const label of ['Choose your plan', 'Restore purchases', 'Upgrade', 'Current']) expectNotCut(label);
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(<PlansView {...props('basic')} />, scheme, key);
    for (const label of ['Choose your plan', 'Restore purchases']) expectFollows(label, key);
  });
});
