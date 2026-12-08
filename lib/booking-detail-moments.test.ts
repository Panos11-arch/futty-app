// P1b: the booking's "Cancelling" card and the cancel button's words (spec 13
// "Venue cancellation policy", decided by Panos, 7 December, "What players see").
import type { CancellationMoments } from './booking-actions';
import { cancelMySpotBack, countdownLabel, describeQuote, fetchBookingDetail, momentsApply, type BookingDetailData } from './booking-detail';
import { line, mySpotQuote, playerDetail } from './booking-detail.fixtures';
import { v2Fixture } from './booking-opposition.fixtures';
import { i18n } from '@/lib/i18n';
import { primeRules } from '@/lib/rules.fixtures';

jest.mock('@/lib/calendar', () => ({ addBookingToCalendar: jest.fn(), syncBookingInCalendar: jest.fn() }));
const mockRpc = jest.fn();
const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a), from: (...a: unknown[]) => mockFrom(...a) },
}));

beforeEach(() => {
  primeRules();
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});

/** A card player in a booking under the 7 December policy. */
function newPolicy(me: Partial<NonNullable<BookingDetailData['me']>> = {}, overrides: Partial<BookingDetailData> = {}): BookingDetailData {
  const detail = playerDetail(overrides);
  return {
    ...detail,
    booking: { ...detail.booking, refund_cutoff_hours: 12, cancel_fee_cents: 50, no_credit_refunds: true },
    me: { ...detail.me!, status: 'paid', payment_method: 'card', amount_cents: 645, cash_cents: 0, free_until: null, ...me },
  };
}

const MOMENTS: CancellationMoments = {
  free_until: null,
  fee_until: '2026-11-16T05:00:00Z',
  fee_cents: 50,
  card_back_cents: 595,
  credit_back_cents: 0,
  refund_cutoff_hours: 12,
  no_credit_refunds: true,
};

describe('momentsApply', () => {
  it('a paid card share in a booking under the 7 December policy', () => {
    expect(momentsApply(newPolicy())).toBe(true);
    expect(momentsApply(newPolicy({ status: 'authorized' }))).toBe(true);
  });

  it('not for a booking made before it (old rules keep their countdown)', () => {
    const old = newPolicy();
    expect(momentsApply({ ...old, booking: { ...old.booking, no_credit_refunds: false } })).toBe(false);
  });

  it('not for cash, an unpaid share, a cancelled booking or Losers pay', () => {
    expect(momentsApply(newPolicy({ payment_method: 'cash' }))).toBe(false);
    expect(momentsApply(newPolicy({ status: 'pending' }))).toBe(false);
    const cancelled = newPolicy();
    expect(momentsApply({ ...cancelled, booking: { ...cancelled.booking, status: 'cancelled' } })).toBe(false);
    expect(momentsApply(newPolicy({}, { v2: v2Fixture({ losers_pay: true }) }))).toBe(false);
  });
});

describe('cancelMySpotBack: the line under "Cancel my spot" says what you get back now', () => {
  const quote = (overrides: Parameters<typeof line>[0]) => mySpotQuote({ lines: [line(overrides)] });

  it('free hour: the whole share back', () => {
    expect(cancelMySpotBack(quote({ profile_id: 'p2', window: 'free', action: 'release', paid_cents: 645, value_cents: 645, refund_cents: 645 })))
      .toBe('€6.45 back to your card');
  });

  it('window 2 (worked example 1): €5.95 back', () => {
    expect(cancelMySpotBack(quote({ profile_id: 'p2', action: 'keep_and_refund', paid_cents: 645, value_cents: 645, kept_cents: 50, refund_cents: 595 })))
      .toBe('€5.95 back to your card');
  });

  it('window 2, credit and card (worked example 3)', () => {
    expect(cancelMySpotBack(quote({ profile_id: 'p2', action: 'keep_and_refund', paid_cents: 145, credit_used_cents: 500,
      value_cents: 645, kept_cents: 50, refund_cents: 95, credit_cents: 500 })))
      .toBe('€0.95 back to your card, €5.00 to your credit');
  });

  it('window 2, credit only (worked example 2)', () => {
    expect(cancelMySpotBack(quote({ profile_id: 'p2', action: 'keep_and_refund', credit_used_cents: 645, value_cents: 645,
      kept_cents: 50, credit_cents: 595 })))
      .toBe('€5.95 back to your credit');
  });

  it('after the cutoff: nothing back', () => {
    expect(cancelMySpotBack(quote({ profile_id: 'p2', window: 'late', action: 'keep', paid_cents: 645, value_cents: 645, kept_cents: 645 })))
      .toBe('Nothing back');
  });

  it('cash: what the venue hands back', () => {
    expect(cancelMySpotBack(quote({ profile_id: 'p2', action: 'keep_and_refund', value_cents: 645, kept_cents: 50, cash_back_cents: 595 })))
      .toBe('€5.95 back in cash');
  });

  it('no quote, or no line of my own: no line', () => {
    expect(cancelMySpotBack(null)).toBeNull();
    expect(cancelMySpotBack(mySpotQuote({ lines: [] }))).toBeNull();
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    expect(cancelMySpotBack(quote({ profile_id: 'p2', action: 'keep_and_refund', paid_cents: 645, value_cents: 645, kept_cents: 50, refund_cents: 595 })))
      .toBe('Επιστροφή 5,95 € στην κάρτα σου');
    expect(cancelMySpotBack(quote({ profile_id: 'p2', action: 'keep_and_refund', paid_cents: 145, credit_used_cents: 500,
      value_cents: 645, kept_cents: 50, refund_cents: 95, credit_cents: 500 })))
      .toBe('Επιστροφή 0,95 € στην κάρτα σου και 5,00 € στην πίστωσή σου');
    expect(cancelMySpotBack(quote({ profile_id: 'p2', action: 'keep_and_refund', value_cents: 645, kept_cents: 50, cash_back_cents: 595 })))
      .toBe('Επιστροφή 5,95 € σε μετρητά');
    expect(cancelMySpotBack(quote({ profile_id: 'p2', window: 'late', action: 'keep', paid_cents: 645, value_cents: 645, kept_cents: 645 })))
      .toBe('Χωρίς επιστροφή χρημάτων');
  });
});

describe('the moved sentences, in Greek', () => {
  it('the countdown', async () => {
    await i18n.changeLanguage('el');
    const now = new Date('2026-11-16T08:00:00Z');
    const detail = { ...newPolicy(), cancellation: { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12, no_credit_refunds: true },
      next_cutoff: { kind: 'refunds_stop' as const, at: '2026-11-16T11:00:00Z' } };
    expect(countdownLabel(detail, now)).toBe('Ακύρωσε μέσα στα επόμενα 3 ώρ. για επιστροφή χρημάτων, με χρέωση ακύρωσης 0,50 €.');
  });

  it('window 2 in the cancel sheet', async () => {
    await i18n.changeLanguage('el');
    const words = describeQuote(mySpotQuote({ lines: [line({ profile_id: 'p2', action: 'keep_and_refund', paid_cents: 645,
      value_cents: 645, kept_cents: 50, refund_cents: 595 })] }), 'Nuevo Campo');
    expect(words[1]).toBe('Χρέωση ακύρωσης: 0,50 €. 5,95 € επιστρέφουν στην κάρτα σου.');
  });
});

describe('fetchBookingDetail: the moments and what cancelling gives back', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
    mockFrom.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { is_live: true }, error: null }) }) }) });
  });

  function answer(detail: BookingDetailData) {
    const preview = mySpotQuote();
    mockRpc.mockImplementation(async (name: string) => {
      if (name === 'booking_detail') return { data: detail, error: null };
      if (name === 'cancellation_terms') return { data: { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12 }, error: null };
      if (name === 'booking_cancellation_moments') return { data: MOMENTS, error: null };
      if (name === 'cancellation_quote') return { data: preview, error: null };
      return { data: null, error: { message: 'unexpected' } };
    });
    return preview;
  }

  it('a booking under the 7 December policy: asks for both, for this booking', async () => {
    const preview = answer(newPolicy());
    const data = await fetchBookingDetail('b1');
    expect(mockRpc).toHaveBeenCalledWith('booking_cancellation_moments', { p_booking_id: 'b1' });
    expect(mockRpc).toHaveBeenCalledWith('cancellation_quote', { p_booking_id: 'b1', p_scope: 'my_spot' });
    expect(data.moments).toEqual(MOMENTS);
    expect(data.cancelPreview).toEqual(preview);
  });

  it('a booking made before it: neither', async () => {
    const old = newPolicy();
    answer({ ...old, booking: { ...old.booking, no_credit_refunds: false } });
    const data = await fetchBookingDetail('b1');
    expect(mockRpc).not.toHaveBeenCalledWith('booking_cancellation_moments', expect.anything());
    expect(data.moments).toBeNull();
    expect(data.cancelPreview).toBeNull();
  });

  it('the server can’t say: the screen shows what it did before', async () => {
    answer(newPolicy());
    mockRpc.mockImplementation(async (name: string) =>
      name === 'booking_detail'
        ? { data: newPolicy(), error: null }
        : name === 'cancellation_terms'
          ? { data: { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12 }, error: null }
          : { data: null, error: { message: 'not_in_booking' } },
    );
    const data = await fetchBookingDetail('b1');
    expect(data.moments).toBeNull();
    expect(data.cancelPreview).toBeNull();
  });
});
