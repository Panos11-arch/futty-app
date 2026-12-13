// run-payment-jobs' parts of moving a booking to another format (spec 13,
// moving bookings, section 4; worked examples E, F and G).
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from './db-fake.ts';
import { intent } from './intent-fixtures.ts';
import { createStripeFake, stripeError } from './stripe-fake.ts';
import { expireMoveFormatCharges, runMoveFormatCharges, runMoveFormatRefunds } from './move-format.ts';

const due = {
  move_id: 'm1', booking_id: 'b1', share_id: 's1', profile_id: 'p1', amount_cents: 4180, fee_cents: 180,
  stripe_customer_id: 'cus_1', stripe_payment_method_id: 'pm_1', previous_intent_id: null, attempts: 0,
};

function setup() {
  const db = createDbFake();
  db.respond('move_format_charges_due', [due]);
  db.respond('move_format_charge_sent', true);
  db.respond('move_format_charge_needs_booker', true);
  db.respond('move_format_charge_errored', true);
  db.respond('move_format_expired_due', []);
  db.respond('move_format_expired', true);
  db.respond('move_format_refunds_due', []);
  db.respond('move_format_refund_done', true);
  db.respond('move_format_refund_failed', true);
  const stripe = createStripeFake();
  stripe.respond('paymentIntents.create', (call: { params?: Record<string, unknown> }) =>
    intent('pi_m1', 'succeeded', { amount: call.params?.amount as number, captureMethod: 'automatic' }));
  stripe.respond('paymentIntents.cancel', (call: { id?: string }) => ({ id: call.id, status: 'canceled' }));
  stripe.respond('refunds.create', { id: 're_m1', status: 'succeeded', amount: 4000 });
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test('E: €41.80 charged off-session to the card he paid with, keyed on the booking and move', async () => {
  const { db, stripe, deps } = setup();

  deepStrictEqual(await runMoveFormatCharges(deps), { sent: 1, booker: 0, retry: 0 });

  const [create] = stripe.callsTo('paymentIntents.create');
  deepStrictEqual(create.params, {
    amount: 4180,
    currency: 'eur',
    customer: 'cus_1',
    payment_method: 'pm_1',
    off_session: true,
    confirm: true,
    metadata: { kind: 'move_format_charge', move_id: 'm1', booking_id: 'b1', profile_id: 'p1', fee_cents: '180' },
  });
  strictEqual(create.idempotencyKey, 'move-format-charge-b1-m1');
  deepStrictEqual(db.callsTo('move_format_charge_sent')[0].args, { p_move_id: 'm1', p_intent_id: 'pi_m1' });
  strictEqual(db.callsTo('booking_move_format_paid').length, 0, 'the booking moves only from the webhook');
});

Deno.test('F: 3-D Secure, or the card said no, or no saved card: the booker pays in the app', async () => {
  {
    const { db, stripe, deps } = setup();
    stripe.respond('paymentIntents.create', intent('pi_3ds', 'requires_action', { amount: 4180 }));
    deepStrictEqual(await runMoveFormatCharges(deps), { sent: 0, booker: 1, retry: 0 });
    deepStrictEqual(db.callsTo('move_format_charge_needs_booker')[0].args,
      { p_move_id: 'm1', p_intent_id: 'pi_3ds', p_error: 'requires_action' });
  }
  {
    const { db, stripe, deps } = setup();
    stripe.fail('paymentIntents.create', Object.assign(
      stripeError({ type: 'StripeCardError', code: 'card_declined', statusCode: 402 }),
      { raw: { type: 'StripeCardError', code: 'card_declined', payment_intent: { id: 'pi_declined' } } },
    ));
    deepStrictEqual(await runMoveFormatCharges(deps), { sent: 0, booker: 1, retry: 0 });
    deepStrictEqual(db.callsTo('move_format_charge_needs_booker')[0].args,
      { p_move_id: 'm1', p_intent_id: 'pi_declined', p_error: 'card_declined' });
  }
  {
    const { db, stripe, deps } = setup();
    db.respond('move_format_charges_due', [{ ...due, stripe_payment_method_id: null }]);
    deepStrictEqual(await runMoveFormatCharges(deps), { sent: 0, booker: 1, retry: 0 });
    strictEqual(stripe.calls.length, 0);
    strictEqual(db.callsTo('move_format_charge_needs_booker')[0].args.p_error, 'no_saved_card');
  }
});

Deno.test('no answer from Stripe: backs off; the next run asks what happened to the earlier try', async () => {
  {
    const { db, stripe, deps } = setup();
    stripe.fail('paymentIntents.create', stripeError({ type: 'StripeConnectionError', message: 'timeout', statusCode: 500 }));
    deepStrictEqual(await runMoveFormatCharges(deps), { sent: 0, booker: 0, retry: 1 });
    deepStrictEqual(db.callsTo('move_format_charge_errored')[0].args,
      { p_move_id: 'm1', p_intent_id: null, p_error: 'timeout' });
  }
  for (const [status, outcome] of [['processing', 'sent'], ['requires_action', 'booker']] as const) {
    const { stripe, deps, db } = setup();
    db.respond('move_format_charges_due', [{ ...due, previous_intent_id: 'pi_old' }]);
    stripe.respond('paymentIntents.retrieve', intent('pi_old', status, { amount: 4180 }));
    const summary = await runMoveFormatCharges(deps);
    strictEqual(summary[outcome], 1, status);
    strictEqual(stripe.callsTo('paymentIntents.create').length, 0, `${status}: never charged twice`);
  }
  {
    const { stripe, deps, db } = setup();
    db.respond('move_format_charges_due', [{ ...due, previous_intent_id: 'pi_old' }]);
    stripe.respond('paymentIntents.retrieve', intent('pi_old', 'canceled', { amount: 4180 }));
    deepStrictEqual(await runMoveFormatCharges(deps), { sent: 1, booker: 0, retry: 0 }, 'cancelled: charged afresh');
  }
  {
    const { stripe, deps, db } = setup();
    db.respond('move_format_charges_due', [{ ...due, previous_intent_id: 'pi_old' }]);
    stripe.fail('paymentIntents.retrieve', stripeError({ type: 'StripeConnectionError', message: 'down', statusCode: 500 }));
    deepStrictEqual(await runMoveFormatCharges(deps), { sent: 0, booker: 0, retry: 1 });
    strictEqual(db.callsTo('move_format_charge_errored')[0].args.p_intent_id, 'pi_old');
  }
  {
    const { deps, db } = setup();
    db.fail('move_format_charge_sent', 'db down');
    deepStrictEqual(await runMoveFormatCharges(deps), { sent: 0, booker: 0, retry: 1 }, 'one failing never stops the run');
  }
});

Deno.test('F: unpaid by the deadline, its payment is cancelled at Stripe, then the change expires', async () => {
  const { db, stripe, deps } = setup();
  db.respond('move_format_expired_due', [
    { move_id: 'm1', booking_id: 'b1', intent_id: 'pi_3ds' },
    { move_id: 'm2', booking_id: 'b2', intent_id: null },
    { move_id: 'm3', booking_id: 'b3', intent_id: 'pi_paid' },
    { move_id: 'm4', booking_id: 'b4', intent_id: 'pi_gone' },
  ]);
  stripe.respond('paymentIntents.retrieve', (call: { id?: string }) =>
    intent(call.id!, call.id === 'pi_paid' ? 'succeeded' : call.id === 'pi_gone' ? 'canceled' : 'requires_action'));

  deepStrictEqual(await expireMoveFormatCharges(deps), { expired: 3, failed: 0 });

  const cancel = stripe.callsTo('paymentIntents.cancel');
  deepStrictEqual(cancel.map((c) => c.id), ['pi_3ds']);
  strictEqual(cancel[0].idempotencyKey, 'cancel-pi_3ds');
  deepStrictEqual(db.callsTo('move_format_expired').map((c) => c.args.p_move_id), ['m1', 'm2', 'm4'],
    'one paid meanwhile is left to its webhook');

  const failing = setup();
  failing.db.respond('move_format_expired_due', [{ move_id: 'm1', booking_id: 'b1', intent_id: 'pi_3ds' }]);
  failing.stripe.fail('paymentIntents.retrieve', stripeError({ message: 'down' }));
  deepStrictEqual(await expireMoveFormatCharges(failing.deps), { expired: 0, failed: 1 });
  strictEqual(failing.db.callsTo('move_format_expired').length, 0, 'never expired before its payment is cancelled');
});

Deno.test('G: €40.00 back to the booker\'s card, keyed on the booking and move, recorded once', async () => {
  const { db, stripe, deps } = setup();
  db.respond('move_format_refunds_due', [
    { move_id: 'm1', booking_id: 'b1', share_id: 's1', stripe_intent_id: 'pi_g', amount_cents: 4000 },
  ]);

  deepStrictEqual(await runMoveFormatRefunds(deps), { refunded: 1, failed: 0 });

  const [refund] = stripe.callsTo('refunds.create');
  deepStrictEqual(refund.params, {
    payment_intent: 'pi_g', amount: 4000, metadata: { kind: 'move_format_refund', move_id: 'm1', booking_id: 'b1' },
  });
  strictEqual(refund.idempotencyKey, 'move-format-refund-b1-m1');
  deepStrictEqual(db.callsTo('move_format_refund_done')[0].args,
    { p_move_id: 'm1', p_refund_id: 're_m1', p_amount_cents: 4000 });
});

Deno.test('G: a refund Stripe refuses is tried again later; a failure to record that is only logged', async () => {
  const { db, stripe, deps } = setup();
  db.respond('move_format_refunds_due', [
    { move_id: 'm1', booking_id: 'b1', share_id: 's1', stripe_intent_id: 'pi_g', amount_cents: 4000 },
  ]);
  stripe.respond('refunds.create', { id: 're_bad', status: 'failed', amount: 4000 });
  deepStrictEqual(await runMoveFormatRefunds(deps), { refunded: 0, failed: 1 });
  deepStrictEqual(db.callsTo('move_format_refund_failed')[0].args, { p_move_id: 'm1', p_error: 'refund_failed: re_bad' });
  strictEqual(db.callsTo('move_format_refund_done').length, 0);

  db.fail('move_format_refund_failed', 'db down');
  deepStrictEqual(await runMoveFormatRefunds(deps), { refunded: 0, failed: 1 });
});
