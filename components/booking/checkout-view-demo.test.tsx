// The demo venue's checkout (spec 13 "Demo venue", decided by Panos, 1
// December): Pay at venue is the only way to pay. Whole pitch, Pay for
// myself, the pitch in cash at the venue with the server's line; no card,
// fee, guarantee, credit, half pitch, Losers pay or Pay for everyone.
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { CheckoutView, type CheckoutViewProps } from '@/components/booking/checkout-view';
import type { CheckoutData } from '@/lib/booking-v2';
import { checkoutDataFixture, demoQuoteV2Fixture, pitchesFixture } from '@/lib/booking-v2.fixtures';
import { primeRules } from '@/lib/rules.fixtures';

primeRules();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const now = new Date('2026-11-23T08:00:00Z');

// Credit at this venue, which must still not be offered there.
const withCredit = () =>
  checkoutDataFixture(demoQuoteV2Fixture(), {
    available_cents: 3000,
    expires_at: null,
    with_credit: {
      pay_all: { credit_cents: 3000, fee_cents: 0, card_cents: 0 },
      pay_for_myself: { credit_cents: 400, fee_cents: 0, card_cents: 0 },
    },
  });

function props(overrides: Partial<CheckoutViewProps> = {}, data: CheckoutData = withCredit()): CheckoutViewProps {
  return {
    venueName: 'Demo Arena',
    quote: { status: 'ready', data },
    pitches: { status: 'ready', data: pitchesFixture() },
    onRetry: jest.fn(),
    onPay: jest.fn(),
    paying: false,
    error: null,
    bookingHeld: false,
    now,
    ...overrides,
  };
}

const payButton = () => within(screen.getByTestId('sticky-action-bar')).getByRole('button');

describe('CheckoutView at the demo venue', () => {
  it('offers only Pay for myself, chosen, and the pitch in cash, on and locked', async () => {
    await render(<CheckoutView {...props()} />);
    expect(screen.queryByTestId('checkout-who-pay-all')).toBeNull();
    expect(screen.getByTestId('checkout-who-each-pays').props.accessibilityState?.selected).toBe(true);
    const cash = screen.getByTestId('checkout-cash');
    expect(cash.props.value).toBe(true);
    expect(cash.props.disabled).toBe(true);
  });

  it("shows the server's line for the pitch at the venue, and nothing by card", async () => {
    await render(<CheckoutView {...props()} />);
    expect(screen.getByText('You pay €4.00 in cash at the venue.')).toBeTruthy();
    expect(screen.queryByText(/Service fee/)).toBeNull();
    expect(screen.queryByText(/€0\.00/)).toBeNull();
    expect(screen.queryByTestId('checkout-guarantee')).toBeNull();
  });

  it('no half pitch, Losers pay, credit or cancellation line', async () => {
    await render(<CheckoutView {...props()} />);
    expect(screen.queryByTestId('checkout-kind-half')).toBeNull();
    expect(screen.queryByTestId('checkout-losers-pay')).toBeNull();
    expect(screen.queryByTestId('checkout-credit')).toBeNull();
    expect(screen.queryByTestId('checkout-cancellation')).toBeNull();
  });

  it('Book sends Pay for myself, whole pitch, cash, no credit', async () => {
    const p = props();
    await render(<CheckoutView {...p} />);
    expect(payButton().props.accessibilityState?.disabled).toBe(false);
    expect(within(payButton()).getByText('Book')).toBeTruthy();
    await fireEvent.press(payButton());
    expect(p.onPay).toHaveBeenCalledWith({
      mode: 'each_pays_responsible',
      kind: 'whole',
      pitchIds: pitchesFixture()[0].pitch_ids,
      pay: { method: 'cash', acceptNonRefundable: false, useCredit: false },
    });
  });

  it('a player in debt still cannot book there', async () => {
    const data = checkoutDataFixture({ ...demoQuoteV2Fixture(), in_debt: true });
    await render(<CheckoutView {...props({}, data)} />);
    expect(payButton().props.accessibilityState?.disabled).toBe(true);
  });
});
