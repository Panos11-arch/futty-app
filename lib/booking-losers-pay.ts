// Leaving or pulling out of a Losers pay game (spec 13 "Losers pay (Gipedo
// Pano in Booking v2)", "Pulling out", decided 23 and 24 November). What it
// takes is the server's (losers_pay_leave_quote, losers_pay_pull_out_quote);
// the app sends only the booking id and shows the amounts it gets back.
import { describeBookingErrorMessage } from '@/lib/booking-errors';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { hoursWords } from '@/lib/rules';
import { supabase } from '@/lib/supabase';

export type LosersPayAction = 'leave' | 'pull_out';

/** losers_pay_leave_quote: a player (not a captain) leaving. */
export type LeaveQuote = {
  booking_id: string;
  /** False when nothing is held for him (his side paid for everyone, or he never held). */
  held: boolean;
  /** His normal share's window, as today: free, then €1 kept, then nothing back. */
  window: 'free' | 'middle' | 'late' | null;
  held_cents: number;
  capture_cents: number;
  credit_cents: number;
  released_cents: number;
  venue_name?: string | null;
  /** P1a: the booking's own cutoff, and the 7 December policy (no credit:
   *  only the fee is taken in the middle window, the rest is released). */
  refund_cutoff_hours?: number;
  no_credit_refunds?: boolean;
};

/** losers_pay_pull_out_quote: a captain pulling his side out. */
export type PullOutQuote = {
  booking_id: string;
  /** fee: €1 per player; lost: as the losing side; alone: €1 per player and
   *  the booking cancelled; cancel_free: no opponent once the 24-hour choice is open. */
  kind: 'fee' | 'lost' | 'alone' | 'cancel_free';
  side: 'a' | 'b';
  payment_mode: 'pay_all' | 'each_pays_responsible';
  players: number;
  fee_per_player_cents: number;
  held_cents: number;
  capture_cents: number;
  released_cents: number;
  cancels_booking: boolean;
  cutoff_at: string;
};

export type LosersPayQuote = LeaveQuote | PullOutQuote;

function words(message: string | undefined): string {
  return describeBookingErrorMessage(message ?? t('ui.errors.generic'));
}

export async function fetchLeaveQuote(bookingId: string): Promise<LeaveQuote> {
  const { data, error } = await supabase.rpc('losers_pay_leave_quote', { p_booking_id: bookingId });
  if (error || !data) throw new Error(words(error?.message));
  return data as LeaveQuote;
}

export async function fetchPullOutQuote(bookingId: string): Promise<PullOutQuote> {
  const { data, error } = await supabase.rpc('losers_pay_pull_out_quote', { p_booking_id: bookingId });
  if (error || !data) throw new Error(words(error?.message));
  return data as PullOutQuote;
}

export function fetchQuote(action: LosersPayAction, bookingId: string): Promise<LosersPayQuote> {
  return action === 'leave' ? fetchLeaveQuote(bookingId) : fetchPullOutQuote(bookingId);
}

/** Leaves or pulls out. Error words, or null once done. */
export async function confirmLosersPay(action: LosersPayAction, bookingId: string): Promise<string | null> {
  const fn = action === 'leave' ? 'losers_pay_leave' : 'losers_pay_pull_out';
  const { error } = await supabase.rpc(fn, { p_booking_id: bookingId });
  return error ? words(error.message) : null;
}

/** The money a quote moves: if it changed since it was shown, the player checks again. */
export function sameMoney(a: LosersPayQuote, b: LosersPayQuote): boolean {
  const kind = (q: LosersPayQuote) => ('kind' in q ? q.kind : q.window);
  return a.capture_cents === b.capture_cents && a.released_cents === b.released_cents && kind(a) === kind(b);
}

// ---- Words ----------------------------------------------------------------

export function actionTitle(action: LosersPayAction): string {
  return action === 'leave' ? t('booking.detail.leaveGame') : t('booking.losersPay.pullTitle');
}

export function confirmLabel(action: LosersPayAction, quote: LosersPayQuote | null): string {
  if (action === 'leave') return t('booking.losersPay.confirmLeave');
  return quote && 'kind' in quote && quote.kind === 'cancel_free'
    ? t('booking.losersPay.confirmCancelFree')
    : t('booking.losersPay.confirmPullOut');
}

export function keepLabel(action: LosersPayAction): string {
  return action === 'leave' ? t('booking.detail.keepSpot') : t('booking.losersPay.keepTeam');
}

/** P1a: Losers pay follows the booking's own cutoff (6, 12 or 24 hours), so
 *  the hours come from the server's quote. Without them (the pull-out quote
 *  sends none) the words say no hours, never app_rules' 6. */
const cutoffWords = (hours?: number) =>
  hours !== undefined ? t('booking.losersPay.lessThan', { hours: hoursWords(hours) }) : t('booking.losersPay.thisClose');

/** What leaving does to his money, line by line. */
export function leaveLines(q: LeaveQuote): string[] {
  if (!q.held) return [t('booking.losersPay.nothingHeld')];
  const held = formatEuros(q.held_cents);
  const other = t('booking.losersPay.otherReleased', { amount: formatEuros(q.released_cents) });
  if (q.window === 'free' || q.capture_cents === 0) return [t('booking.losersPay.releasedFull', { held })];
  const taken = formatEuros(q.capture_cents);
  if (q.credit_cents > 0) {
    const values = { taken, held, kept: formatEuros(q.capture_cents - q.credit_cents), credit: formatEuros(q.credit_cents) };
    return [
      q.venue_name
        ? t('booking.losersPay.takenCreditAt', { ...values, venue: q.venue_name })
        : t('booking.losersPay.takenCredit', values),
      other,
    ];
  }
  if (q.window === 'middle' && q.no_credit_refunds) {
    return [t('booking.losersPay.takenToCancel', { taken, held }), other];
  }
  return [t('booking.losersPay.takenNothing', { taken, held, when: cutoffWords(q.refund_cutoff_hours) }), other];
}

/** What pulling the side out does, line by line. */
export function pullOutLines(q: PullOutQuote): string[] {
  const taken = formatEuros(q.capture_cents);
  const released = formatEuros(q.released_cents);
  if (q.kind === 'cancel_free') {
    return [t('booking.losersPay.cancelFree')];
  }
  if (q.kind === 'lost') {
    return [t('booking.losersPay.lost', { when: cutoffWords(), taken }), t('booking.losersPay.lostOther')];
  }
  const fee = formatEuros(q.fee_per_player_cents);
  const lines = [
    q.payment_mode === 'pay_all'
      ? tCount('booking.losersPay.feeAll', q.players, { taken, fee })
      : t('booking.losersPay.feeEach', { fee, taken }),
    t('booking.losersPay.rest', { amount: released }),
  ];
  lines.push(q.cancels_booking ? t('booking.losersPay.gameCancelled') : t('booking.losersPay.otherKeeps'));
  return lines;
}

export function quoteLines(q: LosersPayQuote): string[] {
  return 'kind' in q ? pullOutLines(q) : leaveLines(q);
}

export function doneMessage(action: LosersPayAction, quote: LosersPayQuote | null): string {
  if (action === 'leave') return t('booking.losersPay.left');
  if (quote && 'kind' in quote && quote.cancels_booking) return t('booking.losersPay.yourCancelled');
  return t('booking.losersPay.teamOut');
}
