// The in-app row stripe-webhook writes when Stripe released an old-flow card
// hold on its own (type match_payment_due, no push), kept here so it can be
// tested without serving.
//
// N4c-1e: title and body stay today's English; data also carries the variant
// and the "words": "values" marker, so the inbox builds the words in the
// reader's language (push.match_payment_due.hold_expired).
export function holdExpiredRow(profileId: string, bookingId: string) {
  return {
    profile_id: profileId,
    type: 'match_payment_due',
    title: 'Please confirm your payment again',
    body: 'The hold on your card for an upcoming game expired. Re-confirm your share to keep your spot.',
    data: { bookingId, words: 'values', variant: 'hold_expired' },
  };
}
