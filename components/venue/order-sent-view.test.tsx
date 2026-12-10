import { fireEvent, render, screen } from '@testing-library/react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { OrderSentView } from '@/components/venue/order-sent-view';
import type { VenueOrder } from '@/lib/venue-orders';

// P3b: Order sent (the canvas's row 3): what was ordered, the service fee,
// the total paid and the cancellation line, every amount the server's
// (spec 13: €5.00 → €0.33 fee → €5.33).

loadWithFile(OrderSentView);

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const order: VenueOrder = {
  id: 'o1',
  booking_id: 'b1',
  venue_id: 'v1',
  timing: 'after_match',
  status: 'paid',
  items_cents: 500,
  service_fee_cents: 33,
  total_cents: 533,
  created_at: '2026-12-12T09:00:00Z',
  paid_at: '2026-12-12T09:00:00Z',
  done_at: null,
  cancelled_at: null,
  refund_reason: null,
  refund_cents: 0,
  refund_state: null,
  items: [
    { name: 'Water 500 ml', price_cents: 100, quantity: 2 },
    { name: 'Frappé', price_cents: 300, quantity: 1 },
  ],
};

describe('OrderSentView', () => {
  it('the order as the server has it', async () => {
    await render(
      <OrderSentView
        state={{
          status: 'ready',
          order,
          intro: 'Demo Arena has your order for after the match on Pitch 2, Sat 12 Dec.',
          cancelLine: 'Cancelling follows the booking: free until 18:42. A cancelled game refunds the order.',
        }}
        onBooking={jest.fn()}
        onRetry={jest.fn()}
      />,
    );
    expect(screen.getByText('Order sent')).toBeTruthy();
    expect(screen.getByTestId('order-sent-intro')).toHaveTextContent(
      'Demo Arena has your order for after the match on Pitch 2, Sat 12 Dec.',
    );
    expect(screen.getByText('2 × Water 500 ml')).toBeTruthy();
    expect(screen.getByText('€1.00 each')).toBeTruthy();
    expect(screen.getByText('1 × Frappé')).toBeTruthy();
    expect(screen.getByText('€3.00')).toBeTruthy();
    expect(screen.getByText('Service fee')).toBeTruthy();
    expect(screen.getByText('€0.33')).toBeTruthy();
    expect(screen.getByText('Paid in the app')).toBeTruthy();
    expect(screen.getByTestId('order-total')).toHaveTextContent('€5.33');
    expect(screen.getByTestId('order-sent-cancel')).toHaveTextContent(
      'Cancelling follows the booking: free until 18:42. A cancelled game refunds the order.',
    );
  });

  it('while the payment is confirmed, then if it isn’t yet', async () => {
    const onRetry = jest.fn();
    await render(<OrderSentView state={{ status: 'confirming' }} onBooking={jest.fn()} onRetry={onRetry} />);
    expect(screen.getByText('Confirming your payment…')).toBeTruthy();
    await screen.rerender(<OrderSentView state={{ status: 'not_confirmed' }} onBooking={jest.fn()} onRetry={onRetry} />);
    expect(screen.getByText('Payment not confirmed yet. Check again in a minute.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });

  it('See the booking', async () => {
    const onBooking = jest.fn();
    await render(<OrderSentView state={{ status: 'confirming' }} onBooking={onBooking} onRetry={jest.fn()} />);
    await fireEvent.press(screen.getByText('See the booking'));
    expect(onBooking).toHaveBeenCalled();
  });
});
