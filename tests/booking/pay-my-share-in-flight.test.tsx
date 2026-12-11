// Pay my share (app/booking-payment.tsx with a bookingId), from the phone
// test of 11 December: Stripe already had the payment but the webhook hadn't
// landed, so paying again answered already_paid in red, with Pay still on.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import BookingPaymentScreen from '@/app/booking-payment';
import { detailFixture } from '@/lib/booking-search.fixtures';
import type { PayShareData } from '@/lib/booking-search';
import { CHECK_EVERY_MS, FORGET_AFTER_MS, isShareInFlight, markShareInFlight, resetSharesInFlight } from '@/lib/payment-in-flight';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn() },
    Stack: { Screen: () => null },
    useLocalSearchParams: () => ({ bookingId: 'b1' }),
    useFocusEffect: (effect: () => void) => useEffect(() => effect(), [effect]),
  };
});
jest.mock('@stripe/stripe-react-native', () => ({
  usePaymentSheet: () => ({ initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
jest.mock('@/lib/use-weather', () => ({ useGameWeather: () => ({ weather: null, loading: false }) }));
jest.mock('@/lib/invites', () => ({ ...jest.requireActual('@/lib/invites'), myPayBy: () => Promise.resolve(null) }));

const mockPayShare = jest.fn();
jest.mock('@/lib/booking-checkout', () => ({
  ...jest.requireActual('@/lib/booking-checkout'),
  payShare: (...a: unknown[]) => mockPayShare(...a),
}));
const mockFetch = jest.fn();
jest.mock('@/lib/booking-search', () => ({
  ...jest.requireActual('@/lib/booking-search'),
  fetchPayShareData: (...a: unknown[]) => mockFetch(...a),
}));

const terms = { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 };
const data = (status: 'pending' | 'authorized'): PayShareData => ({
  detail: detailFixture({ me: { share_id: 's1', status } }),
  blocked: false,
  cancellation: terms,
});

// The fixture's game is on 16 November: pinned to that morning, so the
// non-refundable tick isn't needed yet (as in pay-share-view.test.tsx).
beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-11-16T08:00:00Z') });
  jest.clearAllMocks();
  resetSharesInFlight();
  mockFetch.mockResolvedValue(data('pending'));
});
afterEach(() => jest.useRealTimers());

describe('Pay my share', () => {
  it('already_paid is no red error: back to the booking, read again', async () => {
    mockPayShare.mockImplementation(async (shareId: string) => {
      markShareInFlight(shareId); // as payShare does on already_paid
      return { status: 'error', message: 'Your payment has already gone through.', code: 'already_paid' };
    });
    await render(<BookingPaymentScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Pay €6.80' }));
    expect(screen.queryByText('Your payment has already gone through.')).toBeNull();
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });

  it('any other refusal keeps its line', async () => {
    mockPayShare.mockResolvedValue({ status: 'error', message: 'Card declined' });
    await render(<BookingPaymentScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Pay €6.80' }));
    expect(screen.getByText('Card declined')).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });

  describe('a payment in flight', () => {
    it('one processing line, no Pay, until the server says held; then its normal words', async () => {
      markShareInFlight('s1');
      await render(<BookingPaymentScreen />);
      expect(await screen.findByText('Confirming your payment…')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Pay €6.80' })).toBeNull();

      mockFetch.mockResolvedValue(data('authorized'));
      await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS));
      expect(screen.queryByText('Confirming your payment…')).toBeNull();
      expect(isShareInFlight('s1')).toBe(false);
    });

    // A payment that silently failed: Pay comes back 3 minutes after the
    // share was marked. Tapping it is safe: if Stripe has it after all, the
    // server answers already_paid and the share is marked again.
    it('3 minutes later Pay comes back; already_paid marks it in flight again', async () => {
      markShareInFlight('s1');
      await render(<BookingPaymentScreen />);
      expect(await screen.findByText('Confirming your payment…')).toBeTruthy();

      await act(async () => jest.advanceTimersByTime(FORGET_AFTER_MS));
      expect(isShareInFlight('s1')).toBe(false);
      expect(screen.queryByText('Confirming your payment…')).toBeNull();
      expect(screen.queryByText('Payment not confirmed yet. Check again in a minute.')).toBeNull();

      mockPayShare.mockImplementation(async (shareId: string) => {
        markShareInFlight(shareId); // as payShare does on already_paid
        return { status: 'error', message: 'Your payment has already gone through.', code: 'already_paid' };
      });
      await fireEvent.press(screen.getByRole('button', { name: 'Pay €6.80' }));
      expect(isShareInFlight('s1')).toBe(true);
      expect(router.replace).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
    });
  });
});
