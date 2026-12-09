// Test data only: booking_quote_v2 and venue_free_pitches as the server
// returns them, with spec 13's Booking v2 worked examples: a €40.00
// 5-a-side pitch, 10 players (5 v 5), one hour.
import type { BookingQuoteV2, CheckoutData, FreePitch } from './booking-v2';

/** A standard account: examples 1 (whole, pay for everyone €45.50), 2 (whole,
 *  pay for myself €4.80, €40.00 held), 3 (cash: €0.80 now, €4.00 at the
 *  venue), 4 (half, pay for everyone €22.75) and 5 (half, pay for myself
 *  €4.80, €20.00 held). */
export function quoteV2Fixture(overrides: Partial<BookingQuoteV2> = {}): BookingQuoteV2 {
  return {
    venue_id: 'v1',
    day: '2026-11-26',
    start_time: '20:00:00',
    end_time: '21:00:00',
    format: '5-a-side',
    players_per_side: 5,
    players: 10,
    pitch_cents: 4000,
    is_premium: false,
    kickoff_at: '2026-11-26T18:00:00+00:00',
    refunds_stop_at: '2026-11-26T12:00:00+00:00',
    non_refundable: false,
    whole: {
      pay_all: { pitch_cents: 4000, fee_cents: 450, card_cents: 4450 },
      pay_for_myself: { card_cents: 445, pitch_cents: 400, fee_cents: 45, player_cents: 445, guarantee_cents: 4000 },
      cash: { card_cents: 45, cash_cents: 400, guarantee_cents: 4000 },
    },
    half: {
      available: true,
      side_pitch_cents: 2000,
      pay_all: { pitch_cents: 2000, fee_cents: 225, card_cents: 2225 },
      pay_for_myself: { card_cents: 445, pitch_cents: 400, fee_cents: 45, player_cents: 445, guarantee_cents: 2000 },
      // B1d, examples 7a and 8a: Losers pay's holds.
      losers_pay: {
        available: true,
        pay_all: { pitch_cents: 4000, fee_cents: 450, card_cents: 4450 },
        pay_for_myself: { pitch_cents: 800, fee_cents: 90, card_cents: 890, spot_cents: 890 },
      },
    },
    in_debt: false,
    cash_allowed: true,
    cancellation: { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 },
    // P1a: paying now at 10:00 on 23 November, a 12-hour cutoff: free until
    // 11:00, then €0.50 kept until 08:00 on the day (€3.95 of €4.45 back; for
    // everyone €5.00 kept, €39.50 back), then nothing.
    cancellation_moments: {
      free_until: '2026-11-23T09:00:00Z',
      fee_until: '2026-11-26T06:00:00Z',
      fee_cents: 50,
      card_back_cents: 395,
      credit_back_cents: 0,
      refund_cutoff_hours: 12,
      no_credit_refunds: true,
      pay_all_fee_cents: 500,
      pay_all_card_back_cents: 3950,
      // P1d: a half-pitch share (€20.00 a side, 5 players: €4.45), and no
      // credit at the venue.
      half: { fee_cents: 50, card_back_cents: 395, credit_back_cents: 0 },
      with_credit: null,
    },
    ...overrides,
  };
}

/** The demo venue (spec 13 "Demo venue"), as booking_quote_v2 returns it:
 *  whole pitch, each player's €4.00 at the venue, nothing by card, no fee, no
 *  guarantee, no half pitch or Losers pay. */
export function demoQuoteV2Fixture(): BookingQuoteV2 {
  const q = quoteV2Fixture();
  return {
    ...q,
    demo: true,
    whole: {
      pay_all: { pitch_cents: 4000, fee_cents: 0, card_cents: 0 },
      pay_for_myself: { card_cents: 0, pitch_cents: 400, fee_cents: 0, player_cents: 0, guarantee_cents: 0 },
      cash: { card_cents: 0, cash_cents: 400, guarantee_cents: 0 },
    },
    half: { ...q.half, available: false, losers_pay: { ...q.half.losers_pay, available: false } },
  };
}

/** Example 11: a Premium booker. Pay for myself €4.00 (no fee on their own
 *  spot); paying for everyone €40.00 + 9 × €0.45 = €44.05 (F1). */
export function premiumQuoteV2Fixture(): BookingQuoteV2 {
  const q = quoteV2Fixture({ is_premium: true });
  return {
    ...q,
    whole: {
      pay_all: { pitch_cents: 4000, fee_cents: 405, card_cents: 4405 },
      pay_for_myself: { card_cents: 400, pitch_cents: 400, fee_cents: 0, player_cents: 445, guarantee_cents: 4000 },
      cash: { card_cents: 0, cash_cents: 400, guarantee_cents: 4000 },
    },
  };
}

export function checkoutDataFixture(quote: BookingQuoteV2 = quoteV2Fixture(), credit: CheckoutData['credit'] = null): CheckoutData {
  return { quote, credit };
}

export function pitchesFixture(): FreePitch[] {
  return [
    { pitch_ids: ['p2'], label: 'Pitch 2', kind: 'pitch', surface: 'Artificial grass', indoor: false, price_cents: 4000 },
    { pitch_ids: ['p3'], label: 'Pitch 3', kind: 'pitch', surface: 'Artificial grass', indoor: true, price_cents: 4000 },
  ];
}
