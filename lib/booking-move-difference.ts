// Moving a booking to a bigger format (spec 13, "Moving bookings, refunds
// until kickoff and phone numbers", section 4; worked examples E and F):
// when the off-session charge needs 3-D Secure or fails, the booker pays the
// difference here before its deadline. The amount and the deadline are the
// server's (my_share_payment's move_difference); the booking moves only when
// Stripe's verified webhook says it's paid. This file asks the server for the
// payment (pay-move-difference), shows Stripe's sheet, and puts the state
// into words.
import type { PaymentSheet, PayOutcome } from '@/lib/booking-checkout';
import { sheetPayLabel } from '@/lib/booking-checkout';
import { serverErrorFallback } from '@/lib/booking-errors';
import { stripeErrorLine } from '@/lib/booking-stripe-errors';
import { describeFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { walletPayOptions } from '@/lib/wallet-pay';

/** my_share_payment's move_difference: the booker's only, while the
 *  difference waits (charging: the card is being charged; awaiting_booker:
 *  for him to pay) or once its time ran out (expired). */
export type MoveDifferenceState = {
  move_id: string;
  status: 'charging' | 'awaiting_booker' | 'expired';
  amount_cents: number;
  pay_by: string;
  expired: boolean;
};

/** The booker can pay it now (the deadline is the screen's to count down). */
export function canPayDifference(state: MoveDifferenceState | null | undefined): boolean {
  return !!state && state.status === 'awaiting_booker' && !state.expired;
}

/** "Your booking changes format once this is paid." */
export function differenceLine(): string {
  return t('payWindow.moveDifference.body');
}

/** The card is being charged: no Pay until its answer. */
export function chargingLine(): string {
  return t('payWindow.moveDifference.charging');
}

/** Worked example F: not paid in time, so nothing changed. */
export function differenceExpiredLine(): string {
  return t('payWindow.moveDifference.expired');
}

const ERROR_LINES: Record<string, string> = {
  payment_in_progress: 'payWindow.moveDifference.charging',
  nothing_to_pay: 'payWindow.moveDifference.nothingToPay',
  booking_required: 'payWindow.moveDifference.nothingToPay',
};

/** Pays the difference: asks the server for the payment, then shows the
 *  sheet with the server's amount. 'paid' once Stripe has it (paid before
 *  too: already_paid); the screen then reads the booking again. */
export async function payMoveDifference(
  bookingId: string,
  sheet: PaymentSheet,
): Promise<PayOutcome & { code?: string }> {
  let response: { data: { clientSecret?: string | null; amountCents?: number } | null; error: unknown };
  try {
    response = await supabase.functions.invoke<{ clientSecret?: string | null; amountCents?: number }>(
      'pay-move-difference',
      { body: { bookingId } },
    );
  } catch {
    return { status: 'error', message: serverErrorFallback() };
  }
  const { data, error } = response;
  if (error || !data?.clientSecret) {
    const code = error ? await describeFunctionError(error) : 'Something went wrong.';
    if (code === 'already_paid') return { status: 'paid', code };
    if (code === 'payment_expired') return { status: 'error', message: differenceExpiredLine(), code, expired: true };
    const key = ERROR_LINES[code];
    return { status: 'error', message: key ? t(key) : serverErrorFallback(), code };
  }
  const { error: initError } = await sheet.init({
    merchantDisplayName: 'Futty',
    ...walletPayOptions,
    ...sheetPayLabel(data.amountCents),
    paymentIntentClientSecret: data.clientSecret,
  });
  if (initError) return { status: 'error', message: stripeErrorLine(initError) };
  const { error: presentError } = await sheet.present();
  if (presentError) {
    return presentError.code === 'Canceled' ? { status: 'cancelled' } : { status: 'error', message: stripeErrorLine(presentError) };
  }
  return { status: 'paid' };
}
