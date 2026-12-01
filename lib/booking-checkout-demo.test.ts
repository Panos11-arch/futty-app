// The demo venue (spec 13 "Demo venue"): Pay at venue is pay_demo_share on
// the server. No payment is created and Stripe's sheet never opens.
import { payErrorLine, payForSlot, payShare, type PaymentSheet } from './booking-checkout';
import { primeRules } from './rules.fixtures';

const mockBookSlot = jest.fn();
const mockListShares = jest.fn();
const mockCreateSharePayment = jest.fn();
const mockPayDemoShare = jest.fn();
jest.mock('@/lib/booking-actions', () => ({ bookSlot: (...a: unknown[]) => mockBookSlot(...a) }));
jest.mock('@/lib/booking-shares', () => ({
  listBookingShares: (...a: unknown[]) => mockListShares(...a),
  createSharePayment: (...a: unknown[]) => mockCreateSharePayment(...a),
  payDemoShare: (...a: unknown[]) => mockPayDemoShare(...a),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

primeRules();

const slot = { venueId: 'v1', day: '2026-11-16', start: '19:00', end: '20:00', format: '5-a-side', playersPerSide: 5 as const };
const atVenue = { method: 'cash' as const, acceptNonRefundable: false, useCredit: false };

function sheet(): PaymentSheet & { init: jest.Mock; present: jest.Mock } {
  return { init: jest.fn().mockResolvedValue({}), present: jest.fn().mockResolvedValue({}) };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockBookSlot.mockResolvedValue({ data: { id: 'b1', amount_cents: 4000 }, error: null });
  mockListShares.mockResolvedValue({
    data: [{ id: 's1', profile_id: 'u1', is_booker: true, status: 'pending', amount_cents: 0 }],
    error: null,
  });
  mockPayDemoShare.mockResolvedValue({ data: { id: 's1', status: 'paid' }, error: null });
});

describe('payForSlot at the demo venue', () => {
  it('books, then pays at the venue: no payment, no sheet', async () => {
    const s = sheet();
    const outcome = await payForSlot({ slot, mode: 'each_pays_responsible', kind: 'whole', pay: atVenue, bookingId: null, demo: true }, s);
    expect(mockBookSlot).toHaveBeenCalledWith({ ...slot, mode: 'each_pays_responsible', kind: 'whole' });
    expect(mockPayDemoShare).toHaveBeenCalledWith('s1');
    expect(mockCreateSharePayment).not.toHaveBeenCalled();
    expect(s.init).not.toHaveBeenCalled();
    expect(s.present).not.toHaveBeenCalled();
    expect(outcome).toEqual({ status: 'paid', bookingId: 'b1' });
  });

  it('a refusal comes back as its one line, the booking kept for the next tap', async () => {
    mockPayDemoShare.mockResolvedValue({ data: null, error: { message: 'demo_not_available' } });
    const outcome = await payForSlot({ slot, mode: 'each_pays_responsible', kind: 'whole', pay: atVenue, bookingId: null, demo: true }, sheet());
    expect(outcome).toEqual({ status: 'error', message: 'Not available at the demo venue.', bookingId: 'b1' });
  });

  it('a refusal from booking (half pitch, Losers pay, Pay for everyone) is the same line', async () => {
    mockBookSlot.mockResolvedValue({ data: null, error: { message: 'demo_not_available' } });
    const outcome = await payForSlot({ slot, mode: 'pay_all', kind: 'whole', pay: atVenue, bookingId: null, demo: true }, sheet());
    expect(outcome).toEqual({ status: 'error', message: 'Not available at the demo venue.', bookingId: null });
    expect(mockPayDemoShare).not.toHaveBeenCalled();
  });

  it('elsewhere, as before: a Stripe payment', async () => {
    mockCreateSharePayment.mockResolvedValue({ data: { clientSecret: 'pi_secret' }, error: null });
    await payForSlot({ slot, mode: 'each_pays_responsible', pay: atVenue, bookingId: null }, sheet());
    expect(mockPayDemoShare).not.toHaveBeenCalled();
    expect(mockCreateSharePayment).toHaveBeenCalledWith('s1', atVenue);
  });
});

describe('payShare at the demo venue (a player who joins)', () => {
  it('pays at the venue, with no payment and no sheet', async () => {
    const s = sheet();
    expect(await payShare('s9', atVenue, s, { demo: true })).toEqual({ status: 'paid' });
    expect(mockPayDemoShare).toHaveBeenCalledWith('s9');
    expect(mockCreateSharePayment).not.toHaveBeenCalled();
    expect(s.present).not.toHaveBeenCalled();
  });

  it('says what went wrong in one line', async () => {
    mockPayDemoShare.mockResolvedValue({ data: null, error: { message: 'player_in_debt' } });
    const outcome = await payShare('s9', atVenue, sheet(), { demo: true });
    expect(outcome.status).toBe('error');
    expect(outcome).toMatchObject({ code: 'player_in_debt' });
  });

  it('offline: one line, never a sheet', async () => {
    mockPayDemoShare.mockRejectedValue(new Error('Network request failed'));
    const s = sheet();
    const outcome = await payShare('s9', atVenue, s, { demo: true });
    expect(outcome.status).toBe('error');
    expect(s.present).not.toHaveBeenCalled();
  });
});

describe('the demo venue error line', () => {
  it('"Not available at the demo venue."', () => {
    expect(payErrorLine('demo_not_available')).toBe('Not available at the demo venue.');
  });
});
