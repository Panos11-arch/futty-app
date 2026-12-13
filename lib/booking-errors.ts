import type { PostgrestError } from '@supabase/supabase-js';

import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { hoursWords, minutesWords, ruleText } from '@/lib/rules';

/** N4b-4c: "7 days" in the app's language («7 μέρες»). lib/rules.ts's
 *  daysText stays English for the Terms. */
export function daysWords(n: number): string {
  return tCount('payments.days', n);
}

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
    // Spec 13 "Moving bookings, refunds until kickoff and phone numbers":
    // no booking or join without a mobile.
    case 'phone_required':
      return t('accountPhone.ask');
    // Booking v2 (spec 13 "Choosing a pitch", "How each side pays").
    case 'pitch_not_free':
      return detail ? t('booking.errors.pitch_not_free', { pitch: detail }) : t('booking.errors.pitch_not_free_unnamed');
    case 'invalid_pitch_choice':
      return t('booking.errors.invalid_pitch_choice');
    case 'just_my_spot_removed':
      return t('booking.errors.chooseWay');
    // B1d: Losers pay (spec 13 "Losers pay (Gipedo Pano in Booking v2)").
    case 'losers_pay_half_pitch_only':
      return t('booking.errors.losers_pay_half_pitch_only');
    case 'losers_pay_needs_way_to_pay':
      return t('booking.errors.chooseWay');
    case 'losers_pay_too_far_ahead':
      return ruleText(
        (r) => t('booking.errors.losers_pay_too_far_ahead', { days: daysWords(r.gipedo_max_days) }),
        t('booking.errors.losers_pay_too_far_ahead_any'),
      );
    case 'losers_pay_too_soon':
      return ruleText(
        (r) => t('booking.errors.losers_pay_too_soon', { hours: hoursWords(r.gipedo_opponent_hours) }),
        t('booking.errors.losers_pay_too_soon_any'),
      );
    case 'accept_losers_pay':
      return t('booking.errors.accept_losers_pay');
    case 'captain_pulls_out_side':
      return t('booking.errors.captain_pulls_out_side');
    case 'losers_pay_play_whole_not_available':
      // Decided 24 November: on Losers pay the holds pay for the whole pitch.
      return t('booking.errors.losers_pay_play_whole_not_available');
    case 'not_losers_pay':
      return t('booking.errors.not_losers_pay');
    case 'use_losers_pay_leave':
      return t('booking.errors.use_losers_pay_leave');
    case 'use_losers_pay_pull_out':
      return t('booking.errors.use_losers_pay_pull_out');
    case 'already_settled':
      return t('booking.errors.already_settled');
    case 'cash_whole_pitch_only':
      return t('booking.errors.cash_whole_pitch_only');
    case 'half_pitch_not_available':
      return t('booking.errors.half_pitch_not_available');
    // Booking v2 after paying (B3): the opposition, publishing.
    case 'opposition_found':
      return t('booking.errors.opposition_found');
    case 'opposition_closed':
      return ruleText(
        (r) => t('booking.errors.opposition_closed', { hours: hoursWords(r.gipedo_opponent_hours) }),
        t('booking.errors.opposition_closed_any'),
      );
    case 'not_invited':
      return t('booking.errors.not_invited');
    case 'not_half_pitch':
      return t('booking.errors.not_half_pitch');
    // S20A, Play as (Panos, 28 November): side A's team.
    case 'not_team_captain':
      return t('booking.errors.not_team_captain');
    case 'team_invited':
      return t('booking.errors.team_invited');
    case 'side_a_team_locked':
      return t('booking.errors.side_a_team_locked');
    case 'booking_not_confirmed':
      return t('booking.errors.booking_not_confirmed');
    case 'side_not_paid':
      return t('booking.errors.side_not_paid');
    case 'booking_full':
      return t('booking.errors.booking_full');
    case 'not_your_post':
      return t('booking.errors.not_your_post');
    case 'post_not_found':
      return t('booking.errors.post_not_found');
    case 'slot_full':
      return t('booking.errors.slot_full');
    case 'slot_in_past':
      return t('booking.errors.slot_in_past');
    case 'duplicate_booking':
      return t('booking.errors.duplicate_booking');
    case 'venue_not_found':
      return t('booking.errors.venue_not_found');
    // Spec 13 "Demo venue": half pitch, Losers pay, credit, posts and the rest.
    case 'demo_not_available':
      return t('booking.errors.demo_not_available');
    case 'venue_not_live':
      return t('booking.errors.venue_not_live');
    case 'beyond_booking_window':
      return ruleText(
        (r) => 
          t('booking.errors.beyond_booking_window', { days: daysWords(r.window_standard_days), premiumDays: r.window_premium_days }),
        t('booking.errors.beyond_booking_window_any'),
      );
    case 'invalid_pitches':
      return t('booking.errors.invalid_pitches');
    case 'invalid_time_range':
    case 'slot_not_on_grid':
      return t('booking.errors.onTheHour');
    case 'outside_opening_hours':
      return t('booking.errors.outside_opening_hours');
    case 'venue_closed':
      return t('booking.errors.venue_closed');
    case 'slot_blocked':
      return t('booking.errors.slot_blocked');
    case 'price_not_set':
      return t('booking.errors.price_not_set');
    case 'invalid_format':
      return t('booking.errors.invalid_format');
    // S4: Book a pitch (book_search).
    case 'invalid_days':
      return t('booking.errors.invalid_days');
    case 'invalid_game_length':
      return t('booking.errors.invalid_game_length');
    case 'invalid_type':
      return t('booking.errors.invalid_type');
    case 'invalid_players_per_side':
    case 'six_a_side_not_allowed':
      return t('booking.errors.sixASide');
    case 'mode_required':
    case 'invalid_payment_mode':
      return t('booking.errors.whoPays');
    // Gipedo Pano (P8; spec 13, "Gipedo Pano").
    case 'team_required':
      return t('booking.errors.team_required');
    case 'not_captain':
      return t('booking.errors.not_captain');
    case 'gipedo_too_far_ahead':
      return ruleText(
        (r) => t('booking.errors.gipedo_too_far_ahead', { days: daysWords(r.gipedo_max_days) }),
        t('booking.errors.gipedo_too_far_ahead_any'),
      );
    case 'gipedo_too_soon':
      return ruleText(
        (r) => t('booking.errors.gipedo_too_soon', { hours: hoursWords(r.gipedo_opponent_hours) }),
        t('booking.errors.gipedo_too_soon_any'),
      );
    case 'credit_not_allowed':
      return t('booking.errors.credit_not_allowed');
    case 'use_gipedo_pull_out':
      return t('booking.errors.use_gipedo_pull_out');
    case 'cannot_pull_out':
      return t('booking.errors.cannot_pull_out');
    case 'match_not_ready':
      return t('booking.errors.match_not_ready');
    case 'not_gipedo':
      return t('booking.errors.not_gipedo');
    case 'choice_not_due':
      return t('booking.errors.choice_not_due');
    case 'already_chosen':
      return t('booking.errors.already_chosen');
    case 'choice_closed':
      return ruleText(
        (r) => t('booking.errors.choice_closed', { hours: hoursWords(r.refund_cutoff_hours) }),
        t('booking.errors.choice_closed_any'),
      );
    case 'invalid_choice':
      return t('booking.errors.invalid_choice');
    case 'post_closed':
      return t('booking.errors.post_closed');
    case 'cannot_rejoin':
      return t('booking.errors.cannot_rejoin');
    // P1a: refunds stop at the booking's (or venue's) own cutoff, 6, 12 or 24
    // hours, which an error code doesn't carry: no hours here, never
    // app_rules' 6. The notice above Pay names the venue's own hours.
    case 'non_refundable_not_accepted':
      return t('booking.errors.non_refundable_not_accepted');
    case 'cash_not_allowed':
      return t('booking.errors.cash_not_allowed');
    case 'not_your_share':
      return t('booking.errors.not_your_share');
    case 'share_not_pending':
      return t('booking.errors.share_not_pending');
    case 'already_paid':
      return t('booking.errors.already_paid');
    case 'share_changed':
      return t('booking.errors.share_changed');
    case 'payment_window_closed':
      return ruleText(
        (r) => t('booking.errors.payment_window_closed', { minutes: minutesWords(r.payment_window_minutes) }),
        t('booking.errors.payment_window_closed_any'),
      );
    case 'saved_card_required':
      return t('booking.errors.saved_card_required');
    case 'guarantee_closed':
      return t('booking.errors.guarantee_closed');
    case 'no_guarantee_to_update':
      return t('booking.errors.no_guarantee_to_update');
    case 'no_saved_card':
      return t('booking.errors.no_saved_card');
    case 'booking_mismatch':
      return t('booking.errors.booking_mismatch');
    case 'already_invited':
      return t('booking.errors.already_invited');
    case 'already_in_booking':
      return t('booking.errors.already_in_booking');
    // Panos, 27 November: a player who left after paying can't rejoin.
    case 'player_left_game':
      return t('booking.errors.player_left_game');
    case 'player_not_found':
      return t('booking.errors.player_not_found');
    // S20A (b): player invites.
    case 'invites_closed':
      return t('booking.errors.invites_closed');
    case 'not_member':
      return t('booking.errors.not_member');
    case 'team_deleted':
    case 'team_not_found':
      return t('booking.errors.team_deleted');
    // S20, Book together: the friend can no longer be invited this way.
    case 'not_friends':
      return t('booking.errors.not_friends');
    case 'blocked':
    case 'age_pair_refused':
      return t('booking.errors.cantInvite');
    case 'not_authenticated':
      return t('booking.errors.not_authenticated');
    case 'not_found':
      return t('booking.errors.not_found');
    case 'not_your_booking':
      return t('booking.errors.not_your_booking');
    case 'already_cancelled':
      return t('booking.errors.already_cancelled');
    // P1a: the booking's own cutoff, as above.
    case 'too_late_to_cancel':
      return t('booking.errors.too_late_to_cancel');
    case 'booking_cancelled':
      return t('booking.errors.booking_cancelled');
    case 'booking_not_found':
      return t('booking.errors.booking_not_found');
    case 'quote_changed':
      return t('booking.errors.quote_changed');
    case 'payment_in_progress':
      return t('booking.errors.payment_in_progress');
    case 'quote_required':
    case 'invalid_request':
      return t('booking.errors.quote_required');
    case 'booking_started':
      return t('booking.errors.booking_started');
    case 'not_in_booking':
      return t('booking.errors.not_in_booking');
    // P4a (Panos, 9 December): a confirmed La Rouleta's captain can't cancel
    // his whole team; each player can still cancel his own spot.
    case 'team_cancel_closed':
      return t('laRouleta.errors.team_cancel_closed');
    case 'use_whole_team':
      return t('booking.errors.use_whole_team');
    case 'legacy_booking':
      return t('booking.errors.legacy_booking');
    case 'already_logged':
      return t('booking.errors.already_logged');
    case 'too_early':
      return t('booking.errors.too_early');
    case 'invalid_score':
      return t('booking.errors.invalid_score');
    default:
      // QA 24 November: never the server's own text (SQL, a missing
      // function, an Edge Function's status line). Known codes are above.
      return serverErrorFallback();
  }
}

/** The one plain line for any server error that has no wording above, in
 *  the app's language (N4b-4c: was the constant SERVER_ERROR_FALLBACK). */
export function serverErrorFallback(): string {
  return t('ui.errors.tryAgain');
}

/** For the plain RPC paths (book_slot, log_booking_result) that still return
 *  a PostgrestError directly, message included. */
export function describeBookingError(error: PostgrestError) {
  return describeBookingErrorMessage(error.message);
}
