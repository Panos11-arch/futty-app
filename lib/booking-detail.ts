// The booking detail screen (P5b; spec 15 section 5 "Booking detail", spec
// 13 "Booking screens" and "Cancellations and refunds"). Everything shown
// comes from booking_detail, cancellation_terms and cancellation_quote: this
// file only picks the server's fields and puts them into words. It never
// adds, divides or works out an amount; the only arithmetic is the time left
// until the server's cutoff.
import type { Status } from '@/components/ui/status-pill';
import {
  getCancellationMoments,
  getCancellationQuote,
  type CancellationLine,
  type CancellationMoments,
  type CancellationQuote,
  type CancelResult,
  type CancelScope,
} from '@/lib/booking-actions';
import { describeBookingErrorMessage } from '@/lib/booking-errors';
import { rosterWordsForGipedo } from '@/lib/booking-gipedo';
import {
  rosterName,
  slotLabel,
  type BookingDetail,
  type RosterEntry,
  type RosterState,
  type VenuePlayerEntry,
} from '@/lib/booking-search';
import {
  addBookingToCalendar,
  syncBookingInCalendar,
  type AddToCalendarResult,
  type CalendarBooking,
} from '@/lib/calendar';
import { durationWords } from '@/lib/cancel-moments';
import { t } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { hoursText, ruleText } from '@/lib/rules';
import { supabase } from '@/lib/supabase';
import type { CancellationTerms } from '@/lib/venue-page';

/** A booking's detail, with the cancellation numbers the countdown uses,
 *  and whether its venue is taking new players (P7): the server's
 *  venues.is_live, which a player in the booking may read. False when the
 *  venue isn't live (the server refuses invites and joins there); null
 *  when it couldn't be read (the screen then leaves invites as they are,
 *  and the server still decides). */
export type BookingDetailData = BookingDetail & {
  cancellation: CancellationTerms;
  venueTakingPlayers: boolean | null;
  /** P1b: the caller's three cancellation moments (booking_cancellation_moments)
   *  when the "Cancelling" card applies (momentsApply). Null or absent
   *  otherwise, or when the server couldn't say. */
  moments?: CancellationMoments | null;
  /** P1b: what cancelling their spot gives back now (cancellation_quote,
   *  my_spot), for the cancel button's words. Null when it can't be had. */
  cancelPreview?: CancellationQuote | null;
};

export const VENUE_NOT_TAKING_PLAYERS = "This venue isn't taking new players on Futty right now.";

export async function fetchBookingDetail(bookingId: string): Promise<BookingDetailData> {
  const [detail, terms] = await Promise.all([
    supabase.rpc('booking_detail', { p_booking_id: bookingId }),
    supabase.rpc('cancellation_terms'),
  ]);
  const error = detail.error ?? terms.error;
  if (error) throw new Error(describeBookingErrorMessage(error.message));
  const data = detail.data as BookingDetail;
  const wantsMoments = momentsApply(data);
  const [venue, moments, preview] = await Promise.all([
    supabase.from('venues').select('is_live').eq('id', data.venue.id).maybeSingle(),
    wantsMoments ? getCancellationMoments(bookingId) : null,
    wantsMoments && cancelOptions(data).mySpot ? getCancellationQuote(bookingId, 'my_spot') : null,
  ]);
  const live = (venue.data as { is_live?: unknown } | null)?.is_live;
  return {
    ...data,
    cancellation: bookingTerms(terms.data as CancellationTerms, data.booking),
    venueTakingPlayers: typeof live === 'boolean' ? live : null,
    // Extras: without them the screen shows what it showed before.
    moments: moments && !moments.error && moments.data ? (moments.data as CancellationMoments) : null,
    cancelPreview: preview && !preview.error && preview.data ? (preview.data as CancellationQuote) : null,
  };
}

/** P1b: the booking's "Cancelling" card applies: a booking under the 7
 *  December policy, not cancelled, that the caller paid into by card or
 *  credit. Not for cash (the venue hands cash back), a Gipedo Pano hold
 *  (they pull out) or Losers pay (its own ways out). */
export function momentsApply(detail: BookingDetail): boolean {
  const { booking, me } = detail;
  return (
    booking.no_credit_refunds === true &&
    booking.status !== 'cancelled' &&
    me !== null &&
    PAID_STATUSES.has(me.status) &&
    me.payment_method !== 'cash' &&
    !detail.gipedo?.my_side &&
    detail.v2?.losers_pay !== true
  );
}

/** P1a: a booking keeps the cancellation rules it was made with: its own
 *  cutoff, fee and policy over today's terms (the free minutes are today's). */
export function bookingTerms(terms: CancellationTerms, booking: BookingDetail['booking']): CancellationTerms {
  return {
    ...terms,
    ...(booking.refund_cutoff_hours !== undefined ? { refund_cutoff_hours: booking.refund_cutoff_hours } : {}),
    ...(booking.cancel_fee_cents !== undefined ? { fee_cents: booking.cancel_fee_cents } : {}),
    ...(booking.no_credit_refunds !== undefined ? { no_credit_refunds: booking.no_credit_refunds } : {}),
  };
}

// ---- Roster -------------------------------------------------------------

const STATES: Record<RosterState, { pill: Status; words: string }> = {
  in_app: { pill: 'paid', words: 'Paid in the app' },
  cash: { pill: 'cash', words: 'Pays cash at the venue' },
  cash_paid: { pill: 'paid', words: 'Paid in cash at the venue' },
  unpaid: { pill: 'unpaid', words: 'Not paid yet' },
  covered: { pill: 'paid', words: 'The booker paid for this spot' },
  held: { pill: 'held', words: 'Card held for Gipedo Pano' },
};

export type RosterRow = { title: string; subtitle: string; pill: Status; amount: string | null };

/** A roster row. Amounts only for the booker, or on the caller's own row
 *  (spec 13): the server already leaves the others out, and this checks
 *  again so a mistake there can't show them. */
export function rosterRow(entry: RosterEntry, callerIsBooker: boolean, gipedo = false): RosterRow {
  const state = STATES[entry.state];
  const words = (gipedo ? rosterWordsForGipedo(entry.state) : null) ?? state.words;
  const mayShow = callerIsBooker || entry.is_me;
  let amount: string | null = null;
  if (mayShow && entry.state !== 'covered' && entry.amount_cents !== null) {
    amount = formatEuros(entry.amount_cents);
    if (entry.cash_cents) amount += ` + ${formatEuros(entry.cash_cents)} cash`;
  }
  return {
    title: rosterName(entry),
    subtitle: entry.is_booker ? `Booker · ${words}` : words,
    pill: state.pill,
    amount,
  };
}

// ---- Players the venue offers (P6e) -------------------------------------
// Spec 13 "Venue-offered players": the booker accepts or declines; an
// accepted venue player takes a spot and plays free, so he has no amount.

/** The offers the booker can still answer. */
export function openVenueOffers(detail: BookingDetail): VenuePlayerEntry[] {
  return (detail.venue_players ?? []).filter((p) => p.state === 'offered' && p.can_answer && p.id);
}

/** Venue players in the game. */
export function acceptedVenuePlayers(detail: BookingDetail): VenuePlayerEntry[] {
  return (detail.venue_players ?? []).filter((p) => p.state === 'accepted');
}

/** Spots taken: the players in the roster and the accepted venue players. */
export function spotsTaken(detail: BookingDetail): number {
  return detail.roster.length + acceptedVenuePlayers(detail).length;
}

/** The booker accepts or declines; null when done, or the refusal in words. */
export async function answerVenuePlayer(offerId: string, accept: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('answer_venue_player', { p_offer_id: offerId, p_accept: accept });
  return error ? describeVenuePlayerAnswerError(error.message) : null;
}

/** The booker removes an accepted venue player; null when done. */
export async function removeVenuePlayer(offerId: string): Promise<string | null> {
  const { error } = await supabase.rpc('remove_venue_player', { p_offer_id: offerId });
  return error ? describeVenuePlayerAnswerError(error.message) : null;
}

/** answer_venue_player's and remove_venue_player's refusals. */
export function describeVenuePlayerAnswerError(code: string): string {
  switch (code) {
    case 'no_empty_spot':
      return 'Every spot is taken; no room for a venue player.';
    case 'offer_closed':
      return 'Kickoff has passed, so this offer has closed.';
    case 'offer_not_open':
      return 'This offer was already answered, or the venue withdrew it.';
    case 'offer_not_found':
      return 'This offer is no longer there.';
    case 'booking_started':
      return 'This game has already started.';
    case 'booking_cancelled':
      return 'This booking was cancelled.';
    default:
      return describeBookingErrorMessage(code);
  }
}

// ---- The cancellation countdown ----------------------------------------

/** The server's cutoff has been reached: time to ask it for the next one. */
export function cutoffPassed(next: BookingDetail['next_cutoff'], now: Date): boolean {
  return next !== null && Date.parse(next.at) <= now.getTime();
}

/** Share statuses whose money is held or taken: only these have anything to
 *  lose by cancelling later (pending is unpaid, covered was paid by the booker). */
const PAID_STATUSES = new Set(['authorized', 'paid']);

/** The countdown to the caller's next cancellation cutoff (spec 13,
 *  "Cancellations and refunds"), shown only to a player who has paid.
 *  Null when there's nothing to show, or once the cutoff has passed (the
 *  screen reloads for the next one).
 *    - in the free hour: everything back;
 *    - after it, until refunds stop: credit at the venue (a booking under
 *      the 7 December policy: a card refund), minus the cancellation fee
 *      (for each player when the booker paid for everyone);
 *      a cash player has only the service fee at stake, which is kept either
 *      way, so there's no countdown;
 *    - once refunds have stopped: nothing back. */
export function countdownLabel(detail: BookingDetailData, now: Date): string | null {
  const { me, next_cutoff: next, venue } = detail;
  if (!me || !PAID_STATUSES.has(me.status)) return null;
  // A Gipedo Pano captain's hold isn't refunded by cancelling: they pull out.
  if (detail.gipedo?.my_side) return null;
  if (next === null) return t('cancel.countdown.nothing');
  const left = Date.parse(next.at) - now.getTime();
  if (left <= 0) return null;
  const time = durationWords(left);
  // free_until is set while the free hour runs, even when it lasts until
  // refunds stop (the server then reports refunds_stop as the next cutoff).
  if (next.kind === 'free_hour_ends' || me.free_until !== null) return t('cancel.countdown.freeEndsIn', { time });
  if (me.payment_method === 'cash') return null;
  const fee = formatEuros(detail.cancellation.fee_cents);
  const payAll = detail.is_booker && detail.booking.payment_mode === 'pay_all';
  // Paid with credit only: a credit-paid share's free hour runs from when the
  // card was saved, which booking_detail doesn't say, so "up to".
  if (!payAll && me.amount_cents === 0) return t('cancel.countdown.creditOnly', { time, venue: venue.name, fee });
  if (detail.cancellation.no_credit_refunds) {
    return t(payAll ? 'cancel.countdown.cardPayAll' : 'cancel.countdown.card', { time, fee });
  }
  return t(payAll ? 'cancel.countdown.creditPayAll' : 'cancel.countdown.credit', { time, venue: venue.name, fee });
}

/** P1b: the line under "Cancel my spot" says what cancelling the caller's
 *  spot gives back now, from the server's own line in the my_spot quote.
 *  The button itself stays short so it fits at 200% text. Null (no line)
 *  when there's no quote, or nothing was paid. */
export function cancelMySpotBack(preview: CancellationQuote | null | undefined): string | null {
  const own = preview?.lines.find((l) => l.share_id !== null);
  if (!own) return null;
  switch (own.action) {
    case 'release':
      return own.refund_cents > 0 ? t('cancel.cardBack', { amount: formatEuros(own.refund_cents) }) : null;
    case 'keep_and_refund': {
      const card = own.refund_cents;
      const credit = own.credit_cents;
      const cash = own.cash_back_cents ?? 0;
      if (card > 0 && credit > 0) return t('cancel.mySpot.both', { card: formatEuros(card), credit: formatEuros(credit) });
      if (card > 0) return t('cancel.cardBack', { amount: formatEuros(card) });
      if (credit > 0) return t('cancel.creditBack', { amount: formatEuros(credit) });
      if (cash > 0) return t('cancel.mySpot.cash', { amount: formatEuros(cash) });
      return t('cancel.mySpot.nothing');
    }
    case 'keep':
      return t('cancel.mySpot.nothing');
    default:
      return null;
  }
}

// ---- Paying a pending booking ------------------------------------------

/** "19:15", in Cyprus. */
export function cyprusTimeLabel(iso: string): string {
  return formatDate(new Date(iso), { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Nicosia' });
}

/** The booker's deadline on a booking still waiting for payment (spec 13,
 *  "When money is held and taken" step 5), from the server's window. */
export function paymentDeadlineLabel(detail: BookingDetail): string | null {
  const ends = detail.booking.payment_window_ends_at;
  if (!detail.is_booker || detail.booking.status !== 'pending_payment' || !ends) return null;
  return `Pay by ${cyprusTimeLabel(ends)} or the booking is released.`;
}

// ---- What cancelling does ----------------------------------------------

/** Money that comes back from a release: what the server's line says it is. */
function releaseWords(own: CancellationLine, venueName: string): string {
  const back = `You get ${formatEuros(own.refund_cents)} back`;
  const cardHold = own.paid_cents > 0 && own.stripe_intent_id !== null;
  const credit = own.credit_used_cents > 0;
  if (cardHold && credit) {
    return `${back}: the hold on your card is released and ${formatEuros(own.credit_used_cents)} goes back to your credit at ${venueName}.`;
  }
  if (cardHold) return `${back}. The hold on your card is released.`;
  if (credit) return `${back}. It goes back to your credit at ${venueName}.`;
  return `${back}.`;
}

/** P1a: where money goes back under the 7 December policy: the card, the
 *  credit that paid, and ticked cash the venue hands back. */
function backWords(card: number, credit: number, cash: number, venueName: string): string {
  const parts: string[] = [];
  if (card > 0) parts.push(t('cancel.quote.toCard', { amount: formatEuros(card) }));
  if (credit > 0) parts.push(t('cancel.quote.toCredit', { amount: formatEuros(credit), venue: venueName }));
  if (cash > 0) parts.push(t('cancel.quote.cashHandBack', { amount: formatEuros(cash), venue: venueName }));
  return parts.length > 0 ? `${parts.join(t('cancel.quote.and'))}.` : '';
}

function ownLineWords(own: CancellationLine, venueName: string): string {
  switch (own.action) {
    case 'keep_and_refund':
      return [t('cancel.quote.kept', { amount: formatEuros(own.kept_cents + (own.cash_kept_cents ?? 0)) }),
        backWords(own.refund_cents, own.credit_cents, own.cash_back_cents ?? 0, venueName)].filter(Boolean).join(' ');
    case 'refund':
      return t('cancel.quote.allBack', {
        amount: formatEuros(own.paid_cents + own.credit_used_cents + (own.cash_back_cents ?? 0)),
        where: backWords(own.paid_cents, own.credit_used_cents, own.cash_back_cents ?? 0, venueName),
      });
    case 'release':
      return own.value_cents > 0 ? releaseWords(own, venueName) : "You haven't paid for this spot, so nothing is charged.";
    case 'keep_and_credit':
      return `${formatEuros(own.kept_cents)} is kept. ${formatEuros(own.credit_cents)} becomes credit at ${venueName}.`;
    case 'keep':
      return `Nothing comes back. ${formatEuros(own.kept_cents)} is kept.`;
    case 'refund_choice':
      return `You get ${formatEuros(own.refund_cents)} back, by card refund or as credit at ${venueName}.`;
    default:
      return "You haven't paid for this spot, so nothing is charged.";
  }
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** The quote in plain words, line by line, with the server's amounts. */
export function describeQuote(quote: CancellationQuote, venueName: string): string[] {
  const shares = quote.lines.filter((l) => l.share_id !== null);
  // my_spot: only the caller's line. whole_team: the caller is the booker.
  const own = quote.scope === 'my_spot' ? shares[0] : shares.find((l) => l.is_booker);
  const others = quote.scope === 'my_spot' ? [] : shares.filter((l) => l !== own);

  const words = [
    quote.cancels_booking
      ? 'The booking is cancelled and the pitch is released.'
      : 'Your spot opens up and the other players are told.',
  ];
  if (own) words.push(ownLineWords(own, venueName));

  const back = others.filter((l) => (l.action === 'release' || l.action === 'refund_choice' || l.action === 'refund')
    && l.refund_cents > 0);
  if (back.length > 0) {
    let sentence = `${plural(back.length, 'other player gets', 'other players get')} their money back in full.`;
    if (back.some((l) => l.action === 'refund_choice')) {
      sentence += ruleText(
        (r) => ` A player whose payment was already taken chooses a card refund or credit within ${hoursText(r.refund_choice_hours)}.`,
        ' A player whose payment was already taken chooses a card refund or credit.',
      );
    }
    words.push(sentence);
  }
  const kept = others.filter((l) => l.action === 'keep' || l.action === 'keep_and_credit');
  if (kept.length > 0) words.push(`${plural(kept.length, 'other player gets', 'other players get')} nothing back.`);

  // Before the hold is placed the guarantee is only a saved card: nothing to say.
  if (quote.guarantee_hold_cents) words.push(guaranteeWords(quote.guarantee_hold_cents));
  else if (quote.guarantee_hold_placed && quote.lines.some((l) => l.guarantee_id !== null && l.action === 'release')) {
    words.push('Your guarantee hold is released.');
  }
  if (quote.booker_fee) {
    const { amount_cents: amount, players } = quote.booker_fee;
    words.push(
      `Cancelling the whole team costs ${formatEuros(amount)} (${plural(players, 'player', 'players')} whose payment was taken). ` +
        "It is charged to your card when you confirm. If the charge doesn't go through, the booking is still cancelled.",
    );
  }
  return words;
}

/** "Your €60.00 guarantee hold is released." (QA 24 November, T5). */
function guaranteeWords(cents: number): string {
  return `Your ${formatEuros(cents)} guarantee hold is released.`;
}

/** my_cancellation_outcome: the caller's own lines of the cancellation that
 *  ended the booking, and the guarantee hold it released (QA 24 November, T4). */
export type CancellationOutcome = {
  scope: CancelScope;
  lines: CancellationLine[];
  guarantee_cents: number;
};

/** The caller's outcome, or null (not cancelled, no money in it, or the
 *  server couldn't say: then the screen says nothing rather than guess). */
export async function fetchCancellationOutcome(bookingId: string): Promise<CancellationOutcome | null> {
  const { data, error } = await supabase.rpc('my_cancellation_outcome', { p_booking_id: bookingId });
  if (error || !data) return null;
  return data as CancellationOutcome;
}

/** What happened to the caller's money, in the cancel sheet's own words,
 *  with the server's amounts. */
export function describeOutcome(outcome: CancellationOutcome | null, venueName: string): string[] {
  if (!outcome) return [];
  const words = outcome.lines.map((l) => ownLineWords(l, venueName));
  if (outcome.guarantee_cents > 0) words.push(guaranteeWords(outcome.guarantee_cents));
  return words;
}

/** What the screen says once the cancellation went through. A failed
 *  whole-team charge (spec 13, decided 10 November): retried until the
 *  original kickoff, then whatever is unpaid is a debt to Futty, which
 *  blocks booking everywhere until it's paid. */
export function cancelledMessage(scope: CancelScope, result: CancelResult): string {
  const done = scope === 'my_spot' ? 'Your spot is cancelled.' : 'The booking is cancelled.';
  const fee = result.fee;
  if (!fee) return done;
  const amount = formatEuros(fee.amountCents);
  if (fee.status === 'paid') return `${done} ${amount} was charged to your card.`;
  if (fee.status === 'processing') return `${done} The ${amount} charge is being processed.`;
  return (
    `${done} The ${amount} charge didn't go through. We'll try your card again until kickoff. ` +
    "Anything still unpaid then becomes a debt to Futty, and you can't book or join a game until it's paid."
  );
}

const BOOKING_CANCELLED = 'The booking is cancelled.';

/** QA 27 November (Panos): the notice as it reads under the cancelled
 *  booking's "This booking was cancelled." title, without saying it twice.
 *  Drops the leading "The booking is cancelled." and keeps everything after
 *  it word for word (the charge sentences). "Your spot is cancelled." isn't
 *  a repeat, so it stays. Null when nothing is left. */
export function noticeUnderCancelledTitle(notice: string | null | undefined): string | null {
  if (!notice) return null;
  const rest = notice.startsWith(BOOKING_CANCELLED) ? notice.slice(BOOKING_CANCELLED.length).trim() : notice;
  return rest === '' ? null : rest;
}

// ---- Cancelling: quote first, confirm second ---------------------------

export type DetailCancelScope = 'my_spot' | 'whole_team';

/** Which cancel buttons to show. can_cancel is the booker's view; on a half
 *  pitch each captain is the booker of his own half (spec 13,
 *  "Cancellations (Booking v2)"), so a captain of a side still in the game
 *  (the server's captain_of) can cancel his side. A captain whose side paid
 *  for everyone can't leave just his spot (the server says use_whole_team). */
export function cancelOptions(detail: BookingDetail): { mySpot: boolean; wholeTeam: boolean } {
  const legacy = detail.booking.payment_mode === null;
  const v2 = detail.v2 ?? null;
  const mySide = v2?.kind === 'half' && v2.captain_of ? (v2.sides.find((s) => s.side === v2.captain_of) ?? null) : null;
  return {
    mySpot: detail.can_cancel.my_spot && !legacy && mySide?.payment_mode !== 'pay_all',
    wholeTeam: detail.can_cancel.whole_team || mySide !== null,
  };
}

export type QuoteResult = { quote: CancellationQuote } | { error: string };
export type ConfirmResult =
  | { status: 'cancelled'; notice?: string }
  | { status: 'changed'; quote: CancellationQuote }
  | { status: 'error'; message: string };

export type CancelDeps = {
  /** cancel-booking. */
  cancel: (
    bookingId: string,
    confirmed?: { scope: CancelScope; quote: string },
  ) => Promise<{ data: CancelResult | null; error: unknown }>;
  /** cancellation_quote, put into a QuoteResult. */
  quote: (scope: DetailCancelScope) => Promise<QuoteResult>;
  /** The error code an Edge Function sent back. */
  errorCode: (error: unknown) => Promise<string>;
  /** Stripe's 3-D Secure step. */
  handleNextAction: (clientSecret: string) => Promise<{ error?: unknown }>;
  removeFromCalendar: (bookingId: string) => Promise<unknown>;
};

/** The booker's whole-team charge may need 3-D Secure; the booking is
 *  cancelled either way (spec 13). */
async function finishFee(result: CancelResult, handleNextAction: CancelDeps['handleNextAction']): Promise<CancelResult> {
  const fee = result.fee;
  if (fee?.status !== 'requires_action' || !fee.clientSecret) return result;
  const { error } = await handleNextAction(fee.clientSecret);
  return { ...result, fee: { ...fee, status: error ? 'failed' : 'processing' } };
}

/** The second tap: cancels exactly the quote shown (null for a booking made
 *  before P4a). If what would happen has changed, the new quote comes back
 *  to be shown and confirmed again. */
export async function confirmCancellation(
  bookingId: string,
  { scope, quote }: { scope: DetailCancelScope; quote: string | null },
  deps: CancelDeps,
): Promise<ConfirmResult> {
  const { data, error } = await deps.cancel(bookingId, quote ? { scope, quote } : undefined);
  if (error || !data) {
    const code = error ? await deps.errorCode(error) : 'Something went wrong.';
    if (code === 'quote_changed') {
      const again = await deps.quote(scope);
      return 'quote' in again ? { status: 'changed', quote: again.quote } : { status: 'error', message: again.error };
    }
    return { status: 'error', message: describeBookingErrorMessage(code) };
  }
  const result = await finishFee(data, deps.handleNextAction);
  // Left the game: take it off the calendar. A cancelled booking is removed
  // by the sync after the screen reloads.
  if (scope === 'my_spot') {
    try {
      await deps.removeFromCalendar(bookingId);
    } catch {
      // The calendar is a convenience; the cancellation stands.
    }
  }
  return { status: 'cancelled', notice: cancelledMessage(scope, result) };
}

// ---- Calendar and share ------------------------------------------------

/** What lib/calendar needs, all from booking_detail. booking_detail has no
 *  pitch name, so there is none. */
export function calendarBookingFrom(detail: BookingDetail): CalendarBooking {
  const { booking, venue } = detail;
  return {
    id: booking.id,
    status: booking.status,
    venueName: venue.name,
    venueAddress: venue.address,
    pitch: null,
    format: booking.format,
    bookingDay: booking.booking_day,
    startTime: booking.start_time,
    endTime: booking.end_time,
    players: detail.roster.map((r) => r.name ?? r.username ?? 'Player'),
  };
}

/** The Add to calendar button: the only call that may ask for permission. */
export function addDetailToCalendar(detail: BookingDetail) {
  return addBookingToCalendar(calendarBookingFrom(detail));
}

/** On every load: updates the event, or removes it once cancelled. */
export function syncDetailInCalendar(detail: BookingDetail) {
  return syncBookingInCalendar(calendarBookingFrom(detail));
}

const CALENDAR_MESSAGES: Record<AddToCalendarResult, string> = {
  added: 'Added to your calendar.',
  updated: 'Your calendar event is up to date.',
  permission_denied: 'Allow calendar access in Settings to add this game.',
  no_calendar: 'No calendar on this phone can take new events.',
  booking_cancelled: 'This booking is cancelled.',
  unavailable: "Add to calendar isn't available on this device.",
};

export function calendarMessage(result: AddToCalendarResult): string {
  return CALENDAR_MESSAGES[result];
}

/** Text-only share: the venue, day, time and address. No link. */
export function shareText(detail: BookingDetail): string {
  const { booking, venue } = detail;
  const where = [venue.address, venue.city].filter(Boolean).join(', ');
  const when = slotLabel(booking.booking_day, booking.start_time, booking.end_time);
  return `Football at ${venue.name}, ${when}.${where ? ` ${where}` : ''}`;
}
