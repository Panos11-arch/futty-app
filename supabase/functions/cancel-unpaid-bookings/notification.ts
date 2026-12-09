// The in-app row cancel-unpaid-bookings writes for each player of a booking it
// cancels (type booking_cancelled, no push), kept here so it can be tested.
//
// N4c-1e: title and body stay today's English; data also carries the variant
// and the "words": "values" marker, so the inbox builds the words in the
// reader's language (push.booking_cancelled.not_confirmed).
export function unpaidCancelledRow(profileId: string, bookingId: string) {
  return {
    profile_id: profileId,
    type: 'booking_cancelled',
    title: 'Booking cancelled',
    body: "Not everyone's spot was confirmed in time, so this booking was cancelled — no one was charged.",
    data: { bookingId, words: 'values', variant: 'not_confirmed' },
  };
}
