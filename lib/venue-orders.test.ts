// P3b: the order screens' side of P3a's server. Every amount on screen is the
// server's: spec 13's worked example (€5.00 of items, €0.33 service fee,
// €5.33 paid) is shown exactly as the quote returns it, and the app never
// sends a price, fee or total.
import type { PaymentSheet } from '@/lib/booking-checkout';
import {
  addToBasket,
  basketCount,
  basketItems,
  basketLine,
  bookingMenuRoute,
  cancelBackLine,
  cancelLine,
  fetchBookingMenu,
  fetchTodayGamesHere,
  gameLine,
  itemsText,
  keepOrderable,
  lineName,
  linePrice,
  orderErrorLine,
  payLabel,
  payOrder,
  quoteOrder,
  refundedLine,
  sentLine,
  slotCode,
  takeFromBasket,
  tileIcon,
  type MyOrder,
  type OrderMenuItem,
} from '@/lib/venue-orders';

const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    from: (...a: unknown[]) => mockFrom(...a),
  },
}));

beforeEach(() => {
  mockRpc.mockReset();
  mockInvoke.mockReset();
  mockFrom.mockReset();
});

// 18:00 kickoff on Sat 12 Dec 2026 in Cyprus (UTC+2).
const KICKOFF = '2026-12-12T16:00:00.000Z';
const moments = {
  free_until: '2026-12-12T09:42:00.000Z', // 11:42 Cyprus
  fee_until: '2026-12-12T10:00:00.000Z', // 12:00 Cyprus, a 6-hour cutoff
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
    created_at: '2026-12-12T09:00:00.000Z',
    paid_at: '2026-12-12T09:00:00.000Z',
    done_at: null,
    cancelled_at: null,
    refund_reason: null,
    refund_cents: 0,
    refund_state: null,
    items: [
      { name: 'Water 500 ml', price_cents: 100, quantity: 2 },
      { name: 'Frappé', price_cents: 300, quantity: 1 },
    ],
    cancellation_moments: moments,
    ...patch,
  };
}

describe('the grid', () => {
  it('codes the slots row letter then column: A1, A2, A3, B1…', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => slotCode(i))).toEqual(['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1']);
    expect(slotCode(77)).toBe('Z3');
    expect(slotCode(78)).toBe('AA1');
  });

  it('picks a picture from the category or name, the cup otherwise', () => {
    expect(tileIcon({ name: 'Halloumi wrap', category: 'Food' })).toBe('fork.knife');
    // Bug hunt 1a, bug 33: food never has the shopping bag.
    expect(tileIcon({ name: 'Πατατάκια', category: null })).toBe('fork.knife');
    expect(tileIcon({ name: 'Croissant', category: null })).toBe('fork.knife');
    expect(tileIcon({ name: 'Blueberry Muffin', category: null })).toBe('fork.knife');
    expect(tileIcon({ name: 'Chocolate Cookie', category: null })).toBe('fork.knife');
    expect(tileIcon({ name: 'Avocado Toast', category: null })).toBe('fork.knife');
    expect(tileIcon({ name: 'Frappé', category: 'Drinks' })).toBe('cup.and.saucer.fill');
    expect(tileIcon({ name: 'Something', category: null })).toBe('cup.and.saucer.fill');
  });
});

describe('the basket', () => {
  it('adds and takes off one at a time, and counts things, not money', () => {
    let basket = addToBasket({}, 'water');
    basket = addToBasket(basket, 'water');
    basket = addToBasket(basket, 'frappe');
    expect(basket).toEqual({ water: 2, frappe: 1 });
    expect(basketCount(basket)).toBe(3);
    basket = takeFromBasket(basket, 'frappe');
    expect(basket).toEqual({ water: 2 });
    expect(takeFromBasket(basket, 'nothing')).toEqual({ water: 2 });
  });

  it('sends only ids and quantities', () => {
    expect(basketItems({ water: 2, frappe: 1 })).toEqual([
      { item_id: 'water', quantity: 2 },
      { item_id: 'frappe', quantity: 1 },
    ]);
  });

  it('drops what is no longer orderable when the menu is read again', () => {
    const items = [
      { id: 'water', orderable: true },
      { id: 'beer', orderable: false },
    ] as OrderMenuItem[];
    expect(keepOrderable({ water: 2, beer: 1, gone: 1 }, items)).toEqual({ water: 2 });
  });

  it('asks the server for the quote with the basket only', async () => {
    mockRpc.mockResolvedValue({ data: { total_cents: 533 }, error: null });
    await quoteOrder('b1', 'after_match', { water: 2 });
    expect(mockRpc).toHaveBeenCalledWith('venue_order_quote', {
      p_booking_id: 'b1',
      p_timing: 'after_match',
      p_items: [{ item_id: 'water', quantity: 2 }],
    });
  });
});

describe('words, with the server’s amounts (spec 13: €5.00 → €0.33)', () => {
  it('the bottom bar and Pay', () => {
    expect(basketLine(2, { items_cents: 500, service_fee_cents: 33 })).toBe('2 items €5.00 + service fee €0.33');
    expect(basketLine(1, { items_cents: 500, service_fee_cents: 33 })).toBe('1 item €5.00 + service fee €0.33');
    expect(payLabel(533, 'after_match')).toBe('Pay €5.33 · after the match');
    expect(payLabel(533, 'before_kickoff')).toBe('Pay €5.33 · before kickoff');
  });

  it('a line, its price as sent, and the staff’s one line', () => {
    const lines = order().items;
    expect(lineName(lines[0])).toBe('2 × Water 500 ml');
    expect(linePrice(lines[0])).toBe('€1.00 each');
    expect(linePrice(lines[1])).toBe('€3.00');
    expect(itemsText(lines)).toBe('2 × Water 500 ml, 1 × Frappé');
  });

  it('the cancellation line follows the booking’s moments', () => {
    const tail = '. A cancelled game refunds the order.';
    expect(cancelLine(moments, KICKOFF, new Date('2026-12-12T09:00:00Z'))).toBe(
      `Cancelling follows the booking: free until 11:42${tail}`,
    );
    expect(cancelLine(moments, KICKOFF, new Date('2026-12-12T09:50:00Z'))).toBe(
      `Cancelling follows the booking: €0.50 fee until 12:00${tail}`,
    );
    expect(cancelLine(moments, KICKOFF, new Date('2026-12-12T11:00:00Z'))).toBe(
      `Cancelling follows the booking: no refund now${tail}`,
    );
    expect(cancelLine(null, KICKOFF, new Date())).toBeNull();
  });

  it('what Cancel order gives back: the order’s total, the card part less the fee, or nothing', () => {
    expect(cancelBackLine(order(), KICKOFF, new Date('2026-12-12T09:00:00Z'))).toBe('You get €5.33 back to your card.');
    expect(cancelBackLine(order(), KICKOFF, new Date('2026-12-12T09:50:00Z'))).toBe(
      'You get €4.83 back to your card. The €0.50 fee is kept.',
    );
    expect(cancelBackLine(order(), KICKOFF, new Date('2026-12-12T11:00:00Z'))).toBe(
      "It's past the cutoff, so nothing comes back.",
    );
    expect(cancelBackLine(order({ done_at: '2026-12-12T10:00:00Z', cancellation_moments: null }), KICKOFF, new Date())).toBeNull();
  });

  it('a cancelled order says what came back', () => {
    expect(refundedLine(order())).toBeNull();
    expect(refundedLine(order({ status: 'cancelled', refund_cents: 533, refund_state: 'done' }))).toBe('Refunded €5.33');
    expect(refundedLine(order({ status: 'cancelled', refund_cents: 533, refund_state: 'due' }))).toBe(
      '€5.33 on its way back to the card',
    );
    expect(refundedLine(order({ status: 'cancelled', refund_cents: 0 }))).toBe('Cancelled, no refund');
  });

  it('the game’s line and Order sent’s first line', () => {
    const game = { venueName: 'Demo Arena', pitch: 'Pitch 2', day: '2026-12-12', start: '18:00', kickoffAt: KICKOFF };
    expect(gameLine(game)).toBe('Demo Arena · Pitch 2, Sat 12 Dec 18:00');
    expect(sentLine(game, 'after_match')).toBe('Demo Arena has your order for after the match on Pitch 2, Sat 12 Dec.');
    expect(sentLine({ ...game, pitch: null }, 'before_kickoff')).toBe('Demo Arena has your order for before kickoff, Sat 12 Dec.');
  });

  it('each refusal in words; an unknown one as a retry', () => {
    expect(orderErrorLine('alcohol_not_sold_in_app')).toBe('Alcohol is ordered at the bar.');
    expect(orderErrorLine('order_too_small')).toBe('Add a little more to order.');
    expect(orderErrorLine('order_paid_out')).toBe("Already in a payout, so it can't be refunded.");
    expect(orderErrorLine('no_booking_today')).toBe('You need a booking here today to order.');
    expect(orderErrorLine('something_new')).toBe('Something went wrong. Try again.');
  });
});

describe('paying', () => {
  const sheet = (present: Awaited<ReturnType<PaymentSheet['present']>> = {}) => ({
    init: jest.fn(() => Promise.resolve({})),
    present: jest.fn(() => Promise.resolve(present)),
  });
  const payment = {
    orderId: 'o1',
    clientSecret: 'pi_secret',
    customerId: 'cus',
    ephemeralKey: 'ek',
    itemsCents: 500,
    serviceFeeCents: 33,
    totalCents: 533,
    venueName: 'Demo Arena',
  };

  it('sends only the booking, timing and ids; then the sheet', async () => {
    mockInvoke.mockResolvedValue({ data: payment, error: null });
    const s = sheet();
    expect(await payOrder('b1', 'after_match', { water: 2, frappe: 1 }, s)).toEqual({ status: 'paid', orderId: 'o1' });
    expect(mockInvoke).toHaveBeenCalledWith('create-order-payment', {
      body: {
        bookingId: 'b1',
        timing: 'after_match',
        items: [
          { itemId: 'water', quantity: 2 },
          { itemId: 'frappe', quantity: 1 },
        ],
      },
    });
    expect(s.init).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentClientSecret: 'pi_secret', merchantDisplayName: 'Futty' }));
  });

  it('a closed sheet is not an error', async () => {
    mockInvoke.mockResolvedValue({ data: payment, error: null });
    expect(await payOrder('b1', 'after_match', { water: 1 }, sheet({ error: { code: 'Canceled', message: '' } }))).toEqual({
      status: 'cancelled',
      orderId: 'o1',
    });
  });

  it('a refusal in words, with no sheet', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('ordering_closed') });
    const s = sheet();
    expect(await payOrder('b1', 'after_match', { water: 1 }, s)).toEqual({
      status: 'error',
      message: 'Ordering has closed for this game.',
    });
    expect(s.init).not.toHaveBeenCalled();
  });
});

describe('who sees the menu card', () => {
  function shares(rows: unknown[]) {
    const query: Record<string, jest.Mock> = {};
    const chain = () => query;
    for (const name of ['select', 'eq', 'in']) query[name] = jest.fn(chain);
    (query as unknown as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
    mockFrom.mockReturnValue(query);
    return query;
  }

  it('the player’s confirmed games at this venue on today’s Cyprus date, once each, by kickoff', async () => {
    const query = shares([
      { venue_bookings: { id: 'b2', start_time: '20:00:00' } },
      { venue_bookings: { id: 'b1', start_time: '18:00:00' } },
      { venue_bookings: { id: 'b1', start_time: '18:00:00' } },
    ]);
    // 23:30 UTC on 11 Dec is already 12 Dec in Cyprus.
    const games = await fetchTodayGamesHere('me', 'v1', new Date('2026-12-11T23:30:00Z'));
    expect(games).toEqual([
      { bookingId: 'b1', start: '18:00' },
      { bookingId: 'b2', start: '20:00' },
    ]);
    expect(mockFrom).toHaveBeenCalledWith('booking_payment_shares');
    expect(query.eq).toHaveBeenCalledWith('venue_bookings.booking_day', '2026-12-12');
    expect(query.eq).toHaveBeenCalledWith('venue_bookings.venue_id', 'v1');
    expect(query.eq).toHaveBeenCalledWith('profile_id', 'me');
  });

  it('none without a booking there today', async () => {
    shares([]);
    expect(await fetchTodayGamesHere('me', 'v1', new Date())).toEqual([]);
  });
});

describe('the booking’s Menu button', () => {
  const today = new Date('2026-12-11T10:00:00Z');
  const booking = (over: Partial<{ id: string; status: string; booking_day: string }> = {}) => ({
    id: 'b1',
    status: 'confirmed',
    booking_day: '2026-12-11',
    ...over,
  });
  const item = { id: 'i1', name: 'Espresso', category: 'Coffee', description: null, price_cents: 200, photo_path: null, dietary_tags: null, is_alcohol: false, orderable: true };
  const menu = (reason: string | null, items = [item]) => ({
    data: { booking_id: 'b1', venue_id: 'v1', venue_name: 'Demo Arena', can_order_before_kickoff: reason === null, can_order_after_match: reason === null, reason, items },
    error: null,
  });

  beforeEach(() => mockRpc.mockReset());

  it('the game day, as the server says: the order menu with the booking', async () => {
    mockRpc.mockResolvedValue(menu(null));
    const found = await fetchBookingMenu(booking(), 'v1', today);
    expect(mockRpc).toHaveBeenCalledWith('venue_order_menu', { p_booking_id: 'b1' });
    expect(found).toEqual({ mode: 'order', venueId: 'v1' });
    expect(bookingMenuRoute(found!, 'b1')).toEqual({ pathname: '/venue/menu', params: { venueId: 'v1', bookingId: 'b1' } });
  });

  it('the game day but the server refuses for now (demo, debt): still the order menu, which says why', async () => {
    mockRpc.mockResolvedValue(menu('player_in_debt'));
    expect(await fetchBookingMenu(booking(), 'v1', today)).toEqual({ mode: 'order', venueId: 'v1' });
  });

  it('another day: the read-only menu, without the booking', async () => {
    mockRpc.mockResolvedValue(menu('no_booking_today'));
    const found = await fetchBookingMenu(booking({ booking_day: '2026-12-14' }), 'v1', today);
    expect(found).toEqual({ mode: 'readOnly', venueId: 'v1' });
    expect(bookingMenuRoute(found!, 'b1')).toEqual({ pathname: '/venue/menu', params: { venueId: 'v1' } });
  });

  it('none for a cancelled or unconfirmed booking, or a past day, without asking the server', async () => {
    expect(await fetchBookingMenu(booking({ status: 'cancelled' }), 'v1', today)).toBeNull();
    expect(await fetchBookingMenu(booking({ status: 'pending' }), 'v1', today)).toBeNull();
    expect(await fetchBookingMenu(booking({ booking_day: '2026-12-10' }), 'v1', today)).toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('none once the game is over: the server has closed ordering for the day', async () => {
    mockRpc.mockResolvedValue(menu('ordering_closed'));
    expect(await fetchBookingMenu(booking(), 'v1', today)).toBeNull();
  });

  it('none for a venue with no published menu, or when the server can’t say', async () => {
    mockRpc.mockResolvedValue(menu(null, []));
    expect(await fetchBookingMenu(booking(), 'v1', today)).toBeNull();
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_in_booking' } });
    expect(await fetchBookingMenu(booking(), 'v1', today)).toBeNull();
    mockRpc.mockRejectedValue(new Error('offline'));
    expect(await fetchBookingMenu(booking(), 'v1', today)).toBeNull();
  });
});
