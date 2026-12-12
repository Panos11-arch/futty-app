import { holdRanOutLine, payErrorLine, payForSlot, payShare, type PaymentSheet } from './booking-checkout';
import { isShareInFlight, resetSharesInFlight } from './payment-in-flight';
import { primeRules } from './rules.fixtures';

const mockBookSlot = jest.fn();
const mockListShares = jest.fn();
const mockCreateSharePayment = jest.fn();
jest.mock('@/lib/booking-actions', () => ({ bookSlot: (...a: unknown[]) => mockBookSlot(...a) }));
jest.mock('@/lib/booking-shares', () => ({
  listBookingShares: (...a: unknown[]) => mockListShares(...a),
  createSharePayment: (...a: unknown[]) => mockCreateSharePayment(...a),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const slot = { venueId: 'v1', day: '2026-11-16', start: '19:00', end: '20:00', format: '5-a-side', playersPerSide: 5 as const };
const card = { method: 'card' as const, acceptNonRefundable: false, useCredit: false };

function sheet(present: Awaited<ReturnType<PaymentSheet['present']>> = {}): PaymentSheet & {
  init: jest.Mock;
  present: jest.Mock;
} {
  return { init: jest.fn().mockResolvedValue({}), present: jest.fn().mockResolvedValue(present) };
}

beforeEach(() => {
  jest.resetAllMocks();
  resetSharesInFlight();
  mockBookSlot.mockResolvedValue({ data: { id: 'b1', amount_cents: 6000 }, error: null });
  mockListShares.mockResolvedValue({
    data: [{ id: 's1', profile_id: 'u1', is_booker: true, status: 'pending', amount_cents: 6550 }],
    error: null,
  });
  mockCreateSharePayment.mockResolvedValue({ data: { clientSecret: 'pi_secret' }, error: null });
});

describe('payForSlot', () => {
  it.each(['pay_all', 'each_pays_responsible', 'each_pays_own_spot'] as const)(
    'books with the chosen mode %s, then pays the booker’s own share',
    async (mode) => {
      const s = sheet();
      const outcome = await payForSlot({ slot, mode, pay: card, bookingId: null }, s);
      expect(mockBookSlot).toHaveBeenCalledWith({ ...slot, mode });
      expect(mockCreateSharePayment).toHaveBeenCalledWith('s1', card);
      expect(s.init).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentClientSecret: 'pi_secret' }));
      // Bug hunt 1a, bug 18: Cyprus, not United States.
      expect(s.init).toHaveBeenCalledWith(expect.objectContaining({ defaultBillingDetails: { address: { country: 'CY' } } }));
      expect(outcome).toEqual({ status: 'paid', bookingId: 'b1' });
    },
  );

  it('passes cash, credit and the non-refundable acceptance to the server', async () => {
    const pay = { method: 'cash' as const, acceptNonRefundable: true, useCredit: false };
    await payForSlot({ slot, mode: 'each_pays_own_spot', pay, bookingId: null }, sheet());
    expect(mockCreateSharePayment).toHaveBeenCalledWith('s1', pay);
  });

  it('B1d: Losers pay reaches the booking', async () => {
    await payForSlot({ slot, mode: 'pay_all', kind: 'half', losersPay: true, pay: card, bookingId: null }, sheet());
    expect(mockBookSlot).toHaveBeenCalledWith({ ...slot, mode: 'pay_all', kind: 'half', losersPay: true });
  });

  it('a retry reuses the booking it already made', async () => {
    await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: 'b1' }, sheet());
    expect(mockBookSlot).not.toHaveBeenCalled();
    expect(mockListShares).toHaveBeenCalledWith('b1');
  });

  it('closing the sheet keeps the booking for a retry', async () => {
    const outcome = await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: null }, sheet({ error: { code: 'Canceled', message: 'x' } }));
    expect(outcome).toEqual({ status: 'cancelled', bookingId: 'b1' });
  });

  it('a refused booking shows the server’s reason and keeps no booking', async () => {
    mockBookSlot.mockResolvedValue({ data: null, error: { message: 'slot_full' } });
    const outcome = await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: null }, sheet());
    expect(outcome).toEqual({ status: 'error', message: expect.stringMatching(/filled up/), bookingId: null });
  });

  it('a closed payment window drops the booking so the next tap books again', async () => {
    mockCreateSharePayment.mockResolvedValue({ data: null, error: new Error('payment_window_closed') });
    const outcome = await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: 'b1' }, sheet());
    expect(outcome).toMatchObject({ status: 'error', bookingId: null });
  });

  it.each(['authorized', 'paid'])('a booker share already %s counts as paid', async (status) => {
    mockListShares.mockResolvedValue({ data: [{ id: 's1', is_booker: true, status }], error: null });
    const s = sheet();
    expect(await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: 'b1' }, s)).toEqual({ status: 'paid', bookingId: 'b1' });
    expect(mockCreateSharePayment).not.toHaveBeenCalled();
  });

  it.each(['refunded', 'covered'])('a booker share that is %s is an error and stays on checkout', async (status) => {
    mockListShares.mockResolvedValue({ data: [{ id: 's1', is_booker: true, status }], error: null });
    const outcome = await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: 'b1' }, sheet());
    expect(outcome).toEqual({ status: 'error', message: "This booking can't be paid now. Tap Pay to rebook.", bookingId: null });
    expect(mockCreateSharePayment).not.toHaveBeenCalled();
  });

  it('a free venue is booked with nothing to pay', async () => {
    mockBookSlot.mockResolvedValue({ data: { id: 'b2', amount_cents: 0 }, error: null });
    const s = sheet();
    expect(await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: null }, s)).toEqual({ status: 'paid', bookingId: 'b2' });
    expect(s.init).not.toHaveBeenCalled();
  });
});

describe('payShare', () => {
  it('saves the card when there is nothing to charge', async () => {
    mockCreateSharePayment.mockResolvedValue({ data: { setupIntentClientSecret: 'seti_secret' }, error: null });
    const s = sheet();
    expect(await payShare('s1', card, s)).toEqual({ status: 'paid' });
    expect(s.init).toHaveBeenCalledWith(expect.objectContaining({ setupIntentClientSecret: 'seti_secret' }));
  });

  // A player in debt can't choose cash, but card still works (spec 13
  // "Cash, debt and venue credit"); any other refusal keeps its own line.
  it('a debtor who chose cash: settle first, or pay by card', async () => {
    mockCreateSharePayment.mockResolvedValue({ data: null, error: new Error('player_in_debt') });
    expect(await payShare('s1', { ...card, method: 'cash' }, sheet())).toEqual({
      status: 'error',
      message: 'Settle what you owe first, or pay by card.',
      code: 'player_in_debt',
    });
  });

  it('a debtor refused by card: card is not offered as the way out', async () => {
    mockCreateSharePayment.mockResolvedValue({ data: null, error: new Error('player_in_debt') });
    const outcome = await payShare('s1', card, sheet());
    expect(outcome).toMatchObject({ status: 'error', code: 'player_in_debt' });
    expect((outcome as { message: string }).message).not.toMatch(/pay by card/);
  });

  // Phone test, 11 December: Stripe's sheet said Done, the webhook comes
  // later. The app remembers the share so no screen offers Pay again.
  it('remembers the share as in flight once Stripe’s sheet succeeds', async () => {
    expect(await payShare('s1', card, sheet())).toEqual({ status: 'paid' });
    expect(isShareInFlight('s1')).toBe(true);
  });

  it('remembers it too when the server says Stripe already has it', async () => {
    mockCreateSharePayment.mockResolvedValue({ data: null, error: new Error('already_paid') });
    const outcome = await payShare('s1', card, sheet());
    expect(outcome).toMatchObject({ status: 'error', code: 'already_paid' });
    expect(isShareInFlight('s1')).toBe(true);
  });

  it('remembers nothing when the sheet is closed or fails', async () => {
    await payShare('s1', card, sheet({ error: { code: 'Canceled', message: 'closed' } }));
    await payShare('s1', card, sheet({ error: { code: 'Failed', message: 'Card declined' } }));
    expect(isShareInFlight('s1')).toBe(false);
  });

  it('remembers nothing when the server settled it itself (no Stripe sheet)', async () => {
    mockCreateSharePayment.mockResolvedValue({ data: {}, error: null });
    expect(await payShare('s1', card, sheet())).toEqual({ status: 'paid' });
    expect(isShareInFlight('s1')).toBe(false);
  });

  // Re-check N1: never Stripe's own text, a plain line from its codes.
  it('shows a plain line, never Stripe’s message, when the sheet fails', async () => {
    expect(await payShare('s1', card, sheet({ error: { code: 'Failed', message: 'Card declined' } }))).toEqual({
      status: 'error',
      message: "The payment didn't go through. Try again.",
    });
    expect(
      await payShare('s1', card, sheet({ error: { code: 'Failed', message: 'raw', stripeErrorCode: 'card_declined' } })),
    ).toEqual({ status: 'error', message: 'Your card was declined. Try another card.' });
  });
});

describe('payForSlot: Booking v2 (B2)', () => {
  it('books the chosen pitch and kind, then pays the booker’s share', async () => {
    const outcome = await payForSlot(
      { slot, mode: 'pay_all', kind: 'whole', pitchIds: ['p2'], pay: card, bookingId: null },
      sheet(),
    );
    expect(mockBookSlot).toHaveBeenCalledWith({ ...slot, mode: 'pay_all', kind: 'whole', pitchIds: ['p2'] });
    expect(outcome).toEqual({ status: 'paid', bookingId: 'b1' });
  });

  it('a pitch taken just now: "Pitch 2 is no longer free. Pick another." and the list must reload', async () => {
    mockBookSlot.mockResolvedValue({ data: null, error: { message: 'pitch_not_free', details: 'Pitch 2' } });
    const outcome = await payForSlot(
      { slot, mode: 'pay_all', kind: 'whole', pitchIds: ['p2'], pay: card, bookingId: null },
      sheet(),
    );
    expect(outcome).toEqual({
      status: 'error',
      message: 'Pitch 2 is no longer free. Pick another.',
      bookingId: null,
      pitchTaken: true,
    });
  });
});

describe('payForSlot: Gipedo Pano (P8)', () => {
  it('books for the chosen team, then holds the captain’s card', async () => {
    const s = sheet();
    const outcome = await payForSlot({ slot, mode: 'gipedo_pano', teamId: 't1', pay: card, bookingId: null }, s);
    expect(mockBookSlot).toHaveBeenCalledWith({ ...slot, mode: 'gipedo_pano', teamId: 't1' });
    expect(mockCreateSharePayment).toHaveBeenCalledWith('s1', card);
    expect(outcome).toEqual({ status: 'paid', bookingId: 'b1' });
  });
});

// Pay fails without a word (30 November): every Pay error is one line of at
// most 10 words, saying what happened and what to do.
describe('payForSlot: Pay errors', () => {
  it("already booked here at that time (duplicate_booking): the slot's time and a way to My bookings; no card sheet", async () => {
    mockBookSlot.mockResolvedValue({ data: null, error: { message: 'duplicate_booking' } });
    const s = sheet();
    const outcome = await payForSlot({ slot: { ...slot, start: '18:00:00', end: '19:00:00' }, mode: 'pay_all', pay: card, bookingId: null }, s);
    expect(outcome).toEqual({
      status: 'error',
      message: 'You already have an 18:00 booking here. See My bookings.',
      bookingId: null,
      link: 'my-bookings',
    });
    expect(s.init).not.toHaveBeenCalled();
    expect(s.present).not.toHaveBeenCalled();
    expect(mockCreateSharePayment).not.toHaveBeenCalled();
  });

  it.each([
    ['08:00', 'an'],
    ['11:30', 'an'],
    ['18:00', 'an'],
    ['19:00', 'a'],
    ['20:00', 'a'],
    ['10:00', 'a'],
  ])('duplicate_booking at %s reads "%s"', async (start, article) => {
    mockBookSlot.mockResolvedValue({ data: null, error: { message: 'duplicate_booking' } });
    const outcome = await payForSlot({ slot: { ...slot, start }, mode: 'each_pays_own_spot', pay: card, bookingId: null }, sheet());
    expect(outcome).toMatchObject({ message: `You already have ${article} ${start} booking here. See My bookings.` });
  });

  it.each(['payment_window_closed', 'booking_cancelled'])(
    'the held booking was released (%s): "Your hold ran out. Choose again." and no booking to resume',
    async (code) => {
      mockCreateSharePayment.mockResolvedValue({ data: null, error: new Error(code) });
      const s = sheet();
      const outcome = await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: 'b1' }, s);
      expect(outcome).toEqual({ status: 'error', message: holdRanOutLine(), bookingId: null, holdRanOut: true });
      expect(holdRanOutLine()).toBe('Your hold ran out. Choose again.');
      expect(s.present).not.toHaveBeenCalled();
    },
  );

  it("the held booking's share was cancelled (released): the hold ran out", async () => {
    mockListShares.mockResolvedValue({ data: [{ id: 's1', is_booker: true, status: 'cancelled' }], error: null });
    const outcome = await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: 'b1' }, sheet());
    expect(outcome).toEqual({ status: 'error', message: holdRanOutLine(), bookingId: null, holdRanOut: true });
    expect(mockCreateSharePayment).not.toHaveBeenCalled();
  });

  it('a long server message is cut to one short line on Pay', async () => {
    mockBookSlot.mockResolvedValue({ data: null, error: { message: 'six_a_side_not_allowed' } });
    const outcome = await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: null }, sheet());
    expect(outcome).toEqual({ status: 'error', message: "6 v 6 isn't offered here. Book 5 v 5.", bookingId: null });
  });
});

describe('payErrorLine: every Pay refusal in at most 10 words', () => {
  // book_slot's refusals (20261124120000_pay_b1d_losers_pay_rules.sql), the
  // Gipedo Pano ones it passes on, share_payment_plan's (20261124110000) and
  // create-share-payment's own.
  const CODES = [
    'not_authenticated', 'venue_not_found', 'venue_not_live', 'slot_in_past', 'beyond_booking_window', 'invalid_pitches',
    'invalid_time_range', 'slot_not_on_grid', 'venue_closed', 'outside_opening_hours', 'invalid_format',
    'invalid_players_per_side', 'six_a_side_not_allowed', 'mode_required', 'invalid_payment_mode', 'invalid_booking_kind',
    'half_pitch_not_available', 'losers_pay_needs_way_to_pay', 'just_my_spot_removed', 'losers_pay_half_pitch_only',
    'losers_pay_too_far_ahead', 'losers_pay_too_soon', 'team_required', 'not_captain', 'gipedo_too_far_ahead',
    'gipedo_too_soon', 'price_not_set', 'slot_blocked', 'pitch_not_free', 'slot_full', 'invalid_pitch_choice',
    'cash_whole_pitch_only', 'collection_started', 'credit_needs_card', 'credit_not_allowed', 'credit_not_allowed_legacy',
    'no_credit_at_venue', 'non_refundable_not_accepted', 'not_your_share', 'player_in_debt', 'saved_card_required',
    'share_not_found', 'share_not_pending', 'side_not_found', 'already_paid', 'amount_mismatch', 'share_changed',
    'invalid_request', 'overloaded', 'db_unavailable', 'something_new',
  ];
  const words = (line: string) => line.split(/\s+/).filter((w) => /[A-Za-z0-9€]/.test(w)).length;

  it.each([false, true])('rules loaded: %s', (loaded) => {
    if (loaded) primeRules();
    for (const code of CODES) {
      const line = payErrorLine(code, code === 'pitch_not_free' ? 'Pitch 2' : null);
      expect([code, words(line) <= 10]).toEqual([code, true]);
      expect([code, line.trim().length > 0]).toEqual([code, true]);
    }
  });

  it('keeps the shared wording where it is already short', () => {
    expect(payErrorLine('pitch_not_free', 'Pitch 2')).toBe('Pitch 2 is no longer free. Pick another.');
    expect(payErrorLine('slot_full', null)).toBe('That slot just filled up. Pick another one.');
  });
});
