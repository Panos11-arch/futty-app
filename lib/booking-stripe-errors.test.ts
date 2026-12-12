import { i18n } from '@/lib/i18n';

import { stripeErrorLine } from './booking-stripe-errors';

afterEach(async () => {
  await i18n.changeLanguage('en');
});

// The re-check's error, as the sheet returns it after the 15-minute release
// cancelled the PaymentIntent.
const CANCELLED_INTENT = {
  code: 'Failed',
  stripeErrorCode: 'payment_intent_unexpected_state',
  message:
    "This PaymentIntent's payment_method could not be updated because it has a status of canceled. You may only update the payment_method of a PaymentIntent with one of the following statuses: requires_payment_method, requires_confirmation, requires_action.",
};

describe('stripeErrorLine', () => {
  it("never Stripe's own text: the re-check's cancelled intent is a plain line", async () => {
    expect(stripeErrorLine(CANCELLED_INTENT)).toBe('This payment changed. Tap Pay to try again.');
    await i18n.changeLanguage('el');
    expect(stripeErrorLine(CANCELLED_INTENT)).toBe('Η πληρωμή άλλαξε. Πάτα «Πληρωμή» για να ξαναδοκιμάσεις.');
  });

  it('the decline reason first, then the error code', () => {
    expect(stripeErrorLine({ code: 'Failed', stripeErrorCode: 'card_declined', declineCode: 'insufficient_funds' })).toBe(
      'Not enough money on this card. Try another card.',
    );
    expect(stripeErrorLine({ code: 'Failed', stripeErrorCode: 'card_declined' })).toBe('Your card was declined. Try another card.');
    expect(stripeErrorLine({ code: 'Failed', stripeErrorCode: 'expired_card' })).toBe('This card has expired. Try another card.');
    expect(stripeErrorLine({ code: 'Failed', stripeErrorCode: 'incorrect_cvc' })).toBe('The security code is wrong. Check it and try again.');
    expect(stripeErrorLine({ code: 'Failed', stripeErrorCode: 'incorrect_number' })).toBe('The card number is wrong. Check it and try again.');
    expect(stripeErrorLine({ code: 'Failed', stripeErrorCode: 'payment_intent_authentication_failure' })).toBe(
      "Your bank didn't confirm the payment. Try again.",
    );
  });

  it('a timeout, an unknown code or nothing at all: the plain fallback', () => {
    expect(stripeErrorLine({ code: 'Timeout', message: 'Timed out' })).toBe('The payment took too long. Try again.');
    expect(stripeErrorLine({ code: 'Failed', stripeErrorCode: 'api_key_expired', message: 'Raw English' })).toBe(
      "The payment didn't go through. Try again.",
    );
    expect(stripeErrorLine({ code: 'Failed', message: 'No such payment_intent' })).toBe("The payment didn't go through. Try again.");
    expect(stripeErrorLine(null)).toBe("The payment didn't go through. Try again.");
  });
});
