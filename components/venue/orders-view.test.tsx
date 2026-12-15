import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { canRefund, OrdersView } from '@/components/venue/orders-view';
import type { OrdersForDay, StaffOrder } from '@/lib/venue-orders';

// P3b: the venue's "Orders · today" (spec 13 "In-app orders from the
// venue's menu"; the canvas's row 3). Every amount is the server's: the
// card shows the items total paid in the app (€5.00), and Refund order's
// confirm the order's total the player gets back (€5.33), never a sum.

loadWithFile(OrdersView);

const mockRpc = jest.fn();
const mockInvoke = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const NOW = new Date('2026-12-12T15:00:00Z'); // 17:00 in Cyprus

function order(patch: Partial<StaffOrder> = {}): StaffOrder {
  return {
    id: 'o1',
    booking_id: 'b1',
    venue_id: 'v1',
    timing: 'after_match',
    status: 'paid',
    items_cents: 500,
    service_fee_cents: 33,
    total_cents: 533,
    created_at: '2026-12-12T14:00:00Z',
    paid_at: '2026-12-12T14:00:00Z',
    done_at: null,
    cancelled_at: null,
    refund_reason: null,
    refund_cents: 0,
    refund_state: null,
    items: [
      { name: 'Water 500 ml', price_cents: 100, quantity: 2 },
      { name: 'Frappé', price_cents: 300, quantity: 1 },
    ],
    player_name: 'Andreas K.',
    pitch: 'Pitch 2',
    start_time: '18:00',
    paid_out: false,
    ...patch,
  };
}

let day: OrdersForDay;
beforeEach(() => {
  mockRpc.mockReset();
  mockInvoke.mockReset();
  day = { day: '2026-12-12', new_count: 1, orders: [order()] };
  mockRpc.mockImplementation((fn: string) => {
    if (fn === 'venue_orders_for_day') return Promise.resolve({ data: day, error: null });
    if (fn === 'venue_day_board') {
      return Promise.resolve({
        data: { bookings: [{ id: 'b1', start_time: '18:00:00', end_time: '19:00:00', format: '5-a-side' }] },
        error: null,
      });
    }
    return Promise.resolve({ data: '2026-12-12T15:01:00Z', error: null });
  });
});

describe('OrdersView', () => {
  it('reads today in Cyprus time, and shows one card per order with the new count', async () => {
    await render(<OrdersView venueId="v1" now={NOW} />);
    const card = await screen.findByTestId('order-o1');
    expect(mockRpc).toHaveBeenCalledWith('venue_orders_for_day', { p_venue_id: 'v1', p_day: '2026-12-12' });
    expect(screen.getByText('Orders · today')).toBeTruthy();
    expect(screen.getByText('1 new')).toBeTruthy();
    expect(card).toHaveTextContent(/Pitch 2 · after the match/);
    expect(card).toHaveTextContent(/~19:00/);
    expect(card).toHaveTextContent(/Andreas K\. · 5-a-side at 18:00/);
    expect(card).toHaveTextContent(/2 × Water 500 ml, 1 × Frappé/);
    expect(card).toHaveTextContent(/€5\.00 paid in the app/);
  });

  it('before kickoff: brought by kickoff', async () => {
    day.orders = [order({ timing: 'before_kickoff' })];
    await render(<OrdersView venueId="v1" now={NOW} />);
    expect(await screen.findByTestId('order-o1')).toHaveTextContent(/Pitch 2 · before kickoff.*18:00/);
  });

  it('no orders today', async () => {
    day = { day: '2026-12-12', new_count: 0, orders: [] };
    await render(<OrdersView venueId="v1" now={NOW} />);
    expect(await screen.findByText('No orders today.')).toBeTruthy();
    expect(screen.queryByText(/new$/)).toBeNull();
  });

  it('Mark as done, then Done', async () => {
    await render(<OrdersView venueId="v1" now={NOW} />);
    const done = await screen.findByTestId('order-o1-done');
    day = { ...day, new_count: 0, orders: [order({ done_at: '2026-12-12T15:01:00Z' })] };
    await fireEvent.press(done);
    expect(mockRpc).toHaveBeenCalledWith('venue_order_mark_done', { p_order_id: 'o1' });
    await waitFor(() => expect(screen.getByTestId('order-o1-is-done')).toHaveTextContent('Done'));
    expect(screen.queryByTestId('order-o1-done')).toBeNull();
  });

  it('Refund order: the confirm says what the player gets back and who pays Stripe’s fee', async () => {
    mockInvoke.mockResolvedValue({ data: { orderId: 'o1', refundCents: 533, refunded: true }, error: null });
    await render(<OrdersView venueId="v1" now={NOW} />);
    await fireEvent.press(await screen.findByTestId('order-o1-refund'));
    expect(
      screen.getByText("The player gets €5.33 back. Your venue pays Stripe's fee from its next payout."),
    ).toBeTruthy();
    day = { ...day, orders: [order({ status: 'cancelled', refund_cents: 533, refund_state: 'done', refund_reason: 'venue_refund' })] };
    await fireEvent.press(screen.getByText('Yes, refund order'));
    expect(mockInvoke).toHaveBeenCalledWith('refund-order', { body: { orderId: 'o1' } });
    expect(await screen.findByTestId('order-o1-refunded')).toHaveTextContent('Refunded €5.33');
    expect(screen.queryByTestId('order-o1-refund')).toBeNull();
  });

  it('a refusal in words', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('order_paid_out') });
    await render(<OrdersView venueId="v1" now={NOW} />);
    await fireEvent.press(await screen.findByTestId('order-o1-refund'));
    await fireEvent.press(screen.getByText('Yes, refund order'));
    expect(await screen.findByText("Already in a payout, so it can't be refunded.")).toBeTruthy();
  });

  it('Refund order only for a paid order with nothing back yet and not paid out', () => {
    expect(canRefund(order())).toBe(true);
    expect(canRefund(order({ done_at: '2026-12-12T15:01:00Z' }))).toBe(true);
    expect(canRefund(order({ paid_out: true }))).toBe(false);
    expect(canRefund(order({ status: 'cancelled', refund_cents: 533, refund_state: 'due' }))).toBe(false);
    // Cancelled after the cutoff with nothing back: the venue can still refund it.
    expect(canRefund(order({ status: 'cancelled', refund_cents: 0, refund_reason: 'late' }))).toBe(true);
  });

  it('today’s orders that didn’t load offer Try again', async () => {
    mockRpc.mockImplementation(() => Promise.resolve({ data: null, error: { message: 'boom' } }));
    await render(<OrdersView venueId="v1" now={NOW} />);
    expect(await screen.findByText("Couldn't load today's orders. Try again.")).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('orders-scroll').props.contentContainerStyle).padding).toBe(16);
  });

  // Bug hunt 15 December (venue 7): «Παραγγελίες · σήμερα» sat against the
  // screen's edge. The screen keeps the page's side margin, and scrolls.
  it.each(['loading', 'ready'])('%s: the heading and cards keep the page’s side margin, and the list scrolls', async (state) => {
    if (state === 'loading') mockRpc.mockImplementation(() => new Promise(() => {}));
    await render(<OrdersView venueId="v1" now={NOW} />);
    if (state === 'ready') await screen.findByText('Orders · today');
    const scroll = screen.getByTestId('orders-scroll');
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).padding).toBe(16);
    if (state === 'ready') expect(within(scroll).getByText('Orders · today')).toBeTruthy();
    else expect(within(scroll).getByTestId('orders-loading')).toBeTruthy();
  });
});
