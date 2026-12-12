// Android re-check, 12 December (N1, N12): the player held a booking, the
// app was closed on Stripe's sheet, and paying again later met a
// PaymentIntent the 15-minute release had cancelled, with Stripe's raw
// English error. payShare now asks the server for the share's state before
// the sheet and after it closes, and the sheet's button says the server's
// amount in the app's money format.
import { i18n } from '@/lib/i18n';
import { setCachedRules } from '@/lib/rules';

import { holdRanOutLine, payForSlot, payShare, sheetPayLabel, type PaymentSheet } from './booking-checkout';
import { resetSharesInFlight } from './payment-in-flight';
import { primeRules, SPEC_RULES } from './rules.fixtures';

const mockCreateSharePayment = jest.fn();
const mockListShares = jest.fn();
const mockFetchState = jest.fn();
jest.mock('@/lib/booking-actions', () => ({ bookSlot: jest.fn() }));
jest.mock('@/lib/booking-shares', () => ({
  listBookingShares: (...a: unknown[]) => mockListShares(...a),
  createSharePayment: (...a: unknown[]) => mockCreateSharePayment(...a),
}));
jest.mock('@/lib/booking-pay-window', () => ({
  ...jest.requireActual('@/lib/booking-pay-window'),
  fetchSharePayment: (...a: unknown[]) => mockFetchState(...a),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const card = { method: 'card' as const, acceptNonRefundable: false, useCredit: false };
const PENDING = { share_id: 's1', status: 'pending', pay_by: '2026-12-12T14:05:00Z', expired: false };
const EXPIRED = { share_id: 's1', status: 'cancelled', pay_by: null, expired: true };

function sheet(present: Awaited<ReturnType<PaymentSheet['present']>> = {}): PaymentSheet & { init: jest.Mock; present: jest.Mock } {
  return { init: jest.fn().mockResolvedValue({}), present: jest.fn().mockResolvedValue(present) };
}

beforeEach(() => {
  jest.resetAllMocks();
  resetSharesInFlight();
  primeRules(SPEC_RULES);
  mockCreateSharePayment.mockResolvedValue({ data: { clientSecret: 'pi_new_secret', amountCents: 6450 }, error: null });
});

afterEach(async () => {
  setCachedRules(null);
  await i18n.changeLanguage('en');
});

describe('payShare with the booking (re-check N1)', () => {
  it('asks the server first, then pays with the intent create-share-payment gives now', async () => {
    mockFetchState.mockResolvedValue(PENDING);
    const s = sheet();
    expect(await payShare('s1', card, s, { bookingId: 'b1' })).toEqual({ status: 'paid' });
    expect(mockFetchState).toHaveBeenCalledWith('b1');
    expect(mockCreateSharePayment).toHaveBeenCalledWith('s1', card);
    expect(s.init).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentClientSecret: 'pi_new_secret' }));
  });

  it('already expired: no payment asked for, no sheet, the expiry line', async () => {
    mockFetchState.mockResolvedValue(EXPIRED);
    await i18n.changeLanguage('el');
    const s = sheet();
    expect(await payShare('s1', card, s, { bookingId: 'b1' })).toEqual({
      status: 'error',
      message: 'Η κράτηση έληξε γιατί δεν πληρώθηκε μέσα σε 15 λεπτά',
      code: 'payment_expired',
      expired: true,
    });
    expect(mockCreateSharePayment).not.toHaveBeenCalled();
    expect(s.init).not.toHaveBeenCalled();
  });

  it('the window ran out while the sheet was open: closing it says so', async () => {
    mockFetchState.mockResolvedValueOnce(PENDING).mockResolvedValueOnce(EXPIRED);
    const outcome = await payShare('s1', card, sheet({ error: { code: 'Canceled', message: 'The payment flow has been canceled' } }), {
      bookingId: 'b1',
      expiry: 'spot',
    });
    expect(outcome).toEqual({
      status: 'error',
      message: "Your spot expired because it wasn't paid within 15 minutes",
      code: 'payment_expired',
      expired: true,
    });
  });

  it("the re-check's cancelled-intent error, still payable: a plain line, not Stripe's", async () => {
    mockFetchState.mockResolvedValue(PENDING);
    const outcome = await payShare(
      's1',
      card,
      sheet({
        error: {
          code: 'Failed',
          stripeErrorCode: 'payment_intent_unexpected_state',
          message: "This PaymentIntent's payment_method could not be updated because it has a status of canceled.",
        },
      }),
      { bookingId: 'b1' },
    );
    expect(outcome).toEqual({ status: 'error', message: 'This payment changed. Tap Pay to try again.' });
  });

  it('closed without paying and still payable: cancelled, as before', async () => {
    mockFetchState.mockResolvedValue(PENDING);
    expect(await payShare('s1', card, sheet({ error: { code: 'Canceled', message: 'x' } }), { bookingId: 'b1' })).toEqual({
      status: 'cancelled',
    });
  });
});

describe("the sheet's button (re-check N12)", () => {
  it("Pay and the server's amount in the app's money format", async () => {
    mockFetchState.mockResolvedValue(PENDING);
    await i18n.changeLanguage('el');
    const s = sheet();
    await payShare('s1', card, s, { bookingId: 'b1' });
    // The app's money format puts a no-break space before €.
    expect(s.init.mock.calls[0][0].primaryButtonLabel).toMatch(/^Πλήρωσε 64,50\s€$/u);
    await i18n.changeLanguage('en');
    expect(sheetPayLabel(6450)).toEqual({ primaryButtonLabel: 'Pay €64.50' });
  });

  it("nothing to charge (saving a card) or no amount: Stripe's own label", () => {
    expect(sheetPayLabel(0)).toEqual({});
    expect(sheetPayLabel(undefined)).toEqual({});
  });
});

describe('payForSlot: an expired retry is the hold that ran out', () => {
  it('spec 13: "Your hold ran out. Choose again."', async () => {
    mockListShares.mockResolvedValue({ data: [{ id: 's1', is_booker: true, status: 'pending' }], error: null });
    mockFetchState.mockResolvedValue(EXPIRED);
    const outcome = await payForSlot(
      {
        slot: { venueId: 'v1', day: '2026-12-13', start: '18:00', end: '19:00', format: '5-a-side', playersPerSide: 5 },
        mode: 'pay_all',
        pay: card,
        bookingId: 'b1',
      },
      sheet(),
    );
    expect(outcome).toEqual({ status: 'error', message: holdRanOutLine(), bookingId: null, holdRanOut: true });
  });
});
