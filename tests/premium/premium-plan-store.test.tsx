// 10 December (Panos, iPhone dev build): opening Premium froze the app. The
// screen's useIAP asked the store for a promoted product on a background
// thread just as it connected on the main thread, and OpenIAP's shared module
// was made by both at once (patches/expo-iap+5.0.0.patch). Now the screen
// opens at once with its plans and price placeholders; the store connects
// once (lib/premium-store.ts) after the opening slide, and useIAP mounts
// only after that. Closing Premium no longer ends Account > Premium's store.
import '../account/mocks';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { endConnection, fetchProducts, initConnection } from 'expo-iap';
import { Platform } from 'react-native';

import GoPremiumScreen from '@/app/account/premium';
import PremiumPlanScreen from '@/app/premium-plan';
import { PERSONAL_PREMIUM_SKU, PERSONAL_PREMIUM_SKUS } from '@/lib/premium';
import { resetPremiumPlayerForTests } from '@/lib/premium-player-store';
import { resetPremiumStoreForTests, STORE_START_FALLBACK_MS } from '@/lib/premium-store';

type IapOptions = {
  onError?: (error: Error) => void;
  onPurchaseSuccess?: (purchase: { productId: string; transactionId?: string }) => Promise<void>;
};
const g = globalThis as { mockNavigation?: unknown };
let mockIapMounts = 0;
let mockIapOptions: IapOptions = {};
let mockSubscriptions: { id: string; displayPrice: string }[] = [];
const mockRequestPurchase = jest.fn();
const mockHookFetch = jest.fn(async () => undefined);
const mockFinish = jest.fn();
let mockVerify: { data: { active: boolean } | null; error: unknown };

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { is_premium: false }, error: null }) }) }),
    }),
  },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: 'ready', profile: { is_premium: false }, reload: jest.fn() }),
}));
jest.mock('@/lib/ads', () => ({ ...jest.requireActual('@/lib/ads'), useAdsLive: () => false }));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ status: 'ready', teams: [], reload: jest.fn() }) }));
jest.mock('@/lib/use-rules', () => {
  const { SPEC_RULES: rules } = jest.requireActual<typeof import('@/lib/rules.fixtures')>('@/lib/rules.fixtures');
  return { useRules: () => ({ state: { status: 'ready', rules: { ...rules, premium_price_label: '€3.99' } } }) };
});
jest.mock('@/lib/premium', () => ({
  ...jest.requireActual<typeof import('@/lib/premium')>('@/lib/premium'),
  verifyPurchaseOnServer: jest.fn(async () => mockVerify),
}));
jest.mock('@/lib/premium-icon', () => ({ syncPremiumIconAfterPurchase: jest.fn(async () => 'premium') }));
jest.mock('expo-iap', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    ErrorCode: { UserCancelled: 'user-cancelled' },
    deepLinkToSubscriptions: jest.fn(),
    initConnection: jest.fn(),
    endConnection: jest.fn(async () => true),
    fetchProducts: jest.fn(async () => []),
    useIAP: (options: IapOptions) => {
      mockIapOptions = options;
      // Like useIAP: connects on mount and ends the connection on unmount.
      useEffect(() => {
        mockIapMounts += 1;
        const { endConnection: end } = jest.requireMock<{ endConnection: jest.Mock }>('expo-iap');
        return () => void end();
      }, []);
      return {
        connected: true,
        subscriptions: mockSubscriptions,
        fetchProducts: mockHookFetch,
        requestPurchase: mockRequestPurchase,
        finishTransaction: mockFinish,
        restorePurchases: jest.fn(),
      };
    },
  };
});

const init = initConnection as jest.Mock;
const end = endConnection as jest.Mock;
const rootFetch = fetchProducts as jest.Mock;

/** A store connection the test answers when it wants to. */
function heldConnection() {
  let answer!: (connected: boolean) => void;
  let fail!: (error: Error) => void;
  init.mockImplementationOnce(
    () =>
      new Promise<boolean>((resolve, reject) => {
        answer = resolve;
        fail = reject;
      }),
  );
  return { answer: (connected: boolean) => answer(connected), fail: (error: Error) => fail(error) };
}

/** A navigation whose opening slide ends when the test says so. */
function slowSlide() {
  let listener: ((event: { data: { closing: boolean } }) => void) | null = null;
  g.mockNavigation = {
    addListener: (type: string, l: typeof listener) => {
      if (type === 'transitionEnd') listener = l;
      return () => {
        listener = null;
      };
    },
  };
  return { end: () => listener?.({ data: { closing: false } }) };
}

const originalOS = Platform.OS;
beforeEach(() => {
  jest.clearAllMocks();
  resetPremiumPlayerForTests();
  resetPremiumStoreForTests();
  Platform.OS = 'ios';
  g.mockNavigation = undefined;
  mockIapMounts = 0;
  mockIapOptions = {};
  mockSubscriptions = [];
  mockVerify = { data: { active: true }, error: null };
  init.mockResolvedValue(true);
  rootFetch.mockResolvedValue([]);
});
afterAll(() => {
  Platform.OS = originalOS;
});

describe('Premium opens without waiting for the store', () => {
  it('shows its plans at once with price placeholders, before the store is touched', async () => {
    slowSlide();
    await render(<PremiumPlanScreen />);
    expect(screen.getByTestId('premium-plan-basic')).toBeTruthy();
    expect(screen.getByTestId('premium-plan-premium-price-loading')).toBeTruthy();
    expect(screen.queryByTestId('premium-price')).toBeNull();
    expect(init).not.toHaveBeenCalled();
    expect(mockIapMounts).toBe(0);
  });

  it('connects once the opening slide has ended, and only then mounts useIAP', async () => {
    const slide = slowSlide();
    const store = heldConnection();
    await render(<PremiumPlanScreen />);
    await act(async () => slide.end());
    expect(init).toHaveBeenCalledTimes(1);
    expect(mockIapMounts).toBe(0);
    await act(async () => store.answer(true));
    expect(mockIapMounts).toBe(1);
  });

  it('starts the store anyway if the slide never reports its end', async () => {
    jest.useFakeTimers();
    try {
      slowSlide();
      await render(<PremiumPlanScreen />);
      expect(init).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(STORE_START_FALLBACK_MS);
      });
      expect(init).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('the store\'s prices replace the placeholders when it answers', async () => {
    mockSubscriptions = [{ id: PERSONAL_PREMIUM_SKU, displayPrice: '£2.79' }];
    await render(<PremiumPlanScreen />);
    expect(await screen.findByTestId('premium-price')).toBeTruthy();
    expect(screen.getByTestId('premium-price').props.children).toBe('£2.79/mo');
    expect(screen.queryByTestId('premium-plan-premium-price-loading')).toBeNull();
    expect(mockHookFetch).toHaveBeenCalledWith({ skus: PERSONAL_PREMIUM_SKUS, type: 'subs' });
  });

  it('Upgrade waits for the store connection, then buys the plan picked', async () => {
    const slide = slowSlide();
    const store = heldConnection();
    await render(<PremiumPlanScreen />);
    // Re-check N11: the current plan opens selected; the player picks the one to buy.
    await fireEvent.press(screen.getByTestId('premium-plan-premium'));
    await fireEvent.press(screen.getByTestId('premium-action'));
    expect(screen.getByTestId('premium-action').props.accessibilityState).toMatchObject({ disabled: true });
    expect(mockRequestPurchase).not.toHaveBeenCalled();
    await act(async () => slide.end());
    await act(async () => store.answer(true));
    await waitFor(() =>
      expect(screen.getByTestId('premium-action').props.accessibilityState).toMatchObject({ disabled: false }),
    );
    await fireEvent.press(screen.getByTestId('premium-action'));
    expect(mockRequestPurchase).toHaveBeenCalledWith({ request: { apple: { sku: PERSONAL_PREMIUM_SKU } }, type: 'subs' });
  });

  it('a store that fails shows the error line, and the rules\' price stands in', async () => {
    const store = heldConnection();
    await render(<PremiumPlanScreen />);
    await act(async () => store.fail(new Error('Cannot connect to iTunes Store')));
    // Plain words, never the store's own text (bug hunt bug 3).
    expect(screen.getByText("Couldn't reach the store. Try again later.")).toBeTruthy();
    expect(screen.queryByText(/iTunes/)).toBeNull();
    expect(screen.getByTestId('premium-price').props.children).toBe('€3.99/mo');
    await fireEvent.press(screen.getByTestId('premium-plan-premium'));
    expect(screen.getByTestId('premium-action').props.accessibilityState).toMatchObject({ disabled: true });
    expect(mockIapMounts).toBe(0);
  });
});

describe('the purchase flow is unchanged', () => {
  it('a verified purchase is finished', async () => {
    await render(<PremiumPlanScreen />);
    await waitFor(() => expect(mockIapMounts).toBe(1));
    await act(() => mockIapOptions.onPurchaseSuccess!({ productId: PERSONAL_PREMIUM_SKU, transactionId: 't1' }));
    expect(mockFinish).toHaveBeenCalledWith({ purchase: { productId: PERSONAL_PREMIUM_SKU, transactionId: 't1' }, isConsumable: false });
  });

  it('a purchase the server did not verify is left unfinished, for StoreKit to replay', async () => {
    mockVerify = { data: { active: false }, error: null };
    await render(<PremiumPlanScreen />);
    await waitFor(() => expect(mockIapMounts).toBe(1));
    await act(() => mockIapOptions.onPurchaseSuccess!({ productId: PERSONAL_PREMIUM_SKU, transactionId: 't1' }));
    expect(mockFinish).not.toHaveBeenCalled();
  });
});

/** Account > Premium with the plans screen open over it, or closed. */
function Both({ account = true, plans }: { account?: boolean; plans: boolean }) {
  return (
    <>
      {account ? <GoPremiumScreen /> : null}
      {plans ? <PremiumPlanScreen /> : null}
    </>
  );
}

describe('Account > Premium and the plans screen share one store', () => {
  it('closing Premium does not end the store under Account > Premium, and its price stays', async () => {
    rootFetch.mockResolvedValue([{ id: PERSONAL_PREMIUM_SKU, displayPrice: '5,99 €' }]);
    const view = await render(<Both plans={false} />);
    expect(await screen.findByText('€5.99/mo')).toBeTruthy();

    await view.rerender(<Both plans />);
    await waitFor(() => expect(mockIapMounts).toBe(1));
    end.mockClear();
    await view.rerender(<Both plans={false} />);
    // useIAP ends its own connection; the shared store doesn't end it again
    // for Account > Premium, which still holds it.
    expect(end).toHaveBeenCalledTimes(1);
    expect(screen.getByText('€5.99/mo')).toBeTruthy();
  });

  it('after Premium closes, the next store user connects again instead of reusing the ended connection', async () => {
    const view = await render(<Both account={false} plans />);
    await waitFor(() => expect(mockIapMounts).toBe(1));
    expect(init).toHaveBeenCalledTimes(1);
    await view.rerender(<Both account={false} plans={false} />);
    await view.rerender(<Both plans={false} />);
    await waitFor(() => expect(init).toHaveBeenCalledTimes(2));
  });

  it('Account > Premium does not end the connection while Premium is open', async () => {
    const view = await render(<Both plans={false} />);
    await waitFor(() => expect(init).toHaveBeenCalledTimes(1));
    await view.rerender(<Both plans />);
    await waitFor(() => expect(mockIapMounts).toBe(1));
    end.mockClear();
    await view.rerender(<Both account={false} plans />);
    expect(end).not.toHaveBeenCalled();
  });
});
