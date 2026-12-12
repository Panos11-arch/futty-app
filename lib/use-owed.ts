// What the player owes and their venue credit (P5c; spec 13 "Cash, debt and
// venue credit" and "Booking screens"; contract 6 in docs/specs/06-coding.md).
//
// Everything comes from the server: my_owed() for debts and payments that
// didn't go through, my_credit() for credit per venue. This file only picks
// the server's fields and puts them into words. It never adds, splits or
// works out an amount: a total shown is the server's debt_cents.
//
// Paying: pay-owed charges exactly one debt (or one unticked cash part) for
// the amount in the database, with no fee added (Futty absorbs Stripe's
// cost). update-guarantee-card replaces the card behind a booker's failed
// guarantee. Either way the debt or payment clears only when Stripe's
// verified webhook says so, so the app never says "cleared" itself.
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import type { PaymentMode } from '@/lib/booking-actions';
import { sheetPayLabel, type PaymentSheet, type PayOutcome } from '@/lib/booking-checkout';
import { stripeErrorLine } from '@/lib/booking-stripe-errors';
import { describeBookingErrorMessage } from '@/lib/booking-errors';
import { useLoad } from '@/lib/booking-search';
import { cyprusWallTime, CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { describeFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { formatMatchWhen } from '@/lib/match/format';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { walletPayOptions } from '@/lib/wallet-pay';
import { dateFormat } from '@/lib/i18n/format';

// ---- What the server returns -----------------------------------------------

/** Why a debt exists (public.venue_debts.reason). */
export type DebtReason = 'unpaid_share' | 'cash_unpaid' | 'top_up_failed' | 'guarantee_not_held' | 'cancellation_fee';

/** One unsettled debt, to a venue or to Futty. */
export type OwedDebt = {
  debt_id: string;
  owed_to: 'venue' | 'futty';
  venue_id: string | null;
  venue_name: string | null;
  booking_id: string;
  amount_cents: number;
  reason: DebtReason;
  created_at: string;
};

/** A payment to finish, before it became a debt:
 *  card_failed   the booker's guarantee card failed (before kickoff);
 *                amount_cents is the hold, not money owed
 *  payment_due   the player's share isn't paid yet (before kickoff)
 *  cash_unpaid   cash the venue hasn't ticked, after the match and before
 *                collection */
export type OwedPayment = {
  kind: 'card_failed' | 'payment_due' | 'cash_unpaid';
  /** payment_due only (re-check N2): when it must be paid, the server's
   *  15-minute window; null or absent when it has no deadline. */
  pay_by?: string | null;
  booking_id: string;
  share_id: string | null;
  venue_name: string;
  booking_day: string;
  start_time: string;
  amount_cents: number | null;
  /** cash_unpaid only: the booking's mode, the booker's name and whether
   *  the caller is the booker, for spec 13's sentence. */
  payment_mode?: PaymentMode | null;
  booker_name?: string | null;
  is_booker?: boolean;
};

/** my_owed().`blocked`: any debt, which blocks booking everywhere. */
export type Owed = {
  blocked: boolean;
  debt_cents: number;
  debts: OwedDebt[];
  payments: OwedPayment[];
};

/** One venue in my_credit(): what can be spent there now, and each credit
 *  with its expiry (soonest first). */
export type VenueCredit = {
  venue_id: string;
  venue_name: string;
  available_cents: number;
  credits: { credit_id: string; remaining_cents: number; expires_at: string }[];
};

// ---- Loading ---------------------------------------------------------------

export async function fetchOwed(): Promise<Owed> {
  const { data, error } = await supabase.rpc('my_owed');
  if (error) throw new Error(describeBookingErrorMessage(error.message));
  return data as Owed;
}

export async function fetchCredit(): Promise<VenueCredit[]> {
  const { data, error } = await supabase.rpc('my_credit');
  if (error) throw new Error(describeBookingErrorMessage(error.message));
  return (data ?? []) as VenueCredit[];
}

/** Contract 6: what the player owes and any failed payment, as the server
 *  says. `state` is loading, error or ready with my_owed's data. */
export function useOwed() {
  return useLoad('my_owed', fetchOwed);
}

/** The player's credit per venue, as my_credit says. */
export function useCredit() {
  return useLoad('my_credit', fetchCredit);
}

/** A share not paid yet whose payment Stripe already has (its webhook is on
 *  its way; lib/payment-in-flight). Only the app's memory says so: the row
 *  shows the payment being confirmed in place of Pay. */
export function isPaymentInFlight(payment: Pick<OwedPayment, 'kind' | 'share_id'>, inFlight: ReadonlySet<string>): boolean {
  return payment.kind === 'payment_due' && payment.share_id !== null && inFlight.has(payment.share_id);
}

/** my_owed split in two: what is owed without the payments in flight, and
 *  those payments. Nothing is added or taken from any amount. */
export function splitInFlight(owed: Owed, inFlight: ReadonlySet<string>): { owed: Owed; inFlight: OwedPayment[] } {
  const flying = owed.payments.filter((p) => isPaymentInFlight(p, inFlight));
  if (flying.length === 0) return { owed, inFlight: [] };
  return { owed: { ...owed, payments: owed.payments.filter((p) => !isPaymentInFlight(p, inFlight)) }, inFlight: flying };
}

/** True when there's anything to show: a debt or a payment to finish. */
export function hasAnythingOwed(owed: Owed): boolean {
  return owed.debts.length > 0 || owed.payments.length > 0;
}

/** Calls `reload` each time the screen comes back into focus (not on the
 *  first focus, which loads anyway), while `when` is true. For screens that
 *  link to "Pay what I owe" and must check the debt again on return. */
export function useReloadOnReturn(reload: () => void, when = true) {
  const focusedOnce = useRef(false);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const whenRef = useRef(when);
  whenRef.current = when;
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current && whenRef.current) reloadRef.current();
      focusedOnce.current = true;
    }, []),
  );
}

/** Book's debt block (spec 13, "Debt"): the banner's words when my_owed says
 *  the player is blocked, else null (also while loading or on error, when
 *  book_slot still refuses a debtor). Checks again on return to the screen. */
export function useDebtBlock(): { message: string | null; blocked: boolean } {
  const owed = useOwed();
  useReloadOnReturn(owed.reload);
  // Only debt blocks booking; a payment to finish doesn't.
  const message = owed.state.status === 'ready' ? debtBlockMessage(owed.state.data) : null;
  return { message, blocked: message !== null };
}

// ---- Words -----------------------------------------------------------------

// N4b-4c: keys in lib/i18n's words files (payments.owed.*).
const REASONS: Record<DebtReason, string> = {
  unpaid_share: 'payments.owed.reasons.unpaid_share',
  cash_unpaid: 'payments.owed.reasons.cash_unpaid',
  top_up_failed: 'payments.owed.reasons.top_up_failed',
  guarantee_not_held: 'payments.owed.reasons.guarantee_not_held',
  cancellation_fee: 'payments.owed.reasons.cancellation_fee',
};

/** "Nuevo Campo" or "Futty". */
export function owedToName(debt: Pick<OwedDebt, 'owed_to' | 'venue_name'>): string {
  return debt.owed_to === 'futty' ? 'Futty' : (debt.venue_name ?? t('payments.owed.theVenue'));
}

export function debtReasonLabel(reason: DebtReason): string {
  const key = REASONS[reason];
  return key ? t(key) : t('ui.status.unpaid');
}

/** "Sat 14 Nov · 19:00", in Cyprus time. */
export function owedWhen(payment: Pick<OwedPayment, 'booking_day' | 'start_time'>): string {
  return formatMatchWhen(cyprusWallTime(payment.booking_day, payment.start_time).toISOString());
}

// True in every booking mode: Home's banner, and a row whose mode isn't known.
const PAYMENT_WORDS: Record<OwedPayment['kind'], string> = {
  card_failed: 'payments.owed.sentences.card_failed',
  payment_due: 'payments.owed.sentences.payment_due',
  cash_unpaid: 'payments.owed.sentences.cash_unpaid',
};

export function paymentSentence(kind: OwedPayment['kind']): string {
  return t(PAYMENT_WORDS[kind]);
}

/** The sentence on a "Pay what I owe" row. Unticked cash uses spec 13's own
 *  words for the booking's mode, with my_owed's amount, booker and venue:
 *  "Pay €6.00 by card now, or Andreas will be charged for your spot." (booker
 *  responsible) or "…or remain in debt to Nuevo Campo." (just my spot). The
 *  booker's own row, or one missing what the sentence needs, keeps the
 *  neutral words. */
export function paymentRowSentence(
  payment: Pick<OwedPayment, 'kind' | 'amount_cents' | 'venue_name' | 'payment_mode' | 'booker_name' | 'is_booker'>,
): string {
  if (payment.kind === 'cash_unpaid' && payment.amount_cents !== null && payment.is_booker === false) {
    const amount = formatEuros(payment.amount_cents);
    if (payment.payment_mode === 'each_pays_responsible' && payment.booker_name) {
      return t('payments.owed.sentences.cashBooker', { amount, booker: payment.booker_name });
    }
    if (payment.payment_mode === 'each_pays_own_spot') {
      return t('payments.owed.sentences.cashOwnSpot', { amount, venue: payment.venue_name });
    }
  }
  return paymentSentence(payment.kind);
}

/** The amount shown on a payment row as money to pay: never a guarantee's
 *  hold, which isn't owed. */
export function paymentAmountCents(payment: Pick<OwedPayment, 'kind' | 'amount_cents'>): number | null {
  return payment.kind === 'card_failed' ? null : payment.amount_cents;
}

/** "Hold: €60.00" for a failed guarantee, the server's hold amount. */
export function holdLabel(payment: Pick<OwedPayment, 'kind' | 'amount_cents'>): string | null {
  if (payment.kind !== 'card_failed' || payment.amount_cents === null) return null;
  return t('payments.owed.hold', { amount: formatEuros(payment.amount_cents) });
}

/** The button on a payment row: "Update card", "Pay €6.80". */
export function paymentActionLabel(payment: Pick<OwedPayment, 'kind' | 'amount_cents'>): string {
  if (payment.kind === 'card_failed') return t('payments.owed.updateCard');
  if (payment.kind === 'payment_due') {
    return payment.amount_cents !== null
      ? t('booking.detail.pay', { amount: formatEuros(payment.amount_cents) })
      : t('booking.screens.payMyShare');
  }
  return payment.amount_cents !== null
    ? t('payments.owed.payByCardAmount', { amount: formatEuros(payment.amount_cents) })
    : t('payments.owed.payByCard');
}

const expiryFormat = () => dateFormat({
  timeZone: CYPRUS_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "Expires 12 Nov 2027", the Cyprus date. */
export function expiryLabel(expiresAt: string): string {
  return t('payments.expires', { date: expiryFormat().format(new Date(expiresAt)) });
}

/** Book's banner: only when my_owed says the player is blocked by debt
 *  (spec 13, "Debt"). The amount is the server's debt_cents. */
export function debtBlockMessage(owed: Owed): string | null {
  if (!owed.blocked) return null;
  return owed.debt_cents > 0
    ? t('payments.owed.blocked', { amount: formatEuros(owed.debt_cents) })
    : t('payments.owed.blockedAny');
}

/** The banner for anything owed (Book uses it when blocked; Home can too).
 *  The amount is the server's debt_cents. Without a debt, the sentence of
 *  the soonest payment to finish (my_owed lists them by kickoff). Null when
 *  nothing is owed. */
export function owedBannerMessage(owed: Owed): string | null {
  const blocking = debtBlockMessage(owed);
  if (blocking) return blocking;
  const first = owed.payments[0];
  return first ? paymentSentence(first.kind) : null;
}

// ---- Paying ----------------------------------------------------------------

/** One thing on "Pay what I owe" that can be paid. */
export type OwedItem = { type: 'debt'; debt: OwedDebt } | { type: 'payment'; payment: OwedPayment };

/** A stable key for an item, so the screen knows which one is paying. */
export function owedItemKey(item: OwedItem): string {
  return item.type === 'debt'
    ? `debt:${item.debt.debt_id}`
    : `${item.payment.kind}:${item.payment.booking_id}:${item.payment.share_id ?? ''}`;
}

/** What to pay: one debt, or one unticked cash part (by its share). */
export type OwedTarget = { debtId: string } | { shareId: string };

const GENERIC_ERROR = 'ui.errors.tryAgain';

// Every refusal pay-owed and update-guarantee-card can send (their own codes,
// the SQL functions they call, and the plain-text 401/400 bodies), as keys in
// lib/i18n's words files (N4b-4c).
const ERRORS: Record<string, string> = {
  // pay-owed
  debt_or_share_required: 'payments.owed.errors.paymentNotFound',
  already_paid: 'payments.owed.errors.already_paid',
  debt_not_found: 'payments.owed.errors.debt_not_found',
  not_your_debt: 'payments.owed.errors.not_your_debt',
  debt_settled: 'payments.owed.errors.debt_settled',
  debt_changed: 'payments.owed.errors.debt_changed',
  share_not_found: 'payments.owed.errors.paymentNotFound',
  not_your_share: 'payments.owed.errors.not_your_share',
  not_cash: 'payments.owed.errors.not_cash',
  share_not_paid: 'payments.owed.errors.share_not_paid',
  cash_already_paid: 'payments.owed.errors.cash_already_paid',
  collection_started: 'payments.owed.errors.collection_started',
  match_not_over: 'payments.owed.errors.match_not_over',
  share_changed: 'payments.owed.errors.share_changed',
  // D1: spec 13 "Demo venue", in the words checkout uses (lib/booking-errors.ts).
  demo_not_available: 'booking.errors.demo_not_available',
  // update-guarantee-card
  invalid_request: 'booking.errors.booking_not_found',
  not_found: 'booking.errors.booking_not_found',
  not_your_booking: 'payments.owed.errors.not_your_booking',
  booking_cancelled: 'booking.errors.bookingCancelled',
  no_guarantee_to_update: 'payments.owed.errors.no_guarantee_to_update',
  guarantee_closed: 'payments.owed.errors.guarantee_closed',
  no_saved_card: 'payments.owed.errors.no_saved_card',
  // Both functions, before they run
  Unauthorized: 'payments.owed.errors.unauthorized',
  'Invalid JSON body': GENERIC_ERROR,
};

/** A refusal from pay-owed or update-guarantee-card as a plain sentence.
 *  Never the raw code: an unknown one becomes a generic sentence. */
export function describeOwedError(code: string): string {
  return t(ERRORS[code] ?? GENERIC_ERROR);
}

type OwedPaymentResponse = { clientSecret?: string | null; amountCents?: number };
type GuaranteeCardResponse = { setupIntentClientSecret?: string | null };

/** Stripe's sheet. Re-check N1 and N12: Stripe's own text is never shown
 *  (stripeErrorLine), and the button says the server's amount in the app's
 *  money format. */
async function present(
  secret: { paymentIntentClientSecret: string } | { setupIntentClientSecret: string },
  sheet: PaymentSheet,
  amountCents?: number,
): Promise<PayOutcome> {
  const { error: initError } = await sheet.init({ merchantDisplayName: 'Futty', ...walletPayOptions, ...sheetPayLabel(amountCents), ...secret });
  if (initError) return { status: 'error', message: stripeErrorLine(initError) };
  const { error } = await sheet.present();
  if (error) return error.code === 'Canceled' ? { status: 'cancelled' } : { status: 'error', message: stripeErrorLine(error) };
  return { status: 'paid' };
}

async function refusal(error: unknown): Promise<PayOutcome> {
  const code = error ? await describeFunctionError(error) : '';
  return { status: 'error', message: describeOwedError(code) };
}

/** Pays one debt or cash part. The app sends only the id: pay-owed charges
 *  exactly what the database says is owed, with no fee. */
export async function payOwed(target: OwedTarget, sheet: PaymentSheet): Promise<PayOutcome> {
  const { data, error } = await supabase.functions.invoke<OwedPaymentResponse>('pay-owed', { body: target });
  if (error || !data?.clientSecret) return refusal(error);
  return present({ paymentIntentClientSecret: data.clientSecret }, sheet, data.amountCents);
}

/** The booker replaces the card behind a failed guarantee. */
export async function updateGuaranteeCard(bookingId: string, sheet: PaymentSheet): Promise<PayOutcome> {
  const { data, error } = await supabase.functions.invoke<GuaranteeCardResponse>('update-guarantee-card', {
    body: { bookingId },
  });
  if (error || !data?.setupIntentClientSecret) return refusal(error);
  return present({ setupIntentClientSecret: data.setupIntentClientSecret }, sheet);
}

/** What tapping an item does. A share not paid yet is paid on Pay my share,
 *  priced by the server there. */
export type OwedAction =
  | { type: 'open_pay_share'; bookingId: string }
  | { type: 'update_card'; bookingId: string }
  | { type: 'pay'; target: OwedTarget }
  | { type: 'not_found' };

export function owedAction(item: OwedItem): OwedAction {
  if (item.type === 'debt') return { type: 'pay', target: { debtId: item.debt.debt_id } };
  const { payment } = item;
  if (payment.kind === 'payment_due') return { type: 'open_pay_share', bookingId: payment.booking_id };
  if (payment.kind === 'card_failed') return { type: 'update_card', bookingId: payment.booking_id };
  return payment.share_id ? { type: 'pay', target: { shareId: payment.share_id } } : { type: 'not_found' };
}

// N4b-4c: functions, so the words follow the app's language (were constants).
export function cardSavedMessage(): string {
  return t('payments.owed.cardSaved');
}
export function paymentSentMessage(): string {
  return t('payments.owed.paymentSent');
}
export function paymentNotFoundMessage(): string {
  return t('payments.owed.errors.paymentNotFound');
}

export type OwedMessage = { tone: 'info' | 'danger'; text: string };

/** The result of tapping an item: opened Pay my share, or how paying went. */
export type OwedPayResult = { status: 'opened' } | { status: 'cancelled' } | { status: 'paid' | 'error'; message: string };

/** Taps one item: opens Pay my share, or pays (or saves a card) and says
 *  what happens next. */
export async function payOwedItem(
  item: OwedItem,
  sheet: PaymentSheet,
  openPayShare: (bookingId: string) => void,
): Promise<OwedPayResult> {
  const action = owedAction(item);
  if (action.type === 'open_pay_share') {
    openPayShare(action.bookingId);
    return { status: 'opened' };
  }
  if (action.type === 'not_found') return { status: 'error', message: paymentNotFoundMessage() };
  const outcome =
    action.type === 'update_card' ? await updateGuaranteeCard(action.bookingId, sheet) : await payOwed(action.target, sheet);
  if (outcome.status === 'paid') {
    return { status: 'paid', message: action.type === 'update_card' ? cardSavedMessage() : paymentSentMessage() };
  }
  return outcome;
}

/** "Pay what I owe"'s state: which item is paying, the message after it,
 *  and my_owed reloaded once paying finished or failed. */
export function usePayOwed({
  sheet,
  openPayShare,
  reload,
}: {
  sheet: PaymentSheet;
  openPayShare: (bookingId: string) => void;
  reload: () => void;
}) {
  const [payingKey, setPayingKey] = useState<string | null>(null);
  const [message, setMessage] = useState<OwedMessage | null>(null);

  const pay = useCallback(
    async (item: OwedItem): Promise<OwedPayResult> => {
      const opens = owedAction(item).type === 'open_pay_share';
      if (!opens) {
        setPayingKey(owedItemKey(item));
        setMessage(null);
      }
      const result = await payOwedItem(item, sheet, openPayShare);
      if (opens) return result;
      setPayingKey(null);
      if (result.status === 'paid' || result.status === 'error') {
        setMessage({ tone: result.status === 'paid' ? 'info' : 'danger', text: result.message });
        reload();
      }
      return result;
    },
    [sheet, openPayShare, reload],
  );

  return { pay, payingKey, message };
}
