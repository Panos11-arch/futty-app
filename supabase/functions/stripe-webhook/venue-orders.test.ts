// stripe-webhook, orders from a venue's menu (P3a; spec 13 "In-app orders
// from the venue's menu"): an order is paid only from the verified
// payment_intent.succeeded, with Stripe's real fee, once; a failed or
// cancelled payment marks it failed (nothing owed); paid after the player's
// spot went, it goes straight back in full; a dispute tells the founders.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import type Stripe from 'npm:stripe@^22';
import { createDbFake } from '../_shared/db-fake.ts';
import { intent } from '../_shared/intent-fixtures.ts';
import { createStripeFake } from '../_shared/stripe-fake.ts';
import { handleVenueOrderEvent } from './venue-orders.ts';

function event(type: string, object: Record<string, unknown>) {
  return { id: 'evt_1', type, created: 1794225600, data: { object } } as unknown as Stripe.Event;
}

const metadata = { kind: 'venue_order', venue_order_id: 'o1', booking_id: 'b1', venue_id: 'v1', profile_id: 'p1' };

function setup() {
  const db = createDbFake();
  db.respond('venue_order_paid', { result: 'paid', order_id: 'o1' });
  db.respond('venue_order_failed', { result: 'failed' });
  db.respond('venue_order_disputed', true);
  db.respond('venue_order_refunds_due', [{ order_id: 'o1', intent_id: 'pi_o1', amount_cents: 533 }]);
  db.respond('venue_order_refunded', true);
  const stripe = createStripeFake();
  stripe.respond('refunds.create', { id: 're_o1', status: 'succeeded' });
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test("paid: €5.33 taken, Stripe's real €0.33 fee, found by the intent or the order", async () => {
  const { db, stripe, deps } = setup();
  const paid = intent('pi_o1', 'succeeded', { amount: 533, stripeFee: 33, captureMethod: 'automatic', metadata });
  stripe.respond('paymentIntents.retrieve', paid);

  strictEqual(await handleVenueOrderEvent(event('payment_intent.succeeded', paid), deps), true);

  const [retrieve] = stripe.callsTo('paymentIntents.retrieve');
  deepStrictEqual(retrieve.params, { expand: ['latest_charge.balance_transaction'] }, 'the real fee');
  deepStrictEqual(db.callsTo('venue_order_paid')[0].args, {
    p_intent_id: 'pi_o1', p_amount_cents: 533, p_stripe_fee_cents: 33, p_order_id: 'o1',
  });
  strictEqual(stripe.callsTo('refunds.create').length, 0, 'no money moves back');
});

Deno.test('the same event twice: the database answers duplicate and nothing else happens', async () => {
  const { db, stripe, deps } = setup();
  const paid = intent('pi_o1', 'succeeded', { amount: 533, stripeFee: 33, captureMethod: 'automatic', metadata });
  stripe.respond('paymentIntents.retrieve', paid);
  db.respond('venue_order_paid', { result: 'duplicate' });
  strictEqual(await handleVenueOrderEvent(event('payment_intent.succeeded', paid), deps), true);
  strictEqual(stripe.callsTo('refunds.create').length, 0);
});

Deno.test('paid after his spot went: all of it back to the card at once, keyed by the order', async () => {
  const { db, stripe, deps } = setup();
  const paid = intent('pi_o1', 'succeeded', { amount: 533, stripeFee: 33, captureMethod: 'automatic', metadata });
  stripe.respond('paymentIntents.retrieve', paid);
  db.respond('venue_order_paid', { result: 'refund_due', order_id: 'o1' });
  strictEqual(await handleVenueOrderEvent(event('payment_intent.succeeded', paid), deps), true);
  const [refund] = stripe.callsTo('refunds.create');
  strictEqual(refund.params?.amount, 533);
  strictEqual(refund.idempotencyKey, 'venue-order-refund-o1');
  strictEqual(db.callsTo('venue_order_refunded').length, 1);
});

Deno.test('failed or cancelled: the order failed', async () => {
  for (const type of ['payment_intent.payment_failed', 'payment_intent.canceled']) {
    const { db, deps } = setup();
    strictEqual(await handleVenueOrderEvent(event(type, { id: 'pi_o1', metadata }), deps), true);
    deepStrictEqual(db.callsTo('venue_order_failed')[0].args, { p_intent_id: 'pi_o1' });
  }
});

Deno.test("any other event on an order's payment: handled, nothing done", async () => {
  const { db, deps } = setup();
  strictEqual(await handleVenueOrderEvent(event('payment_intent.created', { id: 'pi_o1', metadata }), deps), true);
  strictEqual(db.calls.length, 0);
});

Deno.test("not an order's: left to the other handlers", async () => {
  const { db, deps } = setup();
  strictEqual(await handleVenueOrderEvent(event('payment_intent.succeeded', { id: 'pi_x', metadata: { kind: 'credit_purchase' } }), deps), false);
  strictEqual(await handleVenueOrderEvent(event('payment_intent.succeeded', { id: 'pi_x' }), deps), false);
  strictEqual(await handleVenueOrderEvent(event('charge.refunded', { id: 'ch_1', payment_intent: 'pi_o1' }), deps), false);
  strictEqual(await handleVenueOrderEvent(event('charge.dispute.created', { id: 'dp_1', payment_intent: null }), deps), false);
  strictEqual(db.calls.length, 0);
  db.respond('venue_order_disputed', false);
  strictEqual(await handleVenueOrderEvent(event('charge.dispute.created', { id: 'dp_1', payment_intent: 'pi_x', amount: 1 }), deps), false);
});

Deno.test("a dispute on an order's payment: the founders are told", async () => {
  const { db, deps } = setup();
  strictEqual(await handleVenueOrderEvent(event('charge.dispute.created', { id: 'dp_1', payment_intent: { id: 'pi_o1' }, amount: 533 }), deps), true);
  deepStrictEqual(db.callsTo('venue_order_disputed')[0].args, { p_intent_id: 'pi_o1', p_dispute_id: 'dp_1', p_amount_cents: 533 });
});
