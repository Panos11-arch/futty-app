import { supabase } from '@/lib/supabase';

export type BookingShare = {
  id: string;
  profile_id: string;
  username: string | null;
  amount_cents: number;
  is_booker: boolean;
  /** 'authorized' = card held, not yet charged (item 6's authorize-then-
   *  capture flow) — 'paid' now specifically means captured/charged. */
  status: 'pending' | 'authorized' | 'paid' | 'refunded' | 'cancelled';
  paid_at: string | null;
};

/** Every player's share of a split booking (supabase/legacy/booking-payment-
 *  splits.sql) — the booker sees everyone's, another player sees only their
 *  own row (list_booking_shares raises otherwise). */
export async function listBookingShares(bookingId: string) {
  return supabase.rpc('list_booking_shares', { p_booking_id: bookingId });
}

/** Booker-only: adds another player's share by username — the manual half
 *  of "pulled from whoever's confirmed via Squads, or added manually". */
export async function addBookingPlayer(bookingId: string, username: string) {
  return supabase.rpc('add_booking_player', { p_booking_id: bookingId, p_username: username });
}

/** S20, Book together: invites a friend by id. The server checks the
 *  friendship (friends, not blocked, A4), then runs add_booking_player with
 *  their username, so every booking check still applies. */
export async function inviteFriendToBooking(bookingId: string, profileId: string) {
  return supabase.rpc('invite_friend_to_booking', { p_booking_id: bookingId, p_profile_id: profileId });
}

/** S20A (b): invites every other member of one of my teams. The server
 *  skips blocked, adult-minor, already in and already invited players.
 *  Returns how many were invited. */
export async function inviteTeamToBooking(bookingId: string, teamId: string) {
  const { data, error } = await supabase.rpc('invite_team_to_booking', { p_booking_id: bookingId, p_team_id: teamId });
  return { count: error ? 0 : ((data as number | null) ?? 0), error: error ?? null };
}

/** S20A (b): invites every friend I may play with who isn't in or invited. */
export async function inviteAllFriendsToBooking(bookingId: string) {
  const { data, error } = await supabase.rpc('invite_all_friends_to_booking', { p_booking_id: bookingId });
  return { count: error ? 0 : ((data as number | null) ?? 0), error: error ?? null };
}

/** How the player pays their share. Only choices: the amounts are the
 *  server's (create-share-payment prices the share itself). */
export type SharePaymentOptions = {
  method?: 'card' | 'cash';
  /** The player accepted "This booking is non-refundable" (kickoff is less
   *  than 6 hours away). The server checks it again. */
  acceptNonRefundable?: boolean;
  /** Pay the pitch part with the player's credit at this venue. */
  useCredit?: boolean;
};

/** What create-share-payment returns: a PaymentIntent to confirm, or a
 *  SetupIntent when there's nothing to charge and only a card to save. */
export type SharePaymentResponse = {
  clientSecret?: string | null;
  setupIntentClientSecret?: string | null;
  customerId?: string;
  amountCents?: number;
  cashCents?: number;
  creditCents?: number;
  nonRefundable?: boolean;
  paid?: boolean;
};

/** Pay at venue, the only way to pay at the demo venue (spec 13 "Demo
 *  venue"): the caller's own share, with no fee, no card and no Stripe. */
export async function payDemoShare(shareId: string) {
  return supabase.rpc('pay_demo_share', { p_share_id: shareId });
}

/** Creates (or re-fetches) the Stripe payment for exactly one share —
 *  see supabase/functions/create-share-payment. Only the share's own owner
 *  can call this for themselves. */
export async function createSharePayment(shareId: string, options?: SharePaymentOptions) {
  return supabase.functions.invoke<SharePaymentResponse>('create-share-payment', {
    body: options ? { shareId, ...options } : { shareId },
  });
}
