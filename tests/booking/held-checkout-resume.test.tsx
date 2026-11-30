// The venue page's payment sheet, reopened while its booking is held.
// Repro: venue page → time → pitch → Continue → a way to pay → Pay → close
// Stripe's card sheet without paying → close the payment sheet → Continue
// again. The sheet remounts the checkout; the booking is still held
// (useSlotCheckout keeps its id), so every choice is locked. It must start
// from the choice that created the held booking: the same choices selected,
// still locked, and Pay resuming that booking with them. The amounts are
// the server's, as always.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useState } from 'react';

import { CheckoutView } from '@/components/booking/checkout-view';
import type { PaymentSheet } from '@/lib/booking-checkout';
import type { Slot } from '@/lib/booking-search';
import { checkoutDataFixture, pitchesFixture, quoteV2Fixture } from '@/lib/booking-v2.fixtures';
import { primeRules } from '@/lib/rules.fixtures';
import { useSlotCheckout } from '@/lib/use-slot-checkout';

const mockPayForSlot = jest.fn();
const mockFetchCheckoutData = jest.fn();
const mockFetchFreePitches = jest.fn();

jest.mock('@/lib/booking-checkout', () => ({ payForSlot: (...a: unknown[]) => mockPayForSlot(...a) }));
jest.mock('@/lib/booking-v2', () => ({
  ...jest.requireActual('@/lib/booking-v2'),
  fetchCheckoutData: (...a: unknown[]) => mockFetchCheckoutData(...a),
  fetchFreePitches: (...a: unknown[]) => mockFetchFreePitches(...a),
}));
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() } }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn(), tap: jest.fn() } }));
jest.mock('@/lib/use-owed', () => ({ useReloadOnReturn: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const now = new Date('2026-11-23T08:00:00Z');
const slot: Slot = { venueId: 'v1', day: '2026-11-26', start: '20:00', end: '21:00', format: '5-a-side', playersPerSide: 5 };
const laterSlot: Slot = { ...slot, start: '21:00', end: '22:00' };
const sheet: PaymentSheet = { init: jest.fn(), present: jest.fn() };
const card = { method: 'card' as const, acceptNonRefundable: false, useCredit: false };

let mockOpen: (open: boolean) => void = () => undefined;
let mockSetSlot: (slot: Slot) => void = () => undefined;

/** The venue page in small: the hook lives on, the sheet mounts the checkout only while open. */
function VenuePage() {
  const [current, setCurrent] = useState<Slot>(slot);
  const [open, setOpen] = useState(true);
  mockOpen = setOpen;
  mockSetSlot = setCurrent;
  const checkout = useSlotCheckout(current, sheet);
  return open ? (
    <CheckoutView
      variant="sheet"
      pitchKey="p2"
      venueName="Kamares Sports Centre"
      quote={checkout.quote}
      pitches={checkout.pitches}
      onRetry={checkout.retry}
      onPay={checkout.pay}
      paying={checkout.paying}
      error={checkout.error}
      bookingHeld={checkout.bookingHeld}
      heldChoice={checkout.heldChoice}
      now={now}
    />
  ) : null;
}

const payButton = () => screen.getByTestId('checkout-pay');
const selected = (id: string) => screen.getByTestId(id).props.accessibilityState?.selected === true;
const locked = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled === true;

beforeEach(() => {
  jest.clearAllMocks();
  primeRules();
  mockFetchCheckoutData.mockResolvedValue(checkoutDataFixture());
  mockFetchFreePitches.mockResolvedValue(pitchesFixture());
  // Stripe's card sheet closed without paying: the booking stays held.
  mockPayForSlot.mockResolvedValue({ status: 'cancelled', bookingId: 'b1' });
});

async function payThenReopen(choose: () => Promise<void>) {
  await render(<VenuePage />);
  await screen.findByTestId('checkout-who-each-pays');
  await choose();
  await act(async () => fireEvent.press(payButton()));
  const first = mockPayForSlot.mock.calls[0][0];
  expect(first.bookingId).toBeNull();
  // The payment sheet closed, then Continue again.
  await act(async () => mockOpen(false));
  await act(async () => mockOpen(true));
  await screen.findByTestId('checkout-who-each-pays');
  return first;
}

describe('the payment sheet reopened while its booking is held', () => {
  it('Pay for myself: selected and locked; Pay shows the amount and resumes the held booking with the same choice', async () => {
    const first = await payThenReopen(async () => {
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    });
    expect(selected('checkout-who-each-pays')).toBe(true);
    expect(selected('checkout-kind-whole')).toBe(true);
    expect(locked('checkout-who-pay-all')).toBe(true);
    expect(locked('checkout-kind-half')).toBe(true);
    // Locked: another way to pay can't be chosen.
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(selected('checkout-who-each-pays')).toBe(true);
    expect(screen.queryByTestId('checkout-pitch-gone')).toBeNull();
    expect(within(payButton()).getByText('Pay €4.80')).toBeTruthy();
    expect(payButton().props.accessibilityState?.disabled).toBe(false);

    await act(async () => fireEvent.press(payButton()));
    expect(mockPayForSlot).toHaveBeenLastCalledWith(
      { slot, mode: 'each_pays_responsible', kind: 'whole', pitchIds: ['p2'], pay: card, bookingId: 'b1' },
      sheet,
    );
    expect(mockPayForSlot.mock.calls[1][0]).toEqual({ ...first, bookingId: 'b1' });
  });

  it('Pay for everyone: the same', async () => {
    const first = await payThenReopen(async () => {
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    });
    expect(selected('checkout-who-pay-all')).toBe(true);
    expect(locked('checkout-who-each-pays')).toBe(true);
    expect(within(payButton()).getByText('Pay €45.50')).toBeTruthy();
    await act(async () => fireEvent.press(payButton()));
    expect(mockPayForSlot).toHaveBeenLastCalledWith(
      { slot, mode: 'pay_all', kind: 'whole', pitchIds: ['p2'], pay: card, bookingId: 'b1' },
      sheet,
    );
    expect(mockPayForSlot.mock.calls[1][0]).toEqual({ ...first, bookingId: 'b1' });
  });

  it('Pay for myself with the pitch in cash: cash still on and locked; Pay €0.80 by card', async () => {
    await payThenReopen(async () => {
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
      await fireEvent(screen.getByTestId('checkout-cash'), 'valueChange', true);
    });
    expect(selected('checkout-who-each-pays')).toBe(true);
    expect(screen.getByTestId('checkout-cash').props.value).toBe(true);
    expect(screen.getByTestId('checkout-cash').props.disabled).toBe(true);
    await fireEvent(screen.getByTestId('checkout-cash'), 'valueChange', false);
    expect(screen.getByTestId('checkout-cash').props.value).toBe(true);
    expect(screen.getByText('You pay the €0.80 service fee by card now and €4.00 in cash at the venue.')).toBeTruthy();
    expect(within(payButton()).getByText('Pay €0.80')).toBeTruthy();
    await act(async () => fireEvent.press(payButton()));
    expect(mockPayForSlot).toHaveBeenLastCalledWith(
      {
        slot,
        mode: 'each_pays_responsible',
        kind: 'whole',
        pitchIds: ['p2'],
        pay: { ...card, method: 'cash' },
        bookingId: 'b1',
      },
      sheet,
    );
  });

  it('kick-off soon: the non-refundable tick must be ticked again', async () => {
    mockFetchCheckoutData.mockResolvedValue(checkoutDataFixture(quoteV2Fixture({ non_refundable: true })));
    await payThenReopen(async () => {
      await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
      await fireEvent.press(screen.getByRole('button', { name: 'I accept that this booking is non-refundable' }));
    });
    expect(mockPayForSlot.mock.calls[0][0].pay.acceptNonRefundable).toBe(true);
    expect(selected('checkout-who-pay-all')).toBe(true);
    expect(payButton().props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'I accept that this booking is non-refundable' }));
    expect(payButton().props.accessibilityState?.disabled).toBe(false);
    await act(async () => fireEvent.press(payButton()));
    expect(mockPayForSlot).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'pay_all', bookingId: 'b1', pay: { ...card, acceptNonRefundable: true } }),
      sheet,
    );
  });

  it('the time changes: no held choice, and the choices are free again', async () => {
    await payThenReopen(async () => {
      await fireEvent.press(screen.getByTestId('checkout-who-each-pays'));
    });
    await act(async () => mockSetSlot(laterSlot));
    await screen.findByTestId('checkout-who-pay-all');
    expect(locked('checkout-who-pay-all')).toBe(false);
    await fireEvent.press(screen.getByTestId('checkout-who-pay-all'));
    expect(selected('checkout-who-pay-all')).toBe(true);
    await act(async () => fireEvent.press(payButton()));
    expect(mockPayForSlot).toHaveBeenLastCalledWith(
      expect.objectContaining({ slot: laterSlot, mode: 'pay_all', bookingId: null }),
      sheet,
    );
  });
});
