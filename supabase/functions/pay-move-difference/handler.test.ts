// pay-move-difference (spec 13, moving bookings, section 4; worked example
// F): the booker pays the difference of a move to a bigger format in the
// app when the off-session charge needed 3-D Secure or failed, before its
// deadline. The amount is the server's; the booking moves only from the
// verified webhook.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import { intent } from '../_shared/intent-fixtures.ts';
import { createStripeFake } from '../_shared/stripe-fake.ts';
import { payMoveDifference } from './handler.ts';

const caller = { id: 'p1', email: 'p1@futty.test' };

const payment = {
  move_id: 'm1', booking_id: 'b1', amount_cents: 4180, fee_cents: 180, pay_by: '2026-12-16T14:05:00Z',
  intent_id: 'pi_off', app_intent: false, stripe_customer_id: 'cus_1',
};

function setup() {
  const db = createDbFake();
  db.respond('move_format_app_payment', payment);
  db.respond('move_format_app_intent', true);
  db.respond('set_stripe_customer', null);
  for (const fn of ['record_intent_capture', 'record_intent_refund', 'record_intent_cancelled']) db.respond(fn, true);
  db.respond('money_release_done', null);
  db.respond('queue_money_release', 'r1');
  const stripe = createStripeFake();
  stripe.respond('paymentIntents.retrieve', intent('pi_off', 'requires_action', { amount: 4180 }));
  stripe.respond('paymentIntents.create', (call: { params?: Record<string, unknown> }) =>
    ({ id: 'pi_app', status: 'requires_payment_method', amount: call.params?.amount, client_secret: 'pi_app_secret' }));
  stripe.respond('paymentIntents.cancel', (call: { id?: string }) => ({ id: call.id, status: 'canceled' }));
  stripe.respond('customers.create', { id: 'cus_new' });
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test('E/F: €41.80 to pay in the app, keyed on the booking and move; the off-session try is cancelled', async () => {
  const { db, stripe, deps } = setup();

  const result = await payMoveDifference(deps, caller, { bookingId: 'b1' });

  deepStrictEqual(result, {
    status: 200,
    body: { clientSecret: 'pi_app_secret', customerId: 'cus_1', amountCents: 4180, payBy: '2026-12-16T14:05:00Z' },
  });
  deepStrictEqual(db.callsTo('move_format_app_payment')[0].args, { p_booking_id: 'b1', p_profile_id: 'p1' });
  const [cancel] = stripe.callsTo('paymentIntents.cancel');
  strictEqual(cancel.id, 'pi_off', 'the 3-D Secure try can never be paid as well');
  const [create] = stripe.callsTo('paymentIntents.create');
  deepStrictEqual(create.params, {
    amount: 4180,
    currency: 'eur',
    customer: 'cus_1',
    automatic_payment_methods: { enabled: true },
    metadata: { kind: 'move_format_charge', move_id: 'm1', booking_id: 'b1', profile_id: 'p1', fee_cents: '180' },
  });
  strictEqual(create.idempotencyKey, 'move-format-charge-b1-m1-app');
  deepStrictEqual(db.callsTo('move_format_app_intent')[0].args, { p_move_id: 'm1', p_intent_id: 'pi_app' });
});

Deno.test('opened again: the same app payment, nothing new at Stripe', async () => {
  const { db, stripe, deps } = setup();
  db.respond('move_format_app_payment', { ...payment, intent_id: 'pi_app', app_intent: true });
  stripe.respond('paymentIntents.retrieve', intent('pi_app', 'requires_payment_method', { amount: 4180 }));

  const result = await payMoveDifference(deps, caller, { bookingId: 'b1' });

  strictEqual(result.status, 200);
  strictEqual(result.body.clientSecret, 'pi_app_secret');
  strictEqual(stripe.callsTo('paymentIntents.create').length, 0);
  strictEqual(stripe.callsTo('paymentIntents.cancel').length, 0);
});

Deno.test('already paid or going through: already_paid, nothing charged twice', async () => {
  for (const status of ['succeeded', 'processing'] as const) {
    const { stripe, deps } = setup();
    stripe.respond('paymentIntents.retrieve', intent('pi_off', status, { amount: 4180 }));
    deepStrictEqual(await payMoveDifference(deps, caller, { bookingId: 'b1' }), { status: 409, body: { error: 'already_paid' } });
    strictEqual(stripe.callsTo('paymentIntents.create').length, 0, status);
    strictEqual(stripe.callsTo('paymentIntents.cancel').length, 0, status);
  }
});

Deno.test("the server's refusals: nothing to pay, its deadline passed, the off-session charge still going", async () => {
  for (const [message, status] of [['nothing_to_pay', 404], ['payment_expired', 410], ['payment_in_progress', 409]] as const) {
    const { db, stripe, deps } = setup();
    db.fail('move_format_app_payment', message);
    deepStrictEqual(await payMoveDifference(deps, caller, { bookingId: 'b1' }), { status, body: { error: message } });
    strictEqual(stripe.calls.length, 0, message);
  }
});

Deno.test('no booking named: 400; the change ended meanwhile: the new payment is cancelled', async () => {
  const { db, stripe, deps } = setup();
  deepStrictEqual(await payMoveDifference(deps, caller, {}), { status: 400, body: { error: 'booking_required' } });

  db.respond('move_format_app_intent', false);
  stripe.respond('paymentIntents.retrieve', (call: { id?: string }) =>
    intent(call.id!, call.id === 'pi_app' ? 'requires_payment_method' : 'requires_action', { amount: 4180 }));
  const result = await payMoveDifference(deps, caller, { bookingId: 'b1' });
  deepStrictEqual(result, { status: 409, body: { error: 'payment_expired' } });
  deepStrictEqual(stripe.callsTo('paymentIntents.cancel').map((c) => c.id), ['pi_off', 'pi_app']);
});

Deno.test('a booker without a Stripe customer gets one, keyed on him', async () => {
  const { db, stripe, deps } = setup();
  db.respond('move_format_app_payment', { ...payment, intent_id: null, stripe_customer_id: null });

  const result = await payMoveDifference(deps, caller, { bookingId: 'b1' });

  strictEqual(result.body.customerId, 'cus_new');
  strictEqual(stripe.callsTo('customers.create')[0].idempotencyKey, 'customer-p1');
  deepStrictEqual(db.callsTo('set_stripe_customer')[0].args, { p_profile_id: 'p1', p_customer_id: 'cus_new' });
  strictEqual(stripe.callsTo('paymentIntents.retrieve').length, 0);
});
