import { fireEvent, render, screen } from '@testing-library/react-native';

import { BookingOrders } from '@/components/booking/booking-orders';
import { loadWithFile } from '@/components/ui/test-utils';
import type { MyOrder } from '@/lib/venue-orders';

// P3b: the order on the booking (spec 13: "an order follows the booking's
// cancellation policy"). Cancel order's confirm says what comes back, from
// the server's moments and the order's own total; a done order can't be
// cancelled.

loadWithFile(BookingOrders);

const mockRpc = jest.fn();
const mockInvoke = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
  },
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const KICKOFF = '2026-12-12T16:00:00.000Z';
const moments = {
  free_until: '2026-12-12T09:42:00.000Z',
  fee_until: '2026-12-12T10:00:00.000Z',
  fee_cents: 50,
  card_back_cents: 483,
  credit_back_cents: 0,
};

function order(patch: Partial<MyOrder> = {}): MyOrder {
  return {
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
    items: [{ name: 'Water 500 ml', price_cents: 100, quantity: 2 }],
    cancellation_moments: moments,
    ...patch,
  };
}

let orders: MyOrder[];
beforeEach(() => {
  mockRpc.mockReset();
  mockInvoke.mockReset();
  orders = [order()];
  mockRpc.mockImplementation(() => Promise.resolve({ data: orders, error: null }));
});

describe('BookingOrders', () => {
  it('nothing without orders', async () => {
    orders = [];
    await render(<BookingOrders bookingId="b1" kickoffAt={KICKOFF} now={new Date('2026-12-12T09:00:00Z')} />);
    expect(mockRpc).toHaveBeenCalledWith('my_venue_orders', { p_booking_id: 'b1' });
    expect(screen.queryByTestId('booking-orders')).toBeNull();
  });

  it('the order, its rule, and Cancel order in the free hour: everything back', async () => {
    mockInvoke.mockResolvedValue({ data: { orderId: 'o1', refundCents: 533, refunded: true }, error: null });
    await render(<BookingOrders bookingId="b1" kickoffAt={KICKOFF} now={new Date('2026-12-12T09:00:00Z')} />);
    const card = await screen.findByTestId('my-order-o1');
    expect(card).toHaveTextContent(/Order for after the match/);
    expect(card).toHaveTextContent(/2 × Water 500 ml.*Service fee€0\.33.*Paid in the app€5\.33/);
    expect(screen.getByTestId('my-order-o1-rule')).toHaveTextContent(
      'Cancelling follows the booking: free until 11:42. A cancelled game refunds the order.',
    );
    await fireEvent.press(screen.getByTestId('my-order-o1-cancel'));
    expect(screen.getByText('You get €5.33 back to your card.')).toBeTruthy();
    orders = [order({ status: 'cancelled', cancelled_at: '2026-12-12T09:01:00Z', refund_reason: 'free_hour', refund_cents: 533, refund_state: 'due', cancellation_moments: null })];
    await fireEvent.press(screen.getByText('Yes, cancel order'));
    expect(mockInvoke).toHaveBeenCalledWith('cancel-order', { body: { orderId: 'o1' } });
    expect(await screen.findByText('Order cancelled. €5.33 goes back to your card.')).toBeTruthy();
    expect(await screen.findByText('€5.33 on its way back to the card')).toBeTruthy();
    expect(screen.queryByTestId('my-order-o1-cancel')).toBeNull();
  });

  it('in the fee window the confirm says what is kept', async () => {
    await render(<BookingOrders bookingId="b1" kickoffAt={KICKOFF} now={new Date('2026-12-12T09:50:00Z')} />);
    await fireEvent.press(await screen.findByTestId('my-order-o1-cancel'));
    expect(screen.getByText('You get €4.83 back to your card. The €0.50 fee is kept.')).toBeTruthy();
  });

  it('a done order shows Done and can’t be cancelled', async () => {
    orders = [order({ done_at: '2026-12-12T09:30:00Z', cancellation_moments: null })];
    await render(<BookingOrders bookingId="b1" kickoffAt={KICKOFF} now={new Date('2026-12-12T09:50:00Z')} />);
    expect(await screen.findByTestId('my-order-o1')).toHaveTextContent(/Done/);
    expect(screen.queryByTestId('my-order-o1-cancel')).toBeNull();
  });

  it('a refusal in words', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('order_done') });
    await render(<BookingOrders bookingId="b1" kickoffAt={KICKOFF} now={new Date('2026-12-12T09:00:00Z')} />);
    await fireEvent.press(await screen.findByTestId('my-order-o1-cancel'));
    await fireEvent.press(screen.getByText('Yes, cancel order'));
    expect(await screen.findByText('The venue marked this order done.')).toBeTruthy();
  });
});
