// Money helpers for Edge Functions (docs/specs/13-payments-bookings.md).
// Integer cents only. The money maths itself is in the database
// (public.money_share and friends), reading every fee and time limit from
// public.app_rules (P10); there is no copy of it here. The shares the
// database writes are the source of truth: this module only checks an
// amount from a share's stored breakdown before it goes to Stripe, and
// builds every idempotency key from our own ids.

export type BookingMode = 'pay_all' | 'each_pays_responsible' | 'each_pays_own_spot' | 'gipedo_pano';
export type PaymentMethod = 'card' | 'cash';

/** What a share's card payment must be, from the breakdown the database
 *  stored: the fee alone for a cash player; otherwise the pitch part and the
 *  whole fee less any venue credit paying for them. fee_cents is the fee the
 *  card pays and credit_fee_cents the fee paid from credit (R7a: credit pays
 *  the pitch part first, then the fee). */
export function cardChargeCents(
  share: {
    pitch_cents: number;
    fee_cents: number;
    payment_method: PaymentMethod;
    credit_cents?: number | null;
    credit_fee_cents?: number | null;
  },
): number {
  if (share.payment_method === 'cash') return share.fee_cents;
  return share.pitch_cents + share.fee_cents + (share.credit_fee_cents ?? 0) - (share.credit_cents ?? 0);
}

/** Stripe's fee on a card payment of totalCents: 1.5% + €0.25 (spec 13,
 *  "Prices and fees"), the 1.5% rounded to the cent half up, as Stripe
 *  rounds it. Integer maths only: 1.5% of t cents is 15t/1000. */
export function stripeCardFeeCents(totalCents: number): number {
  return Math.floor((totalCents * 15 + 500) / 1000) + 25;
}

/** P3a: an in-app order's one service fee (spec 13, "In-app orders from the
 *  venue's menu", decided by Panos on 7 December): the smallest whole-cent
 *  amount that covers Stripe's fee on the whole payment (items + this fee).
 *  €5.00 → €0.33, €7.00 → €0.36. Futty keeps nothing from it. The same as
 *  public.order_service_fee_cents, which start_venue_order checks it against.
 *  Covering is monotone in the fee (one more cent of fee adds at most one
 *  cent of Stripe's fee), so it counts up from a lower bound:
 *  fee ≥ 1.5% (items + fee) + 25 − 0.5 gives fee ≥ (15 items + 24500) / 985. */
export function orderServiceFeeCents(itemsCents: number): number {
  if (!Number.isInteger(itemsCents) || itemsCents <= 0) throw new Error(`order items ${itemsCents}`);
  let fee = Math.floor((15 * itemsCents + 24500) / 985) - 1;
  while (fee < stripeCardFeeCents(itemsCents + fee)) fee += 1;
  return fee;
}

/** Every Stripe idempotency key, built from our row ids, so a retried call
 *  is the same request to Stripe and money never moves twice. A key names
 *  everything the request carries (amount, method, timing), so a retry with
 *  different parameters is a new request, never a clash with the old one. */
export const idempotencyKeys = {
  /** A share's PaymentIntent, for one amount, method and capture method,
   *  replacing previousIntentId (cancelled first). A Gipedo Pano opponent
   *  who offers again after a lapsed or withdrawn offer reuses their share
   *  row, so each offer after the first is its own attempt (offerAttempt,
   *  from the share): a new request, never Stripe replaying the old one. */
  shareIntent: ({ shareId, amountCents, method, captureMethod, previousIntentId, offerAttempt }: {
    shareId: string;
    amountCents: number;
    method: PaymentMethod;
    captureMethod: 'manual' | 'automatic';
    previousIntentId: string | null;
    offerAttempt?: number | null;
  }) => `share-${shareId}${offerAttempt && offerAttempt > 1 ? `-offer-${offerAttempt}` : ''}-${amountCents}-${method}-${captureMethod}-after-${previousIntentId ?? 'none'}`,
  /** A share of a booking from before P4a (one amount, one method). */
  legacyShareIntent: (shareId: string, previousIntentId: string | null) => `share-${shareId}-after-${previousIntentId ?? 'none'}`,
  /** Taking a held share. */
  capture: (shareId: string) => `capture-share-${shareId}`,
  /** Cancelling (releasing) any PaymentIntent. */
  cancelIntent: (intentId: string) => `cancel-${intentId}`,
  /** Refunding what's left on an intent. Not keyed on the reason: two runs
   *  giving back the same money (a cancellation and the job finishing it)
   *  are the same refund. */
  refund: (intentId: string, amountCents: number) => `refund-${intentId}-${amountCents}`,
  /** P1a: the card part a cancellation gives back (all of it, or what's
   *  above the fee in window 2), one refund per cancellation line. */
  cancelRefund: (lineId: string) => `cancel-refund-${lineId}`,
  /** Moving a booking to a bigger format (spec 13, moving bookings, section
   *  4): the difference, off-session on the booker's card, one charge per
   *  booking and move; a retry after no answer is the same request. */
  moveFormatCharge: (bookingId: string, moveId: string) => `move-format-charge-${bookingId}-${moveId}`,
  /** The same difference paid by the booker in the app (3-D Secure, or the
   *  card said no): one payment per booking and move. */
  moveFormatAppCharge: (bookingId: string, moveId: string) => `move-format-charge-${bookingId}-${moveId}-app`,
  /** Moving a booking to a smaller format: the pitch price difference back
   *  to the booker's card, one refund per booking and move. */
  moveFormatRefund: (bookingId: string, moveId: string) => `move-format-refund-${bookingId}-${moveId}`,
  /** P1a: the difference a 5 v 5 -> 6 v 6 switch gives back to a card, one
   *  refund per share. */
  switchRefund: (shareId: string) => `switch-refund-${shareId}`,
  /** P1d: the card part a filled late-cancelled spot or a goodwill refund
   *  gives back, one refund per late_share_refunds row. */
  lateShareRefund: (refundId: string) => `late-share-refund-${refundId}`,
  /** The booker's guarantee hold on one card; each retry after a failure is
   *  a new attempt, and a new card is a new request. */
  guaranteeHold: (guaranteeId: string, paymentMethodId: string, attempt: number) =>
    `guarantee-${guaranteeId}-${paymentMethodId}-attempt-${attempt}`,
  /** The booker replacing their guarantee card; a new key once a new card is saved. */
  guaranteeCard: (guaranteeId: string, currentPaymentMethodId: string | null) =>
    `guarantee-card-${guaranteeId}-after-${currentPaymentMethodId ?? 'none'}`,
  /** P4a: a La Rouleta player's hold on his saved card, 7 days before
   *  kickoff; each retry after a failure is a new attempt, a new card a new
   *  request. */
  rouletaHold: (shareId: string, paymentMethodId: string, attempt: number) =>
    `rouleta-hold-${shareId}-${paymentMethodId}-attempt-${attempt}`,
  /** P4a: taking a La Rouleta player's fixed share from his hold, once. */
  rouletaCapture: (shareId: string) => `rouleta-capture-${shareId}`,
  customer: (profileId: string) => `customer-${profileId}`,
  /** The booker's charge for cancelling the whole team, one attempt
   *  (attempt 1 on-session when they confirm; each retry a new request). */
  cancelFee: (feeId: string, attempt: number) => `cancel-fee-${feeId}-attempt-${attempt}`,
  /** Saving a card for a share with nothing to charge. Keyed on the share's
   *  last SetupIntent too, so a new attempt after one was cancelled (credit
   *  set aside for 15 minutes and given back) is a new SetupIntent, not a
   *  replay of the cancelled one. */
  shareCardSetup: (
    shareId: string,
    method: PaymentMethod,
    previousIntentId: string | null,
    previousSetupIntentId: string | null = null,
  ) =>
    `setup-share-${shareId}-${method}-after-${previousIntentId ?? 'none'}` +
    (previousSetupIntentId ? `-setup-${previousSetupIntentId}` : ''),
  /** A short game's top-up (P4c), charged off-session once: a retry after
   *  no answer from Stripe is the same request. */
  topUp: (itemId: string) => `top-up-${itemId}`,
  /** Taking what's unpaid from the booker's guarantee hold at collection. */
  collectGuarantee: (collectionId: string) => `collect-guarantee-${collectionId}`,
  /** Taking what a Gipedo Pano settlement says from a captain's hold (one
   *  settlement per hold, one amount each). */
  gipedoCapture: (settlementId: string, amountCents: number) => `gipedo-capture-${settlementId}-${amountCents}`,
  /** Releasing a captain's hold whose Gipedo Pano settlement takes nothing. */
  gipedoRelease: (settlementId: string) => `gipedo-release-${settlementId}`,
  /** Paying a debt, or a cash part after the match, by card: one amount,
   *  replacing previousIntentId (cancelled first). */
  owed: (kind: 'debt' | 'cash', id: string, amountCents: number, previousIntentId: string | null) =>
    `owed-${kind}-${id}-${amountCents}-after-${previousIntentId ?? 'none'}`,
  /** Booking v2 (B1c): "Pay the whole pitch and play", the other half's one
   *  payment: one amount, replacing previousIntentId (cancelled first). */
  otherHalf: (paymentId: string, amountCents: number, previousIntentId: string | null) =>
    `other-half-${paymentId}-${amountCents}-after-${previousIntentId ?? 'none'}`,
  /** S10B: a player's tournament entry fee, keyed by its payment row; a
   *  payment Stripe cancelled is replaced by a new one (after it). */
  tournamentEntry: (paymentId: string, previousIntentId: string | null) =>
    previousIntentId ? `tournament-entry-${paymentId}-after-${previousIntentId}` : `tournament-entry-${paymentId}`,
  /** S10B: the full refund of one entry payment (there is only ever one). */
  tournamentEntryRefund: (paymentId: string) => `tournament-entry-refund-${paymentId}`,
  /** S10B: the full refund of an entry payment no row owns (one per intent). */
  tournamentEntryOrphanRefund: (intentId: string) => `tournament-entry-orphan-${intentId}`,
  /** P4d: one transfer to a venue (one payout row, one amount): a retry
   *  after no answer is the same transfer, never a second one. */
  payout: (payoutId: string) => `payout-${payoutId}`,
  /** P4d: a venue's Stripe Express account, created once per venue in each
   *  Stripe mode (a test-mode account is replaced on live keys). */
  connectAccount: (venueId: string, livemode: boolean) => `connect-account-${venueId}-${livemode ? 'live' : 'test'}`,
  /** R7b: a player adding credit, one payment per purchase row (a new try
   *  is a new row). */
  creditPurchase: (purchaseId: string) => `credit-purchase-${purchaseId}`,
  /** R7b: the ephemeral key PaymentSheet needs for that purchase. */
  creditPurchaseKey: (purchaseId: string) => `credit-purchase-key-${purchaseId}`,
  /** P3a: a player's order from the venue's menu, one payment per order row
   *  (a new try is a new row). */
  venueOrder: (orderId: string) => `venue-order-${orderId}`,
  /** P3a: the ephemeral key PaymentSheet needs for that order. */
  venueOrderKey: (orderId: string) => `venue-order-key-${orderId}`,
  /** P3a: an order's one refund (in full, or what's above the fee in
   *  window 2): an order is refunded once, whatever the reason. */
  venueOrderRefund: (orderId: string) => `venue-order-refund-${orderId}`,
};
