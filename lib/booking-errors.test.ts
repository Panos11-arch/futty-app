import { readFileSync } from 'fs';
import { join } from 'path';

import { describeBookingErrorMessage, SERVER_ERROR_FALLBACK } from './booking-errors';
import { i18n } from '@/lib/i18n';
import { primeRules } from '@/lib/rules.fixtures';

/** Words in a line, as the Words rules count them (spec 15, 0.7). */
function wordCount(line: string) {
  return line.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Lines spec 13 gives word for word: 13 wins over 15 (CLAUDE.md, rule 1). */
const SPEC_13_WORDS: Record<string, number> = {
  // Spec 13, "Gipedo Pano": "Gipedo Pano can only be booked up to 5 days ahead."
  gipedo_too_far_ahead: 11,
};

/** Every error code the switch knows, read from the source so a new code is
 *  checked without anyone adding it here. */
const ALL_CODES = [...readFileSync(join(__dirname, 'booking-errors.ts'), 'utf8').matchAll(/case '([a-z0-9_]+)':/g)].map(
  (m) => m[1],
);

// S23a, Words (spec 15, 0.7): an error is one line of at most 10 words,
// saying what happened and what to do. With the rules loaded and without.
describe('Words: every error is one line of at most 10 words', () => {
  it('reads every code', () => {
    expect(ALL_CODES.length).toBeGreaterThan(100);
  });

  it.each(ALL_CODES)('%s, with the rules', (code) => {
    const line = describeBookingErrorMessage(code, 'Pitch 2');
    expect(line).not.toBe(SERVER_ERROR_FALLBACK);
    expect(line).not.toMatch(/\n/);
    expect(wordCount(line)).toBeLessThanOrEqual(SPEC_13_WORDS[code] ?? 10);
  });

  it.each(ALL_CODES)('%s, before the rules load', (code) => {
    primeRules(null);
    const line = describeBookingErrorMessage(code);
    expect(line).not.toMatch(/\n/);
    expect(wordCount(line)).toBeLessThanOrEqual(10);
  });
});

// Spec 13's rules as the migration's defaults (P10): the text below reads them.
beforeEach(() => {
  primeRules();
});

describe('describeBookingErrorMessage', () => {
  // Every code book_slot raises gets a sentence, not the raw code.
  it.each([
    'slot_full',
    'slot_blocked',
    'venue_closed',
    'price_not_set',
    'outside_opening_hours',
    'invalid_format',
    'invalid_pitches',
    'six_a_side_not_allowed',
    'venue_not_live',
    'beyond_booking_window',
    'mode_required',
    'invalid_payment_mode',
    // book_search (S4)
    'invalid_days',
    'invalid_game_length',
    'invalid_type',
    // create-share-payment
    'non_refundable_not_accepted',
    'cash_not_allowed',
    'not_your_share',
    'share_not_pending',
    'share_changed',
    'already_paid',
    'payment_window_closed',
    'saved_card_required',
    // update-guarantee-card
    'guarantee_closed',
    'no_guarantee_to_update',
    'no_saved_card',
    // booking_detail, cancellation_quote and cancel-booking (P5b)
    'booking_not_found',
    'quote_changed',
    'quote_required',
    'booking_started',
    'not_in_booking',
    'use_whole_team',
    'legacy_booking',
    'invalid_request',
  ])('%s has a message', (code) => {
    const message = describeBookingErrorMessage(code);
    expect(message).not.toBe(code);
    expect(message.length).toBeGreaterThan(0);
  });

  it('tells a blocked slot apart from a full one', () => {
    expect(describeBookingErrorMessage('slot_blocked')).not.toBe(describeBookingErrorMessage('slot_full'));
  });

  // booking_cancelled is also raised when paying a share of a cancelled
  // booking, so it can't talk about logging a result.
  it('booking_cancelled says the booking is cancelled, not about results', () => {
    const message = describeBookingErrorMessage('booking_cancelled');
    expect(message).toMatch(/cancelled/i);
    expect(message).not.toMatch(/result/i);
  });

  // P1a/P1b: refunds stop at the booking's or venue's own cutoff (6, 12 or
  // 24 hours), which an error code doesn't carry, so these name no hours:
  // never app_rules' 6 (and never 30 minutes).
  it.each([
    ['too_late_to_cancel', 'Kickoff is too close, so no refund now.'],
    ['non_refundable_not_accepted', 'Kickoff is soon, so non-refundable. Accept that to pay.'],
  ])('%s names no hours', (code, words) => {
    const message = describeBookingErrorMessage(code);
    expect(message).toBe(words);
    expect(message).not.toMatch(/\d/);
  });

  // QA 24 November, bugs 1 and 2: never a raw server error, one plain fallback.
  it.each([
    'something_new',
    'Could not find the function public.booking_quote_v2(p_day, p_end, p_format, p_players_per_side, p_start, p_venue_id) in the schema cache',
    'column squad_posts.side does not exist',
    'Edge Function returned a non-2xx status code',
    '',
  ])('never shows a raw server message: %s', (message) => {
    expect(describeBookingErrorMessage(message)).toBe('Something went wrong. Try again.');
  });
});

describe('Gipedo Pano (P8)', () => {
  it.each([
    'team_required',
    'not_captain',
    'gipedo_too_soon',
    'credit_not_allowed',
    'use_gipedo_pull_out',
    'cannot_pull_out',
    'match_not_ready',
    'not_gipedo',
    'choice_not_due',
    'already_chosen',
    'choice_closed',
    'invalid_choice',
    'post_closed',
    'cannot_rejoin',
  ])('%s has a message', (code) => {
    expect(describeBookingErrorMessage(code)).not.toBe(code);
  });

  it('more than 5 days ahead says exactly what spec 13 says', () => {
    expect(describeBookingErrorMessage('gipedo_too_far_ahead')).toBe('Gipedo Pano can only be booked up to 5 days ahead.');
  });

  // S23a: one short line; the ways to pay are on the payment sheet.
  it('who pays asks to choose', () => {
    expect(describeBookingErrorMessage('mode_required')).toBe('Choose who pays.');
  });

  it('cancelling while a hold is being taken asks to try again in a minute', () => {
    expect(describeBookingErrorMessage('payment_in_progress')).toBe('A payment is going through. Try again in a minute.');
  });
});

describe('B1d: Losers pay, in words', () => {
  it.each([
    ['losers_pay_half_pitch_only', 'Losers pay is for a half pitch.'],
    ['losers_pay_needs_way_to_pay', 'Choose Pay for everyone or Pay for myself.'],
    ['accept_losers_pay', 'This is Losers pay. Accept Losers pay to play.'],
    ['captain_pulls_out_side', 'As captain, you pull your whole team out instead.'],
    ['losers_pay_play_whole_not_available', 'Holds pay the whole pitch. Tap Play the whole pitch.'],
    ['use_losers_pay_leave', 'Losers pay game. Tap Leave this game on the booking.'],
    ['use_losers_pay_pull_out', 'Losers pay game. Tap Pull team out on the booking.'],
    ['already_settled', "You've already left this game."],
  ])('%s', (code, words) => {
    expect(describeBookingErrorMessage(code)).toBe(words);
  });

  it('the 24 hours come from the rules (decided 24 November)', () => {
    expect(describeBookingErrorMessage('losers_pay_too_soon')).toBe('Book Losers pay at least 24 hours before kickoff.');
  });

  it('the 5 days come from the rules', () => {
    expect(describeBookingErrorMessage('losers_pay_too_far_ahead')).toMatch(/^Losers pay can (be booked at most 5 days ahead|only be booked a few days ahead)\.$/);
  });
});

// S20A, Play as (Panos, 28 November): side A's team.
describe('Play as refusals', () => {
  it.each([
    ['not_team_captain', 'You can only play as a team you captain.'],
    ['team_invited', "You can't play as a team you invited."],
    ['side_a_team_locked', 'The opposition accepted, so your team is set.'],
  ])('%s: one line, at most 10 words', (code, line) => {
    expect(describeBookingErrorMessage(code)).toBe(line);
    expect(line.split(' ').length).toBeLessThanOrEqual(10);
  });
});

// S20A (b): inviting players (spec 13 "Player invites").
describe('Player invite refusals', () => {
  it.each([
    ['invites_closed', 'The game has started. Invites are closed.'],
    ['not_member', "You're not in that team."],
    ['team_deleted', 'That team was deleted.'],
    ['team_not_found', 'That team was deleted.'],
    ['side_not_paid', 'Pay for your side first, then publish.'],
    // Panos, 27 November: a player who left after paying can't rejoin.
    ['player_left_game', 'This player left this game.'],
  ])('%s: one line, at most 10 words', (code, line) => {
    expect(describeBookingErrorMessage(code)).toBe(line);
    expect(line.split(' ').length).toBeLessThanOrEqual(10);
  });
});

// S20, Book together: inviting a preselected friend the server no longer allows.
describe('Book together refusals', () => {
  it.each([
    ['not_friends', "You're no longer friends. Invite by username."],
    ['blocked', "You can't invite this player."],
    ['age_pair_refused', "You can't invite this player."],
  ])('%s: one line, at most 10 words', (code, line) => {
    expect(describeBookingErrorMessage(code)).toBe(line);
    expect(line.split(' ').length).toBeLessThanOrEqual(10);
  });
});

describe('P4a: a confirmed La Rouleta', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it("team_cancel_closed: the captain's team can't cancel, in English and Greek", async () => {
    expect(describeBookingErrorMessage('team_cancel_closed')).toBe(
      "This La Rouleta is confirmed, so your team can't cancel.",
    );
    await i18n.changeLanguage('el');
    expect(describeBookingErrorMessage('team_cancel_closed')).toBe(
      'Το La Rouleta επιβεβαιώθηκε, οπότε η ομάδα σου δεν μπορεί να ακυρώσει.',
    );
  });
});
