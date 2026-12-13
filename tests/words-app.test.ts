// No long sentences (Panos, 1 December, from his TestFlight recording; spec 15
// 0.7 "Words and UX rules"). Every line any screen can show, in app/,
// components/ and lib/, is one line of at most 10 words. Empty states and
// "not yet" lines are one sentence. Text is only longer on the pages where
// explanations live (Help, Terms, How it works and the other policy pages),
// and in the spec 13 money and rules lines listed in KEPT, which stay word for
// word until Panos shortens them in the spec. It reads the source
// (tests/words-source.ts), so a new string anywhere is checked without anyone
// adding it here.
import { expand, stringsIn, wordCount, type Found } from './words-source';

/** Where explanations live, and code that never reaches a screen. */
const EXEMPT = [
  'app/account/help.tsx',
  'app/account/terms.tsx',
  'app/account/privacy-policy.tsx',
  'app/account/child-safety.tsx',
  'app/account/how-it-works.tsx',
  'app/community-guidelines.tsx',
  'app/dev/',
  'lib/terms',
  'lib/posts/guidelines.ts',
  'lib/flags/',
  // A developer's error when .env is missing; never in a build.
  'lib/supabase.ts',
  // Refuses an e2e build pointed at production; never shown to a player.
  'lib/e2e-guard.ts',
];

const SOURCES = [...new Set(['app', 'components', 'lib'].flatMap(expand))].filter(
  (f) => !EXEMPT.some((e) => f.startsWith(e)),
);
/** N4: the words moved into lib/i18n/en.json are checked as if still in the
 *  code. help.* is where explanations live, as help.tsx is exempt. The rule
 *  reads the English; the Greek says the same in its own words. */
type Tree = { [key: string]: string | Tree };
/** N4b-5d: a key whose last part ends in "Hint" or "Label" (watchHint,
 *  starsLabel) is VoiceOver text only, skipped here as accessibilityHint and
 *  accessibilityLabel were skipped in the code before they moved to en.json. */
const VOICE_OVER_KEY = /(Hint|Label)$/;
function isVoiceOverKey(full: string): boolean {
  return VOICE_OVER_KEY.test(full.split('.').pop() ?? '');
}
/** Where explanations live: Help (help.*) and, N4b-1b, the reading pages'
 *  own words (account.docs.*: How Futty works, the Terms intro), as their
 *  .tsx files are in EXEMPT. Every other account.* key keeps the limit. */
function isExplanationKey(full: string): boolean {
  return full.startsWith('help.') || full.startsWith('account.docs.');
}
function i18nWords(tree: Tree, prefix = ''): Found[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value !== 'string') return i18nWords(value, full);
    if (isExplanationKey(full) || isVoiceOverKey(full)) return [];
    // {method} and the like are one value on screen: words-source writes them "x".
    return [{ where: `lib/i18n/en.json ${full}`, text: value.replace(/\{\w+\}/g, 'x'), prop: 'i18n', element: 'i18n' }];
  });
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const I18N = i18nWords(require('../lib/i18n/en.json') as Tree);

const ALL = [...SOURCES.flatMap(stringsIn), ...I18N];

/** Messages a player sends to someone else through the share sheet: never on a Futty screen. */
const SHARED = new Set([
  'Play with me on Futty — book pitches, join squads, and track your games.',
  'It\'s not on the app store yet — ask me how to get it.',
  'Once you\'ve signed up, send me your username (I\'m @ x ) so I can add you to the team.',
  // N4b-4a: the same share message, now in the words file (bookSearch.inviteShare).
  'Once you\'ve signed up, send me your username (I\'m @x) so I can add you to the team.',
]);

/**
 * Spec 13 money and rules lines over 10 words, kept word for word: each says
 * who pays what, when, or what happens to a hold, a refund or credit, and a
 * shorter line would change or drop part of the rule. Listed in the PR for
 * Panos to shorten in the spec first.
 */
const KEPT: Record<string, string> = {
  // E1 decision 7: the EFEK pop-up's line, Panos's own sentence.
  'x invited you to their team in the EFEK tournament. You can be in only one EFEK team.': 'E1 decision 7, the EFEK pop-up',
  // Premium to play (7 December): the prompt's own sentence for a team invite.
  'This team plays in a league. You need Premium to join it.': 'Premium to play, joining a team',
  // N4c-1a: competition_premium_tick's own sentences, kept word for word in
  // the push words (a converted notification says exactly what it said before).
  "x didn't have x players with Premium at kickoff, so x win by forfeit.": 'N4c-1a, a league forfeit (server sentence)',
  "x didn't have x players with Premium at kickoff. The organiser will set the result.":
    'N4c-1a, a tournament game (server sentence)',
  'Neither team had enough players with Premium at kickoff. The organiser will set the result.':
    'N4c-1a, a tournament game (server sentence)',
  // N4c-2a: the Monday venue email's own sentences (an email, not a screen),
  // kept word for word in the email words.
  'Money: Futty and Stripe fees are not part of your revenue.': 'N4c-2a, the Monday venue email (fees)',
  'To stop these emails, turn off Weekly email in Venue dashboard, Insights.': 'N4c-2a, the Monday venue email (stop)',
  // N4c-1b: admin_moderate's statements of reasons (DSA: what, why, how to
  // appeal, and a suspension's exact end) and notify_squad_post_created's
  // sentence, kept word for word in the push words.
  "You can't post, comment or like until x x: x. Appeal: x": 'N4c-1b, a suspension (server sentence, DSA)',
  'You can no longer post, comment or like: x. Appeal: x': 'N4c-1b, a ban (server sentence, DSA)',
  'x is looking for a x-level opponent — x at x, x x': 'N4c-1b, a squad post (server sentence)',
  // N4c-1c: the match and Team of the Week notices' own sentences, kept word
  // for word in the push words.
  'Check the score with the other captain. x of x tries left.': 'N4c-1c, log_match_result (server sentence)',
  'x x–x x. Who was man of the match? Voting closes today at x.': 'N4c-1c, match_motm_notify (server sentence)',
  'x x–x x. Who was man of the match? Voting closes tomorrow at x.': 'N4c-1c, match_motm_notify (server sentence)',
  'Confirm the score, vote for man of the match and rate the players.': 'N4c-1c, match_reminders_tick (server sentence, WhatsApp too)',
  "You'd have made the x x Team of the Week (x). Get Futty Premium to be eligible.": 'N4c-1c, team_of_the_week_tick (server sentence)',
  "You'd have made the All Cyprus x Team of the Week (x). Get Futty Premium to be eligible.":
    'N4c-1c, team_of_the_week_tick (server sentence)',
  "You've earned the x streak badge. Go Premium to unlock it.": 'N4c-1c, streak_badges_tick (server sentence)',
  // P4a: La Rouleta. The captain's line is Panos's own sentence (9 December);
  // the warning is the prompt's ("still needs N teams, cancelled at 24 hours
  // unless they join"); the push words are the server's stored English, kept
  // word for word (N4c-1a).
  'Your team pays x for the La Rouleta, split between its players. With fewer than x, each pays more after the match.':
    'P4a, the captain\'s line (Panos, 9 December)',
  "Sign-ups close x hours before kickoff. With fewer than 4 teams then, it's cancelled and everyone gets everything back.":
    'spec 13, La Rouleta sign-up deadline',
  'x invited x to a La Rouleta at x on x at x.': 'P4a, la_rouleta_invite (server sentence)',
  "Your La Rouleta at x on x at x still needs x team. Unless it joins, it's cancelled x hours before kickoff and everyone gets everything back. A captain can cancel their team now and get everything back.":
    'P4a, the 24h30 warning (server sentence)',
  "Your La Rouleta at x on x at x still needs x teams. Unless they join, it's cancelled x hours before kickoff and everyone gets everything back. A captain can cancel their team now and get everything back.":
    'P4a, the 24h30 warning (server sentence)',
  "Your La Rouleta at x on x at x didn't get 4 teams, so it's cancelled. You get everything back.":
    'P4a, la_rouleta_cancelled (server sentence)',
  "x's card couldn't be held, so their spot in your La Rouleta at x on x at x is free. Invite a teammate to fill it.":
    'P4a, la_rouleta_spot_released (server sentence)',
  "We couldn't hold x for your La Rouleta at x on x at x. Update your card, or your spot is released x hours before kickoff.":
    'P4a, la_rouleta_hold_failed (server sentence)',
  // N4c-1d: the booking, opponent and Gipedo Pano notices' own sentences,
  // kept word for word in the push words.
  'A player dropped out of your game at x on x at x. Invite someone to fill the spot.':
    'N4c-1d, cancel_booking_internal_modes / booking_player_lapse_due (server sentence)',
  "x didn't pay in time for x on x at x, so a spot is free again.":
    'N4c-1d, cancel_booking_internal_modes / booking_player_lapse_due (server sentence)',
  "You didn't pay within x for x on x at x, so your spot went back to the game.":
    'N4c-1d, booking_player_lapse_due (server sentence)',
  'Your game at x on x at x is now on x. Everything else stays the same.':
    'N4c-1d, venue_move_booking (server sentence)',
  'x invited you to play at x on x at x.':
    'N4c-1d, booking_invite_send (server sentence)',
  'x invited you to bring a team and play against them at x on x at x.':
    'N4c-1d, invite_opposition (server sentence)',
  'x invited your team to play against them at x on x at x.':
    'N4c-1d, invite_opposition (server sentence)',
  'x cancelled their side of x on x at x less than x before kickoff. Your game goes ahead.':
    'N4c-1d, booking_side_left / losers_pay_pull_out (server sentence)',
  'x cancelled their half of x on x at x. The slot is yours: invite an opponent.':
    'N4c-1d, booking_side_left / losers_pay_pull_out (server sentence)',
  'x cancelled their side of x on x at x, so your invite is open again.':
    'N4c-1d, booking_side_left / losers_pay_pull_out (server sentence)',
  'The other team pulled out. They pay for the pitch, and your hold is released.':
    'N4c-1d, booking_side_left / losers_pay_pull_out (server sentence)',
  "x didn't pay within x for x on x at x, so your invite is open again.":
    'N4c-1d, booking_side_b_lapse_due / opponent_lapse_side_b (server sentence)',
  "You didn't pay within x for x on x at x, so the place went back to the invite.":
    'N4c-1d, booking_side_b_lapse_due / opponent_lapse_side_b (server sentence)',
  "x didn't pay before the opposition deadline for x on x at x.":
    'N4c-1d, booking_side_b_lapse_due / opponent_lapse_side_b (server sentence)',
  "You didn't pay before the opposition deadline for x on x at x, so the place was released.":
    'N4c-1d, booking_side_b_lapse_due / opponent_lapse_side_b (server sentence)',
  "No team at your level is free yet. We're still looking.":
    'N4c-1d, opponent_offer_next (server sentence)',
  'Both captains accepted x on x at x. Pay by x.':
    'N4c-1d, answer_opponent_offer (server sentence)',
  "Your opponent for x on x at x dropped out. We're looking for another team.":
    'N4c-1d, opponent_on_side_removed (server sentence)',
  'x withdrew their offer for your Gipedo Pano game at x on x at x, so your post is open again.':
    'N4c-1d, gipedo_withdraw_offer (server sentence)',
  "x withdrew their offer for your Gipedo Pano game at x on x at x, It's less than x to kickoff, so the post stays closed and you'll be asked how to play it.":
    'N4c-1d, gipedo_withdraw_offer (server sentence)',
  "x didn't place their hold within x for your Gipedo Pano game at x on x at x, so your post is open again.":
    'N4c-1d, gipedo_withdraw_offer (server sentence)',
  "x didn't place their hold within x for your Gipedo Pano game at x on x at x, It's less than x to kickoff, so the post stays closed and you'll be asked how to play it.":
    'N4c-1d, gipedo_withdraw_offer (server sentence)',
  'x pulled out of your Gipedo Pano game at x on x at x less than x before kickoff, so they pay the pitch and your hold is released.':
    'N4c-1d, gipedo_pull_out (server sentence)',
  'x pulled out of your Gipedo Pano game at x on x at x. Your hold stays and your post is open again.':
    'N4c-1d, gipedo_pull_out (server sentence)',
  // N4c-1e: the money notices' own sentences, kept word for word in the
  // push words.
  'You get x back. Choose venue credit within x, or it goes back to your card.':
    'N4c-1e, cancel_booking_internal_modes / cancellation_refund_words (server sentence)',
  'It was cancelled less than x before kickoff, so no money goes back.':
    'N4c-1e, cancel_booking_internal_modes / cancellation_refund_words (server sentence)',
  'You get x back: x to your card and x to your credit at x. x hands back x in cash.':
    'N4c-1e, cancel_booking_internal_modes / cancellation_refund_words (server sentence)',
  'You get x back: x to your card and x to your credit at x.':
    'N4c-1e, cancel_booking_internal_modes / cancellation_refund_words (server sentence)',
  'You get x back to your card. x hands back x in cash.':
    'N4c-1e, cancel_booking_internal_modes / cancellation_refund_words (server sentence)',
  'You get x back to your credit at x. x hands back x in cash.':
    'N4c-1e, cancel_booking_internal_modes / cancellation_refund_words (server sentence)',
  'x was taken from your hold for x on x at x.':
    'N4c-1e, gipedo_settlement_done (server sentence)',
  'Your hold for x on x at x had expired, so you owe x.':
    'N4c-1e, gipedo_settlement_done (server sentence)',
  "Your bank needs you to confirm your card for your booking's guarantee. Your booking stays on. Open the booking to confirm it.":
    'N4c-1e, guarantee_hold_failed (server sentence)',
  "We couldn't hold your card as the guarantee for your booking. Your booking stays on. Update your card and we'll try again.":
    'N4c-1e, guarantee_hold_failed (server sentence)',
  'We charged x for your game at x on x at x: x players joined, so the pitch price was shared between them.':
    'N4c-1e, collection_top_up_paid (server sentence)',
  "You owe x to x for cancelling your team's game at x on x at x. Until it's paid you can't book, join a game or pay cash. Pay it in the app.":
    'N4c-1e, create_venue_debt (server sentence)',
  "You owe x to x for your game at x on x at x. Until it's paid you can't book, join a game or pay cash. Pay it in the app.":
    'N4c-1e, create_venue_debt (server sentence)',
  'x marked your x as paid. You can book and join games again.':
    'N4c-1e, debt_settled_now (server sentence)',
  'Your x is paid. You can book and join games again.':
    'N4c-1e, debt_settled_now (server sentence)',
  "Payment wasn't completed within x, so the booking was cancelled and the pitch released.":
    'N4c-1e, expire_unpaid_booking (server sentence)',
  'Your game at x on x at x is cancelled. Nobody took it on and no choice was made by x before kickoff, so it was cancelled free and everyone gets their money back.':
    'N4c-1e, booking_cancel_free and its callers (server sentence)',
  'Your game at x on x at x is cancelled. Nobody took it on, so it was cancelled free and everyone gets their money back.':
    'N4c-1e, booking_cancel_free and its callers (server sentence)',
  'Your game at x on x at x is cancelled. The captain cancelled it free, so everyone gets their money back.':
    'N4c-1e, booking_cancel_free and its callers (server sentence)',
  'Your game at x on x at x is cancelled. The captain pulled the side out, so x per player was kept and the rest is released.':
    'N4c-1e, booking_cancel_free and its callers (server sentence)',
  'Your Gipedo Pano game at x on x at x is cancelled. Nobody took it on and no choice was made by x before kickoff, so it was cancelled free and the hold released.':
    'N4c-1e, gipedo_cancel_booking and its callers (server sentence)',
  'Your Gipedo Pano game at x on x at x is cancelled. Nobody took it on, so it was cancelled free and the hold released.':
    'N4c-1e, gipedo_cancel_booking and its callers (server sentence)',
  'Your Gipedo Pano game at x on x at x is cancelled. The booking team cancelled before anyone took it on; holds are released.':
    'N4c-1e, gipedo_cancel_booking and its callers (server sentence)',
  "Your Gipedo Pano game at x on x at x is cancelled. The booking team pulled out, so the slot is freed and the other team's hold is released.":
    'N4c-1e, gipedo_cancel_booking and its callers (server sentence)',
  'x cancelled your game at x on x at x. x':
    'N4c-1e, cancel_booking_internal_modes (server sentence)',
  'Your captain cancelled your game at x on x at x. x':
    'N4c-1e, cancel_booking_internal_modes (server sentence)',
  'Your captain cancelled your game at x on x at x. ':
    'N4c-1e, cancel_booking_internal_modes (server sentence)',
  'The booker cancelled your game at x on x at x. x':
    'N4c-1e, cancel_booking_internal_modes (server sentence)',
  'The booker cancelled your game at x on x at x. ':
    'N4c-1e, cancel_booking_internal_modes (server sentence)',
  "Not everyone's spot was confirmed in time, so this booking was cancelled — no one was charged.":
    'N4c-1e, cancel-unpaid-bookings (server sentence)',
  "We couldn't take the x for cancelling your team's game (x players x x). The game is still cancelled. Update your card and we'll try again.":
    'N4c-1e, cancellation_fee_attempted (server sentence)',
  "Your payment wasn't completed in time, so your card wasn't charged and your credit is back. Pay again within x to keep your booking, or it's cancelled and the pitch released.":
    'N4c-1e, release_share_credit_reservation_modes (server sentence)',
  "Your payment wasn't completed in time, so your card wasn't charged and your credit is back. Pay again to keep your spot.":
    'N4c-1e, release_share_credit_reservation_modes (server sentence)',
  "Your payment for x, x, x didn't go through. Pay x to keep your spot.":
    'N4c-1e, release_share_credit_reservation_modes (server sentence)',
  "Your game starts in less than x, so it's non-refundable. Your card wasn't charged: accept the notice and pay again.":
    'N4c-1e, share_payment_held_modes (server sentence)',
  "Your game starts in less than x, so it's non-refundable. Your credit wasn't used: accept the notice and pay again.":
    'N4c-1e, share_card_saved (server sentence)',
  'x vs x — x at x, x x. Pay your share to lock in the match.':
    'N4c-1e, notify-opposition-matched (server sentence)',
  'The hold on your card for an upcoming game expired. Re-confirm your share to keep your spot.':
    'N4c-1e, stripe-webhook (server sentence)',
  "Nobody has taken on your Gipedo Pano game at x on x at x. Play it as a normal booking for x, or cancel free and your hold is released. If you don't choose by x before kickoff, it's cancelled free.":
    'N4c-1e, gipedo_no_opponent_due (server sentence)',
  'x says conditions may be unsuitable on x at x. Normal cancellation rules apply: cancel at least x before kickoff to get your money back, less x.':
    'N4c-1e, flag_conditions (server sentence)',
  'x says conditions may be unsuitable on x at x. Normal cancellation rules apply: cancel at least x before kickoff to keep your money as credit at x.':
    'N4c-1e, flag_conditions (server sentence)',
  "Still no opponent for your game at x on x at x. Pay the whole pitch and play for x more, or cancel free. If you don't choose by x before kickoff, it's cancelled free.":
    'N4c-1e, booking_no_opponent_reminder_due (server sentence)',
  'Pay x by card now, or x will be charged for your spot.':
    'N4c-1e, send_cash_prompts (server sentence)',
  'Pay x by card now, or remain in debt to x.':
    'N4c-1e, send_cash_prompts (server sentence)',
  'If nobody else joins, each player pays x extra after the match.':
    'N4c-1e, send_short_game_warnings (server sentence)',
  'x of your credit at x was refunded to your card.':
    'N4c-1e, credit_purchase_refunded (server sentence)',
  'x of your credit at x is on hold while your bank reviews a payment.':
    'N4c-1e, credit_purchase_dispute_opened (server sentence)',
  "x of your credit at x was removed after your bank's decision.":
    'N4c-1e, credit_purchase_dispute_closed (server sentence)',
  // N4c-1e2: no_opponent's and booking_switched's own sentences, kept word for
  // word in the push words (a clause that follows a sentence starts with its space).
  "Nobody has taken on your game at x on x at x. x, or cancel free and everyone gets their money back. If you don't choose by x before kickoff, it's cancelled free.":
    'N4c-1e2, booking_no_opponent_due (server sentence)',
  "x cancelled their side of x on x at x. x, or cancel free and everyone gets their money back. If you don't choose by x before kickoff, it's cancelled free.":
    'N4c-1e2, booking_side_left (server sentence)',
  'Play it as a whole pitch (your x hold is the payment)':
    'N4c-1e2, no_opponent_play_words (server sentence)',
  'Play it as a whole pitch (each player pays x from his hold, and your x guarantee covers unpaid spots)':
    'N4c-1e2, no_opponent_play_words (server sentence)',
  'x switched your game on x at x to x v xx and took you off it. x':
    'N4c-1e2, switch_notice_body (server sentence)',
  'x switched your game on x at x to x v xx.x x':
    'N4c-1e2, switch_notice_body (server sentence)',
  'x switched your game on x at x to x v xx.xx':
    'N4c-1e2, switch_notice_body (server sentence)',
  ' You get x back to your card when your payment is taken.':
    'N4c-1e2, switch_notice_body (server sentence)',
  ' You get x credit at x when your payment is taken.':
    'N4c-1e2, switch_notice_body (server sentence)',
  "Your payment hold was released, so you won't be charged. x hands back x in cash.":
    'N4c-1e2, switch_notice_body / cancellation_refund_words (server sentence)',
  // R6: Your payments' info card for a short game, spec 13's own sentence.
  'If fewer players join than the booking is for, the players who joined split the full pitch price, charged as a top-up after the match.':
    'spec 13, short games',
  // The cancellation line on the payment sheet (place 2) and the venue page's copy of it.
  'Cancel for a full refund until x after paying or x before kickoff, whichever comes first.': 'spec 13, cancellation',
  'After that, until x before kickoff, x is kept for each player paid for and the rest becomes credit at this venue. Paying the pitch in cash, only the service fee is at stake.':
    'spec 13, cancellation',
  'Cancel within x of paying and get everything back, if you booked more than x before kickoff.': 'spec 13, cancellation',
  'After that, x is kept and the rest becomes credit at this venue, until x before kickoff.': 'spec 13, cancellation',
  // P1a (decided 7 December): the same lines for a booking under the no-credit policy.
  'After that, until x before kickoff, x is kept for each player paid for and the rest goes back to your card (credit you paid with goes back to your credit). Paying the pitch in cash, at most x is kept and the venue hands back the rest.':
    'spec 13, cancellation (7 December policy)',
  'After that, x is kept and the rest goes back to your card, until x before kickoff. Credit you paid with goes back to your credit.':
    'spec 13, cancellation (7 December policy)',
  'Cancel in the next x and you get your money back, minus x for each player.': 'spec 13, cancellation (7 December policy)',
  // P1b: the countdown moved to lib/i18n (cancel.countdown.*), where "{fee}."
  // reads "x." with no space.
  'Cancel in the next x and you get your money back, minus x.': 'spec 13, cancellation (7 December policy)',
  'Free to cancel for x after paying, if it\'s more than x before kickoff.': 'spec 13, cancellation',
  // Spec 13, "Moving bookings, refunds until kickoff and phone numbers" §2 (13 December): the same lines for "until kickoff".
  'After that, x per person is kept until kickoff and the rest goes back to your card. Credit you paid with goes back to your credit.':
    'spec 13, refunds until kickoff',
  'Cancel for a full refund until x after paying or until kickoff, whichever comes first.': 'spec 13, refunds until kickoff',
  'After that, until kickoff, x is kept for each player paid for and the rest goes back to your card (credit you paid with goes back to your credit). Paying the pitch in cash, at most x is kept and the venue hands back the rest.':
    'spec 13, refunds until kickoff',
  'Free to cancel for x after paying, then x per person until kickoff.': 'spec 13, refunds until kickoff',
  // Booking detail: cancelling, refunds, credit and unpaid charges.
  'Cancel in the next x and you get credit at x, minus x for each player.': 'spec 13, cancellation',
  'Cancel in the next x and your credit at x comes back, minus up to x.': 'spec 13, cancellation',
  'Cancel in the next x and you get credit at x, minus x.': 'spec 13, cancellation',
  // N4b-4b: the booking screen's lines, now read from en.json (booking.*),
  // where a {value} is "x." not "x .", each sentence whole.
  'You get x back: the hold on your card is released and x goes back to your credit at x.': 'spec 13, holds and credit',
  'You get x back. The hold on your card is released.': 'spec 13, holds and credit',
  'You get x back. It goes back to your credit at x.': 'spec 13, holds and credit',
  'You get x back, by card refund or as credit at x.': 'spec 13, refunds',
  'A player whose payment was already taken chooses a card refund or credit within x.': 'spec 13, refunds',
  'A player whose payment was already taken chooses a card refund or credit.': 'spec 13, refunds',
  'Cancelling the whole team costs x (x player whose payment was taken).': 'spec 13, team cancellation',
  'Cancelling the whole team costs x (x players whose payment was taken).': 'spec 13, team cancellation',
  'It is charged to your card when you confirm. If the charge doesn\'t go through, the booking is still cancelled.':
    'spec 13, team cancellation',
  'The x charge didn\'t go through. We\'ll try your card again until kickoff.': 'spec 13, collection',
  'Anything still unpaid then becomes a debt to Futty, and you can\'t book or join a game until it\'s paid.':
    'spec 13, debt',
  // Gipedo Pano and losers pay.
  'Gipedo Pano: the losing team pays for the pitch. Your card is held for x and nothing is taken now.':
    'spec 13, Gipedo Pano',
  'After the match the loser\'s hold is taken, a draw, a dispute or no result is split 50/50, and the winner\'s hold is released.':
    'spec 13, Gipedo Pano',
  'x v x. Both cards are held; the losing team pays the pitch.': 'spec 13, Gipedo Pano',
  'x offered to play. Waiting for their card to be held.': 'spec 13, Gipedo Pano',
  'Waiting for an opponent. Teams can take it on until x before kickoff.': 'spec 13, Gipedo Pano',
  'Waiting for an opponent. Teams can take it on until shortly before kickoff.': 'spec 13, Gipedo Pano',
  'The booking is cancelled and your hold is released. Nothing is taken.': 'spec 13, Gipedo Pano',
  'Kickoff is less than x away, so your team counts as the losing team: x is taken from your hold straight away and the other team\'s hold is released.':
    'spec 13, Gipedo Pano',
  'Kickoff is close, so your team counts as the losing team: x is taken from your hold straight away and the other team\'s hold is released.':
    'spec 13, Gipedo Pano',
  'x is taken from your hold and the rest is released.': 'spec 13, Gipedo Pano',
  'x is taken from your hold (x per player) and the rest is released.': 'spec 13, Gipedo Pano',
  'The booking is cancelled and the other team\'s hold is released.': 'spec 13, Gipedo Pano',
  'The other team keeps the booking and can look for a new opponent.': 'spec 13, Gipedo Pano',
  'Nobody has taken on this game. Play it as a normal booking or cancel it free.': 'spec 13, Gipedo Pano',
  'If you don’t choose by x before kickoff, it is cancelled free.': 'spec 13, Gipedo Pano',
  'Nothing is held on your card for this game, so nothing is taken. Your spot opens for someone else.':
    'spec 13, losers pay',
  'x is taken from your x hold: x is kept and x comes back as credit at x.': 'spec 13, losers pay',
  'x is taken from your x hold: x is kept and x comes back as credit.': 'spec 13, losers pay',
  'x is taken from your x hold to cancel your spot.': 'spec 13, losers pay',
  'x is taken from your x hold and nothing comes back, as it\'s x.': 'spec 13, losers pay',
  'You have no opponent, so the game is cancelled free: everyone\'s money is given back.': 'spec 13, losers pay',
  'It\'s x, so your team pays as the losing side: x is taken from your team\'s holds.': 'spec 13, losers pay',
  'The other team\'s holds are released and their game goes ahead.': 'spec 13, losers pay',
  'x is taken from each player\'s hold that\'s placed: x in all.': 'spec 13, losers pay',
  'The other team keeps the slot and looks for a new opponent.': 'spec 13, losers pay',
  // The no-opponent card, on Home and the booking: wording decided by Panos,
  // 2 December (the time is in the pill above it).
  'Nobody has taken on your game. If you don\'t choose by then, it\'s cancelled free.': 'spec 13, opposition',
  'Each player pays x from their hold and the rest is released.': 'spec 13, opposition',
  'Your x hold is taken as the whole pitch\'s payment. Nothing more to pay.': 'spec 13, opposition',
  'Your hold pays for the whole pitch. Nothing more to pay.': 'spec 13, opposition',
  // Switching 5 v 5 and 7 v 7.
  'Each player who has paid gets x back as credit at x. A payment that\'s still held gets it when it\'s taken.':
    'spec 13, switch',
  // P1a (decided 7 December): the same for a booking under the no-credit policy.
  'Each player who has paid gets x back: to their card, to the credit they paid with, or in cash from the venue. A payment that\'s still held gets it when it\'s taken.':
    'spec 13, switch (7 December policy)',
  'A player paying cash who hasn\'t paid yet pays x less at the venue instead.': 'spec 13, switch',
  'Each player who has paid, in the app or in cash at the venue, pays x more after the match, charged to their card with the top-ups.':
    'spec 13, switch',
  'A player paying cash who hasn\'t paid yet pays x more at the venue instead.': 'spec 13, switch',
  'Switching closes x before kickoff, so this booking can\'t be switched now.': 'spec 13, switch',
  'Kickoff is too close, so this booking can\'t be switched now.': 'spec 13, switch',
  'This booking has already been switched. A booking can only be switched once.': 'spec 13, switch',
  'More than 10 players have joined, so it can\'t go back to 5 v 5.': 'spec 13, switch',
  'Finish paying for the booking first, then you can switch it.': 'spec 13, switch',
  // Guarantee holds.
  'We hold x on your card for unpaid spots, taken x after the game.': 'spec 13, guarantee',
  'We hold x on your card for unpaid spots, taken after the game.': 'spec 13, guarantee',
  'If your team loses, it\'s taken; if you win, it\'s released; a draw or a dispute takes half.': 'spec 13, losers pay',
  'x before kickoff, we hold x on your card for each of your team\'s spots still without a hold.': 'spec 13, guarantee',
  'Before kickoff, we hold x on your card for each of your team\'s spots still without a hold.': 'spec 13, guarantee',
  // What a player owes.
  'Your guarantee card was declined. Update it so the hold can be retried. Your booking stays on.': 'spec 13, owed',
  'Cash for your spot wasn’t ticked as paid. You can pay it by card now.': 'spec 13, owed',
  'This spot isn’t paid in cash, so there’s nothing to pay by card here.': 'spec 13, owed',
  'This spot’s service fee isn’t paid yet. Pay your share first.': 'spec 13, owed',
  'Collection for this game has already run, so this can no longer be paid here.': 'spec 13, owed',
  'There’s no saved card on this booking to replace. Contact support.': 'spec 13, owed',
  'Card saved. Your guarantee is retried with it once Stripe confirms.': 'spec 13, owed',
  // A venue's money: refunds, Stripe's fees and payouts.
  'x back, by card refund or as credit at your venue, their choice.': 'spec 13, venue cancellation',
  // N4b-6a: the same line, now read from en.json (venueToday.quote.stripeFee), where {amount} is "x." not "x .".
  'Stripe\'s fees on these payments: x. This comes off your next payout.': 'spec 13, venue fees',
  'Futty sends your pitch money to your bank through Stripe. Setting up takes a few minutes: your business details and your bank account.':
    'spec 13, payouts',
  'Stripe still needs a few details before it can send you money. Your money waits here until then; nothing is lost.':
    'spec 13, payouts',
  'Stripe needs one more detail before it can send you money.': 'spec 13, payouts',
  'Stripe needs x more details before it can send you money.': 'spec 13, payouts',
  'Your Stripe account was disconnected from Futty, so no money can be sent. Contact Futty to connect it again.':
    'spec 13, payouts',
  'Each booking\'s money is sent to your Stripe account once it\'s final, after the match\'s collection, and once the players\' card payments have cleared in Stripe. Stripe then pays it into your bank.':
    'spec 13, payouts',
  'Your Stripe account is ready. Futty starts sending money once your venue is live with real payments.':
    'spec 13, payouts',
  'x of it is waiting for players\' card payments to clear in Stripe. It\'s sent as soon as they have.':
    'spec 13, payouts',
  'x goes in your next payout, once players\' card payments have cleared in Stripe.': 'spec 13, payouts',
  'You owe Futty x (for example Stripe\'s fee on a booking you cancelled). It comes off your next payout.':
    'spec 13, payouts',
  // P1c: the loading screen's cancel tip, in the words the prompt gives.
  "Plans changed? Cancel early. Within an hour of paying you get everything back. After that there's a small fee until the venue's cutoff, then no refund. Your booking shows the exact times.":
    'spec 13, venue cancellation policy',
  // The venue's photo rights (S5A): the words the venue agrees to.
  'These are our photos and Futty may show them in the app.': 'venue photo rights',
  // When a squad game survives a block: which games stay on is the rule.
  'This game was booked before that, so it’s still on and you can join.': 'blocks, squads',
  // N4c-3: server sentences now shown from a code, kept word for word (the
  // step: "today's English word for word"): delete-account's refusals and the
  // standings' tiebreak rules (get_competition_standings, get_tournament_standings).
  'You still have upcoming games. Cancel your bookings (or wait until they have been played) and then try again.':
    "server's existing sentence, word for word (N4c-3); shortening is Panos's call",
  'That Apple ID is not the one linked to your Futty account. Confirm with the Apple ID you sign in with.':
    "server's existing sentence, word for word (N4c-3); shortening is Panos's call",
  'Teams level on points: goal difference, then goals scored, then head-to-head points, then team name.':
    "server's existing sentence, word for word (N4c-3); shortening is Panos's call",
  "Teams level on points: goal difference, then goals scored, then head-to-head, then the organiser's draw.":
    "server's existing sentence, word for word (N4c-3); shortening is Panos's call",
  // N4c-1f: the venue staff notices' own sentences, kept word for word in the
  // push words.
  'x cancelled x at x (x). The slot is free again.':
    "server's existing sentence, word for word (N4c-1f); shortening is Panos's call",
  "x accepted x for x at x. x plays free; the team's amounts don't change.":
    "server's existing sentence, word for word (N4c-1f); shortening is Panos's call",
  "x for x at x. x plays free; the team's amounts don't change.":
    "server's existing sentence, word for word (N4c-1f); shortening is Panos's call",
  'A x credit purchase was refunded. It comes off your next payout.':
    "server's existing sentence, word for word (N4c-1f); shortening is Panos's call",
  "A x credit purchase was lost in a card dispute. x and Stripe's x fee come off your next payout.":
    "server's existing sentence, word for word (N4c-1f); shortening is Panos's call",
  'x switched x at x to 5 v 5 on x, so x is free to book.':
    "server's existing sentence, word for word (N4c-1f); shortening is Panos's call",
};

/** Lines Panos's recording or this pass shortened: none may come back. */
const GONE = [
  'Sign-up hasn’t opened yet. Check back here for dates and sign-up.',
  'This league hasn’t started yet. Check back here for sign-up.',
  'No friends yet. Add players later in Manage team.',
  'No messages yet. Say hello.',
  'No items yet. Add your first item.',
  'No pitches yet. Add your first pitch.',
  'No team at your level yet. Still looking.',
  'Switched to x v x . Every player has been told.',
  'Paid. Your game goes ahead on the whole pitch.',
  'Link sent to x . Open it on this phone.',
  'Voting open until x . Players who played vote.',
  'Valid until midnight on match day. One use only.',
  'Invites sent. The first captain to accept plays you.',
];

const sentences = (text: string) =>
  text
    .replace(/\b(e\.g|i\.e|vs)\./gi, '$1')
    .split(/(?<=[.!?])\s+(?=[A-Z‘“"])/)
    .filter((s) => /[\p{L}\p{N}]/u.test(s)).length;

/** An empty state, or a "nothing here yet" line: one sentence, beside its one button. */
const isEmptyLine = (f: Found) =>
  (f.element === 'EmptyState' && f.prop === 'message') ||
  /^empty/i.test(f.prop) ||
  /^No [a-z]+ yet\b|\bhasn’t (opened|started) yet\b/.test(f.text);

describe('no long sentences', () => {
  it('reads app/, components/ and lib/, without the pages where explanations live', () => {
    expect(SOURCES).toEqual(
      expect.arrayContaining([
        'app/(tabs)/leagues/coming-soon.tsx',
        'components/community/new-team-sheet.tsx',
        'components/venue/menu-view.tsx',
        'lib/venue-today.ts',
      ]),
    );
    expect(SOURCES).not.toContain('app/account/help.tsx');
    expect(SOURCES).not.toContain('lib/terms.ts');
    expect(ALL.length).toBeGreaterThan(2000);
  });

  it('reads the English words file too (N4), without Help', () => {
    expect(I18N.map((f) => f.text)).toEqual(expect.arrayContaining(['Show phone on profile', 'Lock with x']));
    expect(I18N.some((f) => f.where.includes(' help.'))).toBe(false);
  });

  it('skips only VoiceOver keys (…Hint, …Label): a long on-screen key is still checked', () => {
    expect(isVoiceOverKey('games.hub.watchHint')).toBe(true);
    expect(isVoiceOverKey('games.totw.playerOfTheWeekLabel')).toBe(true);
    expect(isVoiceOverKey('games.hub.watchTitle')).toBe(false);
    expect(isVoiceOverKey('ui.label')).toBe(false);
    const long = 'One two three four five six seven eight nine ten eleven';
    const read = i18nWords({ games: { line: long, lineHint: long } });
    expect(read.map((f) => f.where)).toEqual(['lib/i18n/en.json games.line']);
    expect(read.filter((f) => wordCount(f.text) > 10)).toHaveLength(1);
  });

  it('skips only account.docs.* in Account (N4b-1b): a long account.* line elsewhere is still checked', () => {
    expect(isExplanationKey('account.docs.howItWorks.bookBody')).toBe(true);
    expect(isExplanationKey('account.menu.logOut')).toBe(false);
    expect(isExplanationKey('account.documents')).toBe(false);
    const long = 'One two three four five six seven eight nine ten eleven';
    const read = i18nWords({ account: { docs: { line: long }, menu: { line: long } } });
    expect(read.map((f) => f.where)).toEqual(['lib/i18n/en.json account.menu.line']);
    expect(read.filter((f) => wordCount(f.text) > 10)).toHaveLength(1);
    expect(I18N.some((f) => f.where.includes(' account.docs.'))).toBe(false);
    expect(I18N.some((f) => f.where.includes(' account.menu.'))).toBe(true);
  });

  it('counts sentences', () => {
    expect(sentences('No friends yet. Add players later in Manage team.')).toBe(2);
    expect(sentences('No friends yet.')).toBe(1);
    expect(sentences('Pay €6.80 now.')).toBe(1);
  });

  it('every line on screen is at most 10 words', () => {
    const long = ALL.filter((f) => wordCount(f.text) > 10 && !(f.text in KEPT) && !SHARED.has(f.text)).map(
      (f) => `${f.where}: ${f.text}`,
    );
    expect(long).toEqual([]);
  });

  it('every empty state and "not yet" line is one sentence', () => {
    const bad = ALL.filter(isEmptyLine)
      .filter((f) => sentences(f.text) > 1)
      .map((f) => `${f.where}: ${f.text}`);
    expect(bad).toEqual([]);
  });

  it.each(GONE)('"%s" never comes back', (line) => {
    expect(ALL.filter((f) => f.text === line).map((f) => f.where)).toEqual([]);
  });

  it('every kept line is still in the app, so the list never goes stale', () => {
    const texts = new Set(ALL.map((f) => f.text));
    expect(Object.keys(KEPT).filter((line) => !texts.has(line))).toEqual([]);
  });
});
