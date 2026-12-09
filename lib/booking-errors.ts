import type { PostgrestError } from '@supabase/supabase-js';

import { t } from '@/lib/i18n';
import { daysText, hoursText, minutesText, ruleText } from '@/lib/rules';

/** Maps the plain-text exceptions raised by book_slot/cancel_booking/
 *  log_booking_result (supabase/legacy/booking-payments.sql, booking-results.sql)
 *  to what the button should say. Takes a plain string rather than an error
 *  object, since callers going through an Edge Function (create-booking-
 *  payment, cancel-booking) need to extract the real message via
 *  lib/edge-functions.ts's describeFunctionError first — supabase.functions.
 *  invoke() doesn't surface it directly the way a plain RPC error does.
 *  Every number in a message comes from spec 13's rules (lib/rules.ts); with
 *  none loaded yet the message is the same without the number. `detail` is
 *  the error's detail where the server sends one (pitch_not_free: the
 *  pitch's name). */
export function describeBookingErrorMessage(message: string, detail?: string | null) {
  switch (message) {
    // Booking v2 (spec 13 "Choosing a pitch", "How each side pays").
    case 'pitch_not_free':
      return `${detail || 'That pitch'} is no longer free. Pick another.`;
    case 'invalid_pitch_choice':
      return "That pitch can't be booked for this game. Pick another.";
    case 'just_my_spot_removed':
      return 'Choose Pay for everyone or Pay for myself.';
    // B1d: Losers pay (spec 13 "Losers pay (Gipedo Pano in Booking v2)").
    case 'losers_pay_half_pitch_only':
      return 'Losers pay is for a half pitch.';
    case 'losers_pay_needs_way_to_pay':
      return 'Choose Pay for everyone or Pay for myself.';
    case 'losers_pay_too_far_ahead':
      return ruleText(
        (r) => `Losers pay can be booked at most ${daysText(r.gipedo_max_days)} ahead.`,
        'Losers pay can only be booked a few days ahead.',
      );
    case 'losers_pay_too_soon':
      return ruleText(
        (r) => `Book Losers pay at least ${hoursText(r.gipedo_opponent_hours)} before kickoff.`,
        'Losers pay must be booked further ahead.',
      );
    case 'accept_losers_pay':
      return 'This is Losers pay. Accept Losers pay to play.';
    case 'captain_pulls_out_side':
      return 'As captain, you pull your whole team out instead.';
    case 'losers_pay_play_whole_not_available':
      // Decided 24 November: on Losers pay the holds pay for the whole pitch.
      return 'Holds pay the whole pitch. Tap Play the whole pitch.';
    case 'not_losers_pay':
      return "This game isn't Losers pay.";
    case 'use_losers_pay_leave':
      return 'Losers pay game. Tap Leave this game on the booking.';
    case 'use_losers_pay_pull_out':
      return 'Losers pay game. Tap Pull team out on the booking.';
    case 'already_settled':
      return "You've already left this game.";
    case 'cash_whole_pitch_only':
      return 'Cash is for a whole pitch only.';
    case 'half_pitch_not_available':
      return "Half pitches aren't available yet. Book the whole pitch.";
    // Booking v2 after paying (B3): the opposition, publishing.
    case 'opposition_found':
      return 'Opposition found. Another captain accepted first.';
    case 'opposition_closed':
      return ruleText(
        (r) => `Invites close ${hoursText(r.gipedo_opponent_hours)} before kickoff.`,
        'Invites are closed for this game.',
      );
    case 'not_invited':
      return "You weren't invited to this game.";
    case 'not_half_pitch':
      return 'Only a half pitch has an opposition.';
    // S20A, Play as (Panos, 28 November): side A's team.
    case 'not_team_captain':
      return 'You can only play as a team you captain.';
    case 'team_invited':
      return "You can't play as a team you invited.";
    case 'side_a_team_locked':
      return 'The opposition accepted, so your team is set.';
    case 'booking_not_confirmed':
      return 'Your booking is still confirming. Try again in a minute.';
    case 'side_not_paid':
      return 'Pay for your side first, then publish.';
    case 'booking_full':
      return 'Every spot is taken.';
    case 'not_your_post':
      return "That's not your post.";
    case 'post_not_found':
      return 'That post is already gone.';
    case 'slot_full':
      return 'That slot just filled up. Pick another one.';
    case 'slot_in_past':
      return 'That time has passed. Pick a later slot.';
    case 'duplicate_booking':
      return 'You already have a booking here at that time.';
    case 'venue_not_found':
      return 'This venue no longer exists.';
    // Spec 13 "Demo venue": half pitch, Losers pay, credit, posts and the rest.
    case 'demo_not_available':
      return 'Not available at the demo venue.';
    case 'venue_not_live':
      return "This venue isn't taking bookings on Futty right now.";
    case 'beyond_booking_window':
      return ruleText(
        (r) =>
          `Too far ahead: up to ${daysText(r.window_standard_days)}, Premium ${r.window_premium_days}.`,
        'That day is too far ahead for your account.',
      );
    case 'invalid_pitches':
      return "This venue doesn't have that many pitches.";
    case 'invalid_time_range':
    case 'slot_not_on_grid':
      return 'Start and end on the hour or half hour.';
    case 'outside_opening_hours':
      return "That's outside the venue's opening hours.";
    case 'venue_closed':
      return 'The venue is closed that day. Pick another day.';
    case 'slot_blocked':
      return "The venue isn't taking bookings then. Pick another time.";
    case 'price_not_set':
      return "This venue hasn't set a price for that format yet.";
    case 'invalid_format':
      return "This venue doesn't offer that format.";
    // S4: Book a pitch (book_search).
    case 'invalid_days':
      return 'Pick up to three days from today.';
    case 'invalid_game_length':
      return 'Pick a game length on offer.';
    case 'invalid_type':
      return 'Pick indoor or outdoor.';
    case 'invalid_players_per_side':
    case 'six_a_side_not_allowed':
      return "6 v 6 isn't offered here. Book 5 v 5.";
    case 'mode_required':
    case 'invalid_payment_mode':
      return 'Choose who pays.';
    // Gipedo Pano (P8; spec 13, "Gipedo Pano").
    case 'team_required':
      return 'Choose the team this game is for.';
    case 'not_captain':
      return 'Only a team captain can do this.';
    case 'gipedo_too_far_ahead':
      return ruleText(
        (r) => `Gipedo Pano can only be booked up to ${daysText(r.gipedo_max_days)} ahead.`,
        "Gipedo Pano can't be booked that far ahead.",
      );
    case 'gipedo_too_soon':
      return ruleText(
        (r) =>
          `Gipedo Pano needs ${hoursText(r.gipedo_opponent_hours)} notice. Pick a later time.`,
        'Gipedo Pano needs more notice. Pick a later time.',
      );
    case 'credit_not_allowed':
      return "Credit can't pay a Gipedo Pano hold. Pay by card.";
    case 'use_gipedo_pull_out':
      return 'Gipedo Pano teams leave by pulling out. Tap Pull out.';
    case 'cannot_pull_out':
      return "You can't pull out of this game.";
    case 'match_not_ready':
      return "The match isn't ready yet. Try again in a minute.";
    case 'not_gipedo':
      return "This isn't a Gipedo Pano game any more.";
    case 'choice_not_due':
      return 'An opponent can still take this on. Check back later.';
    case 'already_chosen':
      return "You've already chosen what happens to this game.";
    case 'choice_closed':
      return ruleText(
        (r) => `Under ${hoursText(r.refund_cutoff_hours)} to kickoff, so it was cancelled free.`,
        'Kickoff is too close, so it was cancelled free.',
      );
    case 'invalid_choice':
      return 'Play it as a normal booking or cancel it free.';
    case 'post_closed':
      return 'This game is no longer looking for an opponent.';
    case 'cannot_rejoin':
      return "Your team pulled out, so it can't take this on.";
    // P1a: refunds stop at the booking's (or venue's) own cutoff, 6, 12 or 24
    // hours, which an error code doesn't carry: no hours here, never
    // app_rules' 6. The notice above Pay names the venue's own hours.
    case 'non_refundable_not_accepted':
      return 'Kickoff is soon, so non-refundable. Accept that to pay.';
    case 'cash_not_allowed':
      return "Cash isn't available when the booker pays for everyone.";
    case 'not_your_share':
      return 'You can only pay your own share.';
    case 'share_not_pending':
      return 'Your share is already paid.';
    case 'already_paid':
      return 'Your payment has already gone through.';
    case 'share_changed':
      return 'Your payment changed on another device. Check your booking.';
    case 'payment_window_closed':
      return ruleText(
        (r) =>
          `Not paid within ${minutesText(r.payment_window_minutes)}, so this booking was cancelled.`,
        "Payment wasn't completed in time, so this booking was cancelled.",
      );
    case 'saved_card_required':
      return "Saved cards aren't available yet. Pay by card instead.";
    case 'guarantee_closed':
      return "The game has started, so the card can't change.";
    case 'no_guarantee_to_update':
      return "This booking doesn't have a guarantee card to update.";
    case 'no_saved_card':
      return 'Pay your share first, then change your card here.';
    case 'booking_mismatch':
      return "That post doesn't match your booking's venue or format.";
    case 'already_invited':
      return "They've already been invited.";
    case 'already_in_booking':
      return "They're already in this game.";
    // Panos, 27 November: a player who left after paying can't rejoin.
    case 'player_left_game':
      return 'This player left this game.';
    case 'player_not_found':
      return 'No player with that username.';
    // S20A (b): player invites.
    case 'invites_closed':
      return 'The game has started. Invites are closed.';
    case 'not_member':
      return "You're not in that team.";
    case 'team_deleted':
    case 'team_not_found':
      return 'That team was deleted.';
    // S20, Book together: the friend can no longer be invited this way.
    case 'not_friends':
      return "You're no longer friends. Invite by username.";
    case 'blocked':
    case 'age_pair_refused':
      return "You can't invite this player.";
    case 'not_authenticated':
      return 'Sign in again to book.';
    case 'not_found':
      return 'That booking is already gone.';
    case 'not_your_booking':
      return "That's not your booking.";
    case 'already_cancelled':
      return 'That booking is already cancelled.';
    // P1a: the booking's own cutoff, as above.
    case 'too_late_to_cancel':
      return 'Kickoff is too close, so no refund now.';
    case 'booking_cancelled':
      return 'This booking has been cancelled.';
    case 'booking_not_found':
      return 'This booking could not be found.';
    case 'quote_changed':
      return 'The money changed. Check it again, then confirm.';
    case 'payment_in_progress':
      return 'A payment is going through. Try again in a minute.';
    case 'quote_required':
    case 'invalid_request':
      return 'Check what happens to the money first, then confirm.';
    case 'booking_started':
      return "The game has started, so it can't be cancelled.";
    case 'not_in_booking':
      return "You don't have a spot in this booking.";
    // P4a (Panos, 9 December): a confirmed La Rouleta's captain can't cancel
    // his whole team; each player can still cancel his own spot.
    case 'team_cancel_closed':
      return t('laRouleta.errors.team_cancel_closed');
    case 'use_whole_team':
      return 'You paid for everyone. Cancel the whole booking instead.';
    case 'legacy_booking':
      return 'This booking can only be cancelled as a whole.';
    case 'already_logged':
      return "You've already logged a result for this booking.";
    case 'too_early':
      return "That game hasn't finished yet.";
    case 'invalid_score':
      return 'Enter a valid score for both sides.';
    default:
      // QA 24 November: never the server's own text (SQL, a missing
      // function, an Edge Function's status line). Known codes are above.
      return SERVER_ERROR_FALLBACK;
  }
}

/** The one plain line for any server error that has no wording above. */
export const SERVER_ERROR_FALLBACK = 'Something went wrong. Try again.';

/** For the plain RPC paths (book_slot, log_booking_result) that still return
 *  a PostgrestError directly, message included. */
export function describeBookingError(error: PostgrestError) {
  return describeBookingErrorMessage(error.message);
}
