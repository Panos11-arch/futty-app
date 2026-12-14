// Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
// section 6: the worked examples as booking_move_check sends them, and an
// open format change as booking_format_moves gives it. Test data only.
import type { FormatChange } from '@/lib/booking-move';
import type { FormatWait } from '@/lib/venue-move';

/** Worked example E: a 5 v 5 paid for everyone (€64.50) moved to a 7 v 7 on
 *  Pitch 1 + 2: €41.80 charged (€40.00 + 4 × €0.45), €106.30 in total,
 *  venue €99.30. */
export const EXAMPLE_E: FormatChange = {
  direction: 'bigger',
  from_format: '5-a-side',
  to_format: '7-a-side',
  from_capacity: 10,
  to_capacity: 14,
  old_price_cents: 6000,
  new_price_cents: 10000,
  price_difference_cents: 4000,
  extra_players: 4,
  fee_per_player_cents: 45,
  charge_cents: 4180,
  fee_cents: 180,
  refund_cents: 0,
  total_paid_cents: 10630,
  venue_gets_cents: 9930,
};

/** Worked example G: a 7 v 7 paid for everyone (€106.30) moved to a 5 v 5:
 *  €40.00 back, the fee stays, venue €59.50. */
export const EXAMPLE_G: FormatChange = {
  direction: 'smaller',
  from_format: '7-a-side',
  to_format: '5-a-side',
  from_capacity: 14,
  to_capacity: 10,
  old_price_cents: 10000,
  new_price_cents: 6000,
  price_difference_cents: 4000,
  extra_players: 0,
  fee_per_player_cents: 45,
  charge_cents: 0,
  fee_cents: 0,
  refund_cents: 4000,
  total_paid_cents: 6630,
  venue_gets_cents: 5950,
};

/** Example E waiting for the booker: the 7 v 7 on Pitch 1 + 2 at 19:00 is
 *  held until 18:15 Cyprus time. */
export function formatWait(overrides: Partial<FormatWait> = {}): FormatWait {
  return {
    id: 'fm1',
    booking_id: 'b-app',
    direction: 'bigger',
    to_day: '2026-12-20',
    to_start_time: '19:00:00',
    to_end_time: '20:00:00',
    to_pitch_ids: ['p1', 'p2'],
    to_format: '7-a-side',
    amount_cents: 4180,
    status: 'awaiting_booker',
    pay_by: '2026-12-13T16:15:00Z',
    ...overrides,
  };
}
