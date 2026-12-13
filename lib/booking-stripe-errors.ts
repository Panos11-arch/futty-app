// Android re-check, 12 December (N1): Stripe's own text ("This
// PaymentIntent's payment_method could not be updated because it has a
// status of canceled…") is never shown. Every error the payment sheet
// returns becomes one plain line in the app's language, from Stripe's codes
// only; Stripe's message is never read out.

import { t } from '@/lib/i18n';

/** The fields of a stripe-react-native error this reads. */
export type SheetError = {
  code?: string;
  message?: string;
  stripeErrorCode?: string | null;
  declineCode?: string | null;
};

const BY_CODE: Record<string, string> = {
  insufficient_funds: 'stripeErrors.insufficientFunds',
  expired_card: 'stripeErrors.expiredCard',
  incorrect_cvc: 'stripeErrors.incorrectCvc',
  invalid_cvc: 'stripeErrors.incorrectCvc',
  incorrect_number: 'stripeErrors.incorrectNumber',
  invalid_number: 'stripeErrors.incorrectNumber',
  card_declined: 'stripeErrors.declined',
  generic_decline: 'stripeErrors.declined',
  do_not_honor: 'stripeErrors.declined',
  lost_card: 'stripeErrors.declined',
  stolen_card: 'stripeErrors.declined',
  fraudulent: 'stripeErrors.declined',
  authentication_required: 'stripeErrors.authentication',
  payment_intent_authentication_failure: 'stripeErrors.authentication',
  setup_intent_authentication_failure: 'stripeErrors.authentication',
  payment_intent_unexpected_state: 'stripeErrors.changed',
  setup_intent_unexpected_state: 'stripeErrors.changed',
};

/** One plain line for an error from Stripe's sheet. */
export function stripeErrorLine(error: SheetError | null | undefined): string {
  if (error?.code === 'Timeout') return t('stripeErrors.timeout');
  // The decline reason is the more precise of the two.
  for (const code of [error?.declineCode, error?.stripeErrorCode]) {
    const key = code ? BY_CODE[code] : undefined;
    if (key) return t(key);
  }
  return t('stripeErrors.generic');
}
