// What happens when the player taps Pay (P5). The server prices everything:
// book_slot makes the booking and the booker's share from the venue's data,
// create-share-payment makes the Stripe payment for exactly that share. The
// app sends only the player's choices (mode, card or cash, credit, the
// non-refundable acceptance) and never an amount. The share changes state
// only when Stripe's verified webhook says the money was held or taken.
import { bookSlot, type PaymentMode } from '@/lib/booking-actions';
import { describeBookingErrorMessage, SERVER_ERROR_FALLBACK } from '@/lib/booking-errors';
import { createSharePayment, listBookingShares, payDemoShare, type SharePaymentOptions } from '@/lib/booking-shares';
import type { Slot } from '@/lib/booking-search';
import { describeFunctionError } from '@/lib/edge-functions';
import { walletPayOptions } from '@/lib/wallet-pay';

/** Stripe's payment sheet (usePaymentSheet), passed in so tests need no Stripe. */
type IntentSecret =
  | { paymentIntentClientSecret: string; setupIntentClientSecret?: undefined }
  | { setupIntentClientSecret: string; paymentIntentClientSecret?: undefined };

export type PaymentSheet = {
  init: (params: IntentSecret & { merchantDisplayName: string } & typeof walletPayOptions) => Promise<{ error?: { message: string } }>;
  present: () => Promise<{ error?: { code: string; message: string } }>;
};

export type PayOptions = Required<SharePaymentOptions>;

export type PayOutcome = { status: 'paid' } | { status: 'cancelled' } | { status: 'error'; message: string };

/** Pay fails without a word (30 November): the held booking was released
 *  (its payment window passed, spec 13 "When money is held and taken" rule 5). */
export const HOLD_RAN_OUT_LINE = 'Your hold ran out. Choose again.';

/** Pay's own short lines where the shared wording runs past 10 words
 *  (Words rule: an error says what happened and what to do, in at most 10). */
const PAY_LINES: Record<string, string> = {
  slot_in_past: 'That time has passed. Pick a later one.',
  beyond_booking_window: 'Too far ahead for your account. Pick an earlier day.',
  invalid_time_range: 'Games start on the hour or half hour. Pick another.',
  slot_not_on_grid: 'Games start on the hour or half hour. Pick another.',
  invalid_players_per_side: "6 v 6 isn't offered here. Book 5 v 5.",
  six_a_side_not_allowed: "6 v 6 isn't offered here. Book 5 v 5.",
  mode_required: 'Choose Pay for everyone or Pay for myself.',
  invalid_payment_mode: 'Choose Pay for everyone or Pay for myself.',
  gipedo_too_far_ahead: 'Too far ahead for Gipedo Pano. Pick an earlier day.',
  gipedo_too_soon: 'Too close to kickoff for Gipedo Pano. Pick another time.',
  losers_pay_too_soon: 'Too close to kickoff for Losers pay. Pick another time.',
  credit_not_allowed: "Credit can't pay a Gipedo Pano hold. Pay by card.",
  non_refundable_not_accepted: 'This game is non-refundable. Accept that to pay.',
  saved_card_required: 'This way needs a saved card. Pay by card instead.',
  share_changed: 'Your payment changed elsewhere. Check your booking, then retry.',
};

/** One line for a Pay refusal: Pay's own short wording, or the shared one. */
export function payErrorLine(code: string, detail?: string | null): string {
  return PAY_LINES[code] ?? describeBookingErrorMessage(code, detail);
}

/** "an 18:00", "a 19:00": the article as the hour is said (eight, eleven, eighteen). */
function timeWithArticle(start: string): string {
  const time = start.slice(0, 5);
  const hour = Number(time.slice(0, 2));
  return `${[8, 11, 18].includes(hour) ? 'an' : 'a'} ${time}`;
}

/** duplicate_booking (spec 13: one booking per player per venue, day and
 *  start time): the slot's own start, since that is the booking's. */
export function alreadyBookedLine(start: string): string {
  return `You already have ${timeWithArticle(start)} booking here. See My bookings.`;
}

/** Errors after which the booking is gone: the next Pay books again. */
const BOOKING_GONE = new Set(['payment_window_closed', 'booking_cancelled']);

/** A booker's share that's held ('authorized') or taken ('paid'). */
const PAID_SHARE = new Set(['authorized', 'paid']);

/** Pays one share: asks the server for the payment, then shows the sheet
 *  (Apple Pay / Google Pay on top, the card form below). At the demo venue
 *  (spec 13 "Demo venue") it pays at the venue: no payment, no sheet. */
export async function payShare(
  shareId: string,
  pay: PayOptions,
  sheet: PaymentSheet,
  { demo = false }: { demo?: boolean } = {},
): Promise<PayOutcome & { code?: string }> {
  if (demo) return payAtVenue(shareId);
  const { data, error } = await createSharePayment(shareId, pay);
  if (error || !data) {
    const code = error ? await describeFunctionError(error) : 'Something went wrong.';
    // Cash refused for a player in debt (share_payment_plan): card still works.
    if (code === 'player_in_debt' && pay.method === 'cash') {
      return { status: 'error', message: 'Settle what you owe first, or pay by card.', code };
    }
    return { status: 'error', message: payErrorLine(code), code };
  }
  if (!data.clientSecret && !data.setupIntentClientSecret) return { status: 'paid' };

  const secret: IntentSecret = data.clientSecret
    ? { paymentIntentClientSecret: data.clientSecret }
    : { setupIntentClientSecret: data.setupIntentClientSecret! };
  const { error: initError } = await sheet.init({ merchantDisplayName: 'Futty', ...walletPayOptions, ...secret });
  if (initError) return { status: 'error', message: initError.message };

  const { error: presentError } = await sheet.present();
  if (presentError) {
    return presentError.code === 'Canceled' ? { status: 'cancelled' } : { status: 'error', message: presentError.message };
  }
  return { status: 'paid' };
}

/** Pay at venue at the demo venue: the server marks the share paid at the
 *  venue, with no fee, no card and no Stripe. */
async function payAtVenue(shareId: string): Promise<PayOutcome & { code?: string }> {
  try {
    const { error } = await payDemoShare(shareId);
    if (error) return { status: 'error', message: payErrorLine(error.message), code: error.message };
    return { status: 'paid' };
  } catch {
    return { status: 'error', message: SERVER_ERROR_FALLBACK };
  }
}

/** Errors after which the pitch list is out of date (Booking v2): it's
 *  loaded again, so a pitch taken since is no longer shown. */
const PITCH_GONE = new Set(['pitch_not_free', 'invalid_pitch_choice', 'slot_blocked']);

type SlotChoice = {
  slot: Slot;
  mode: PaymentMode;
  teamId?: string;
  /** Booking v2 (B2): the chosen pitch or combination, and the kind. */
  pitchIds?: string[];
  kind?: 'whole' | 'half';
  /** B1d: Losers pay (a half pitch). */
  losersPay?: boolean;
  pay: PayOptions;
  bookingId: string | null;
  /** The demo venue: Pay at venue, never a Stripe payment. */
  demo?: boolean;
};

/** Books the slot with the chosen mode (once: a retry passes the booking it
 *  already made) and pays the booker's own share: in Gipedo Pano, the
 *  captain's hold, for the team they chose. The booking is returned for the
 *  next retry, or null when there is none to retry. pitchTaken: the chosen
 *  pitch was taken meanwhile, so the screen reloads the pitch list. */
export async function payForSlot(
  { slot, mode, teamId, pitchIds, kind, losersPay, pay, bookingId, demo }: SlotChoice,
  sheet: PaymentSheet,
): Promise<PayOutcome & { bookingId: string | null; pitchTaken?: true; link?: 'my-bookings'; holdRanOut?: true }> {
  let id = bookingId;
  if (!id) {
    const { data, error } = await bookSlot({
      ...slot,
      mode,
      ...(teamId ? { teamId } : {}),
      ...(pitchIds ? { pitchIds } : {}),
      ...(kind ? { kind } : {}),
      ...(losersPay ? { losersPay } : {}),
    });
    if (error || !data) {
      const code = error?.message ?? 'Could not create the booking.';
      const detail = (error as { details?: string | null } | null)?.details;
      if (code === 'duplicate_booking') {
        return { status: 'error', message: alreadyBookedLine(slot.start), bookingId: null, link: 'my-bookings' };
      }
      return {
        status: 'error',
        message: payErrorLine(code, detail),
        bookingId: null,
        ...(PITCH_GONE.has(code) ? { pitchTaken: true as const } : {}),
      };
    }
    const booking = data as unknown as { id: string; amount_cents: number };
    // A free venue: confirmed at once, nothing to pay.
    if (booking.amount_cents === 0) return { status: 'paid', bookingId: booking.id };
    id = booking.id;
  }

  const { data: shares, error: sharesError } = await listBookingShares(id);
  if (sharesError) return { status: 'error', message: payErrorLine(sharesError.message), bookingId: id };
  const mine = ((shares ?? []) as { id: string; is_booker: boolean; status: string }[]).find((s) => s.is_booker);
  if (!mine) return { status: 'error', message: 'Could not find your spot in this booking.', bookingId: id };
  // Held or taken: already paid. Any other state (cancelled, refunded) can't
  // be paid, so the next tap books again.
  if (PAID_SHARE.has(mine.status)) return { status: 'paid', bookingId: id };
  // The held booking was released: its share went with it.
  if (mine.status === 'cancelled') return { status: 'error', message: HOLD_RAN_OUT_LINE, bookingId: null, holdRanOut: true };
  if (mine.status !== 'pending') {
    return { status: 'error', message: "This booking can't be paid now. Tap Pay to rebook.", bookingId: null };
  }

  const outcome = await payShare(mine.id, pay, sheet, { demo });
  const gone = outcome.status === 'error' && outcome.code !== undefined && BOOKING_GONE.has(outcome.code);
  if (gone && bookingId) return { status: 'error', message: HOLD_RAN_OUT_LINE, bookingId: null, holdRanOut: true };
  const { code: _code, ...rest } = outcome as PayOutcome & { code?: string };
  return { ...rest, bookingId: gone ? null : id };
}
