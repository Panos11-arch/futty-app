import { supabase } from '@/lib/supabase';

export type BookSlotParams = {
  venueId: string;
  day: string;
  start: string;
  end: string;
  format: string;
  /** 5, or 6 for 6 v 6 on a 5-a-side pitch where the venue allows it. The
   *  server derives how many players that is; the app never sends a count. */
  playersPerSide?: 5 | 6;
  /** Who pays (spec 13, "Booking modes"). Always chosen by the booker: the
   *  server refuses a booking without one (mode_required). */
  mode: PaymentMode;
  /** Gipedo Pano only: the team the captain books for (spec 13, "Gipedo
   *  Pano"). The server checks they captain it; other modes send no team. */
  teamId?: string;
  /** Booking v2 (B2): the pitch or combination the player chose from
   *  venue_free_pitches. The server checks it's the venue's, fits the
   *  format and is free. */
  pitchIds?: string[];
  /** Booking v2: a whole or a half pitch. Naming it makes this a Booking v2
   *  booking on the server. */
  kind?: 'whole' | 'half';
  /** B1d: Losers pay on a half pitch, with mode the side's way to pay. */
  losersPay?: boolean;
};

export type PaymentMode = 'pay_all' | 'each_pays_responsible' | 'each_pays_own_spot' | 'gipedo_pano';

/** Wraps book_slot (supabase/legacy/booking-payments.sql), the only writable path
 *  into venue_bookings — RLS blocks a direct insert/update so the capacity
 *  check and ownership check run atomically on the server. Reserves the slot
 *  as 'pending_payment' (priced venue) or 'confirmed' immediately (free
 *  venue) — app/booking-payment.tsx then collects each player's share via
 *  create-share-payment. */
export async function bookSlot(params: BookSlotParams) {
  return supabase.rpc('book_slot', {
    p_venue_id: params.venueId,
    p_day: params.day,
    p_start: params.start,
    p_end: params.end,
    // The server picks the pitches for the format (pick_pitches) and stores
    // how many it used; p_pitches is only checked to be 1 or more and no
    // more than the venue has, so the app no longer guesses a count.
    p_pitches: 1,
    p_format: params.format,
    p_players_per_side: params.playersPerSide ?? 5,
    p_mode: params.mode,
    ...(params.mode === 'gipedo_pano' && params.teamId ? { p_team_id: params.teamId } : {}),
    ...(params.pitchIds ? { p_pitch_ids: params.pitchIds } : {}),
    ...(params.kind ? { p_kind: params.kind } : {}),
    ...(params.losersPay ? { p_losers_pay: true } : {}),
  });
}

export type CancelScope = 'my_spot' | 'whole_team' | 'venue';

/** One player's money in a cancellation, as the server computed it (amounts
 *  in cents; the app only displays them). */
export type CancellationLine = {
  share_id: string | null;
  guarantee_id: string | null;
  profile_id: string;
  is_booker: boolean;
  window: 'free' | 'middle' | 'late' | 'other' | 'venue' | null;
  /** keep_and_credit and refund_choice: bookings made before the 7 December
   *  policy (credit). keep_and_refund (window 2: the fee kept, the rest back
   *  to the card and to the credit that paid) and refund (all of it back at
   *  once, no choice): bookings made since. */
  action: 'none' | 'release' | 'keep' | 'keep_and_credit' | 'refund_choice' | 'keep_and_refund' | 'refund';
  /** The card part of the share (0 when paid with credit only, or unpaid). */
  paid_cents: number;
  fee_cents: number;
  /** The credit that paid for the share: it goes back to that credit. */
  credit_used_cents: number;
  value_cents: number;
  kept_cents: number;
  /** keep_and_credit: new venue credit. keep_and_refund: back to the credit
   *  that paid (never new credit). */
  credit_cents: number;
  /** keep_and_refund: back to the card. refund_choice: card or credit. */
  refund_cents: number;
  needs_capture: boolean;
  /** Ticked cash: what the venue hands back in cash, and (7 December policy)
   *  the part of the fee kept from it. */
  cash_back_cents?: number;
  cash_kept_cents?: number;
  /** The share's card payment at Stripe, or the guarantee's hold. */
  stripe_intent_id: string | null;
};

/** One person's money in a cancel quote: their share line and their format
 *  change's difference, added up by the server (pay_quote_people; spec 13
 *  worked example J: €106.30 back to the booker). For display only; the
 *  cancel uses `lines`. */
export type CancellationPerson = Pick<
  CancellationLine,
  | 'share_id'
  | 'profile_id'
  | 'is_booker'
  | 'window'
  | 'action'
  | 'paid_cents'
  | 'fee_cents'
  | 'credit_used_cents'
  | 'value_cents'
  | 'kept_cents'
  | 'credit_cents'
  | 'refund_cents'
  | 'cash_back_cents'
  | 'cash_kept_cents'
>;

/** What cancelling would do (public.cancellation_quote). Show it before the
 *  player confirms; confirming sends back its `quote`. */
export type CancellationQuote = {
  booking_id: string;
  scope: CancelScope;
  kickoff_at: string;
  refunds_stop_at: string;
  cancels_booking: boolean;
  lines: CancellationLine[];
  /** The booker's charge for cancelling the whole team (the booking's fee per
   *  other player whose payment was taken), or null. */
  booker_fee: { profile_id: string; players: number; amount_cents: number } | null;
  /** The booker's guarantee hold has actually been placed (before that it
   *  is only a saved card). Always false for my_spot. */
  guarantee_hold_placed: boolean;
  /** QA 24 November (T5): the amount of each held guarantee this releases,
   *  so the sheet names it. Absent from servers before that migration. */
  guarantee_hold_cents?: number;
  /** Venue scope only: Stripe's recorded fees on the card payments this
   *  cancel refunds or turns into credit, which the venue will owe. */
  venue_stripe_fee_cents?: number;
  /** One line per person with a share, each person's lines already added up
   *  by the server, in the lines' order. Absent from servers before
   *  pay_quote_people. */
  people?: CancellationPerson[];
  quote: string;
};

/** What happens to everyone's money if the signed-in player cancels: their
 *  own spot, the whole team (the booker), or the booking (venue staff).
 *  Nothing is changed. */
export async function getCancellationQuote(bookingId: string, scope: CancelScope) {
  return supabase.rpc('cancellation_quote', { p_booking_id: bookingId, p_scope: scope });
}

export type CancelResult = {
  cancelled: boolean;
  /** Bookings made before P4a: the old answer. */
  refunded?: boolean;
  pending?: boolean;
  /** The booker's whole-team charge. 'requires_action': show 3-D Secure
   *  with clientSecret; the cancellation stands either way. */
  fee?: { amountCents: number; status: string; clientSecret?: string | null } | null;
  /** The plan the server cancelled with (cancel-booking sends it back): every
   *  line with its amounts. Absent for a booking made before P4a. */
  quote?: Pick<CancellationQuote, 'scope' | 'lines' | 'guarantee_hold_cents'>;
};

/** Cancels exactly what the confirmed quote said (supabase/functions/
 *  cancel-booking); the server refuses with quote_changed if that's no longer
 *  what would happen, and the app shows the new quote. The plain
 *  cancel_booking RPC isn't callable by clients, so a cancellation can't
 *  happen without its money alongside it. With no options: a booking made
 *  before P4a, cancelled under the old rules. */
export async function cancelBooking(bookingId: string, confirmed?: { scope: CancelScope; quote: string }) {
  return supabase.functions.invoke<CancelResult>('cancel-booking', {
    body: confirmed ? { bookingId, scope: confirmed.scope, quote: confirmed.quote } : { bookingId },
  });
}

/** After the booker or the venue cancelled: the player takes their share
 *  back as venue credit, or by card refund (5-10 working days). They have 48
 *  hours; with no choice it goes back to their card. `lineId` is the
 *  cancellationLineId in their "Game cancelled" notification. Only for a
 *  booking made before the 7 December policy: since then the money goes back
 *  at once, and the server refuses with no_refund_choice. */
export async function chooseCancellationRefund(lineId: string, choice: 'card' | 'credit') {
  return supabase.functions.invoke<{ choice: 'card' | 'credit'; refundCents?: number; creditCents?: number }>(
    'choose-cancellation-refund',
    { body: { lineId, choice } },
  );
}

/** Wraps log_booking_result (supabase/legacy/booking-results.sql) — self-reported,
 *  since a plain booking has no opponent team to agree the score with. */
export async function logBookingResult(params: {
  bookingId: string;
  goalsFor: number;
  goalsAgainst: number;
}) {
  return supabase.rpc('log_booking_result', {
    p_booking_id: params.bookingId,
    p_goals_for: params.goalsFor,
    p_goals_against: params.goalsAgainst,
  });
}

/** The three moments on a booking for the signed-in player (spec 13,
 *  "What players see", decided 7 December), worked out by the server from
 *  what they paid: free until free_until (null when there's no free time),
 *  then until fee_until fee_cents is kept and card_back_cents goes back to
 *  the card (credit_back_cents to the credit that paid), then nothing back.
 *  Timestamps; show them in Cyprus time. */
export type CancellationMoments = {
  free_until: string | null;
  fee_until: string;
  fee_cents: number;
  card_back_cents: number;
  credit_back_cents: number;
  refund_cutoff_hours: number;
  /** The 7 December policy (no credit). False: a booking made before it. */
  no_credit_refunds: boolean;
};

export async function getCancellationMoments(bookingId: string) {
  return supabase.rpc('booking_cancellation_moments', { p_booking_id: bookingId });
}
