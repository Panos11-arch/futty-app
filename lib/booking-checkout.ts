// What happens when the player taps Pay (P5). The server prices everything:
// book_slot makes the booking and the booker's share from the venue's data,
// create-share-payment makes the Stripe payment for exactly that share. The
// app sends only the player's choices (mode, card or cash, credit, the
// non-refundable acceptance) and never an amount. The share changes state
// only when Stripe's verified webhook says the money was held or taken.
import { ensurePhone, noticePhoneRequired, phoneRequiredLine } from '@/lib/account-phone';
import { bookSlot, type PaymentMode } from '@/lib/booking-actions';
import { describeBookingErrorMessage, serverErrorFallback } from '@/lib/booking-errors';
import { createSharePayment, listBookingShares, payDemoShare, type SharePaymentOptions } from '@/lib/booking-shares';
import type { Slot } from '@/lib/booking-search';
import { expiredLine, fetchSharePayment, type ExpiryKind } from '@/lib/booking-pay-window';
import { stripeErrorLine, type SheetError } from '@/lib/booking-stripe-errors';
import { describeFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { markShareInFlight } from '@/lib/payment-in-flight';
import { walletPayOptions } from '@/lib/wallet-pay';

/** Stripe's payment sheet (usePaymentSheet), passed in so tests need no Stripe. */
type IntentSecret =
  | { paymentIntentClientSecret: string; setupIntentClientSecret?: undefined }
  | { setupIntentClientSecret: string; paymentIntentClientSecret?: undefined };

export type PaymentSheet = {
  init: (
    params: IntentSecret & { merchantDisplayName: string; primaryButtonLabel?: string } & typeof walletPayOptions,
  ) => Promise<{ error?: SheetError & { message: string } }>;
  present: () => Promise<{ error?: SheetError & { code: string; message: string } }>;
};

export type PayOptions = Required<SharePaymentOptions>;

export type PayOutcome = { status: 'paid' } | { status: 'cancelled' } | { status: 'error'; message: string; expired?: true };

/** Re-check N12: the sheet's button in the app's money format ("Pay
 *  €64.50" / «Πληρωμή 64,50 €»), for the amount the server returned. Left to
 *  Stripe when there's nothing to charge (saving a card). */
export function sheetPayLabel(amountCents: number | null | undefined): { primaryButtonLabel?: string } {
  return Number.isInteger(amountCents) && (amountCents as number) > 0
    ? { primaryButtonLabel: t('payWindow.sheetPay', { amount: formatEuros(amountCents as number) }) }
    : {};
}

/** Pay fails without a word (30 November): the held booking was released
 *  (its payment window passed, spec 13 "When money is held and taken" rule 5). */
export function holdRanOutLine(): string {
  return t('booking.errors.pay.holdRanOut');
}

/** Pay's own short lines where the shared wording runs past 10 words
 *  (Words rule: an error says what happened and what to do, in at most 10).
 *  N4b-4c: each is a key in lib/i18n's words files; codes with the same
 *  words as the shared line use the shared key. */
const PAY_LINES: Record<string, string> = {
  slot_in_past: 'booking.errors.pay.slot_in_past',
  beyond_booking_window: 'booking.errors.pay.beyond_booking_window',
  invalid_time_range: 'booking.errors.pay.onTheHour',
  slot_not_on_grid: 'booking.errors.pay.onTheHour',
  invalid_players_per_side: 'booking.errors.sixASide',
  six_a_side_not_allowed: 'booking.errors.sixASide',
  mode_required: 'booking.errors.chooseWay',
  invalid_payment_mode: 'booking.errors.chooseWay',
  gipedo_too_far_ahead: 'booking.errors.pay.gipedo_too_far_ahead',
  gipedo_too_soon: 'booking.errors.pay.gipedo_too_soon',
  losers_pay_too_soon: 'booking.errors.pay.losers_pay_too_soon',
  credit_not_allowed: 'booking.errors.credit_not_allowed',
  non_refundable_not_accepted: 'booking.errors.pay.non_refundable_not_accepted',
  saved_card_required: 'booking.errors.pay.saved_card_required',
  share_changed: 'booking.errors.pay.share_changed',
};

/** One line for a Pay refusal: Pay's own short wording, or the shared one. */
export function payErrorLine(code: string, detail?: string | null): string {
  const key = PAY_LINES[code];
  return key ? t(key) : describeBookingErrorMessage(code, detail);
}

/** duplicate_booking (spec 13: one booking per player per venue, day and
 *  start time): the slot's own start, since that is the booking's. English
 *  says "an 18:00", "a 19:00", the article as the hour is said (eight,
 *  eleven, eighteen); Greek has no article here, so both keys read the same. */
export function alreadyBookedLine(start: string): string {
  const time = start.slice(0, 5);
  const hour = Number(time.slice(0, 2));
  return [8, 11, 18].includes(hour)
    ? t('booking.errors.pay.alreadyBookedAn', { time })
    : t('booking.errors.pay.alreadyBookedA', { time });
}

/** Errors after which the booking is gone: the next Pay books again. */
const BOOKING_GONE = new Set(['payment_window_closed', 'booking_cancelled', 'payment_expired']);

/** A booker's share that's held ('authorized') or taken ('paid'). */
const PAID_SHARE = new Set(['authorized', 'paid']);

/** The share's payment window ran out (re-check N1, N2): the server says so. */
async function expiredNow(bookingId: string | undefined, kind: ExpiryKind): Promise<(PayOutcome & { code: string }) | null> {
  if (!bookingId) return null;
  const state = await fetchSharePayment(bookingId);
  return state?.expired ? { status: 'error', message: expiredLine(kind), code: 'payment_expired', expired: true } : null;
}

/** Pays one share: asks the server for the payment, then shows the sheet
 *  (Apple Pay / Google Pay on top, the card form below). At the demo venue
 *  (spec 13 "Demo venue") it pays at the venue: no payment, no sheet.
 *
 *  Re-check N1: with the booking, the server is asked for the share's state
 *  first (an expired one opens no sheet), create-share-payment then gives
 *  the PaymentIntent the server holds now (a cancelled one is replaced), and
 *  after the sheet closes without paying the state is read again, so a
 *  window that ran out meanwhile says so. Stripe's own text is never shown. */
export async function payShare(
  shareId: string,
  pay: PayOptions,
  sheet: PaymentSheet,
  { demo = false, bookingId, expiry = 'booking' }: { demo?: boolean; bookingId?: string; expiry?: ExpiryKind } = {},
): Promise<PayOutcome & { code?: string }> {
  if (demo) return payAtVenue(shareId);
  const before = await expiredNow(bookingId, expiry);
  if (before) return before;
  const { data, error } = await createSharePayment(shareId, pay);
  if (error || !data) {
    const code = error ? await describeFunctionError(error) : 'Something went wrong.';
    // Cash refused for a player in debt (share_payment_plan): card still works.
    if (code === 'player_in_debt' && pay.method === 'cash') {
      return { status: 'error', message: t('booking.errors.pay.settleFirst'), code };
    }
    // Stripe already has this share's payment; its webhook hasn't landed yet.
    if (code === 'already_paid') markShareInFlight(shareId);
    return { status: 'error', message: payErrorLine(code), code };
  }
  if (!data.clientSecret && !data.setupIntentClientSecret) return { status: 'paid' };

  const secret: IntentSecret = data.clientSecret
    ? { paymentIntentClientSecret: data.clientSecret }
    : { setupIntentClientSecret: data.setupIntentClientSecret! };
  const { error: initError } = await sheet.init({
    merchantDisplayName: 'Futty',
    ...walletPayOptions,
    ...sheetPayLabel(data.amountCents),
    ...secret,
  });
  if (initError) return (await expiredNow(bookingId, expiry)) ?? { status: 'error', message: stripeErrorLine(initError) };

  const { error: presentError } = await sheet.present();
  if (presentError) {
    const expired = await expiredNow(bookingId, expiry);
    if (expired) return expired;
    return presentError.code === 'Canceled' ? { status: 'cancelled' } : { status: 'error', message: stripeErrorLine(presentError) };
  }
  // Paid at Stripe; the server says so once the webhook lands. Until then the
  // screens show the payment as being confirmed (lib/payment-in-flight).
  markShareInFlight(shareId);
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
    return { status: 'error', message: serverErrorFallback() };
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
  /** Opens the phone ask in place of the default push: the venue page closes
   *  its payment sheet first and holds the booking to continue (retest 14
   *  December). */
  askPhone?: () => void;
};

/** Books the slot with the chosen mode (once: a retry passes the booking it
 *  already made) and pays the booker's own share: in Gipedo Pano, the
 *  captain's hold, for the team they chose. The booking is returned for the
 *  next retry, or null when there is none to retry. pitchTaken: the chosen
 *  pitch was taken meanwhile, so the screen reloads the pitch list. */
export async function payForSlot(
  { slot, mode, teamId, pitchIds, kind, losersPay, pay, bookingId, demo, askPhone }: SlotChoice,
  sheet: PaymentSheet,
): Promise<
  PayOutcome & { bookingId: string | null; pitchTaken?: true; link?: 'my-bookings'; holdRanOut?: true; phoneAsked?: true }
> {
  let id = bookingId;
  if (!id) {
    // A player without a mobile adds it first (spec 13, phone numbers).
    if (!(await ensurePhone(askPhone))) return { status: 'error', message: phoneRequiredLine(), bookingId: null, phoneAsked: true };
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
      if (askPhone ? noticePhoneRequired(code, askPhone) : noticePhoneRequired(code)) {
        return { status: 'error', message: phoneRequiredLine(), bookingId: null, phoneAsked: true };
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
  if (!mine) return { status: 'error', message: t('booking.errors.pay.spotNotFound'), bookingId: id };
  // Held or taken: already paid. Any other state (cancelled, refunded) can't
  // be paid, so the next tap books again.
  if (PAID_SHARE.has(mine.status)) return { status: 'paid', bookingId: id };
  // The held booking was released: its share went with it.
  if (mine.status === 'cancelled') return { status: 'error', message: holdRanOutLine(), bookingId: null, holdRanOut: true };
  if (mine.status !== 'pending') {
    return { status: 'error', message: t('booking.errors.pay.cantPayNow'), bookingId: null };
  }

  const outcome = await payShare(mine.id, pay, sheet, { demo, bookingId: id });
  const gone = outcome.status === 'error' && outcome.code !== undefined && BOOKING_GONE.has(outcome.code);
  if (gone && bookingId) return { status: 'error', message: holdRanOutLine(), bookingId: null, holdRanOut: true };
  const { code: _code, ...rest } = outcome as PayOutcome & { code?: string };
  return { ...rest, bookingId: gone ? null : id };
}
