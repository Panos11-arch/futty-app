// cancel-order (P3a; spec 13 "In-app orders from the venue's menu"): the
// database decides what goes back (the free hour, the €0.50 kept until the
// cutoff, nothing after it); the refund goes to the card at once, keyed by
// the order.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import { createStripeFake, stripeError } from '../_shared/stripe-fake.ts';
import { cancelOrder } from './handler.ts';

function setup(cancelled: Record<string, unknown>) {
  const db = createDbFake();
  db.respond('venue_order_cancel', { order_id: 'o1', ...cancelled });
  db.respond('venue_order_refunds_due', [{ order_id: 'o1', intent_id: 'pi_o1', amount_cents: cancelled.refund_cents }]);
  db.respond('venue_order_refunded', true);
  db.respond('venue_order_refund_failed', null);
  const stripe = createStripeFake();
  stripe.respond('refunds.create', { id: 're_o1', status: 'succeeded' });
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test('window 2: €4.83 of €5.33 back to the card at once, as the caller', async () => {
  const { db, stripe, deps } = setup({ refund_reason: 'cancel_fee', refund_cents: 483 });
  deepStrictEqual(await cancelOrder(deps, { id: 'p1' }, { orderId: 'o1' }), {
    status: 200, body: { orderId: 'o1', refundReason: 'cancel_fee', refundCents: 483, refunded: true },
  });
  deepStrictEqual(db.callsTo('venue_order_cancel')[0].args, { p_profile_id: 'p1', p_order_id: 'o1' });
  deepStrictEqual(db.callsTo('venue_order_refunds_due')[0].args, { p_order_id: 'o1', p_booking_id: null });
  const [refund] = stripe.callsTo('refunds.create');
  strictEqual(refund.params?.amount, 483);
  strictEqual(refund.idempotencyKey, 'venue-order-refund-o1');
});

Deno.test('the free hour: all of it back', async () => {
  const { stripe, deps } = setup({ refund_reason: 'free_hour', refund_cents: 533 });
  strictEqual((await cancelOrder(deps, { id: 'p1' }, { orderId: 'o1' })).body.refundCents, 533);
  strictEqual(stripe.callsTo('refunds.create')[0].params?.amount, 533);
});

Deno.test('after the cutoff: cancelled, nothing back, nothing sent to Stripe', async () => {
  const { stripe, deps } = setup({ refund_reason: 'late', refund_cents: 0 });
  deepStrictEqual(await cancelOrder(deps, { id: 'p1' }, { orderId: 'o1' }), {
    status: 200, body: { orderId: 'o1', refundReason: 'late', refundCents: 0, refunded: null },
  });
  strictEqual(stripe.calls.length, 0);
});

Deno.test('Stripe refusing: still cancelled, the refund tried again later', async () => {
  const { db, stripe, deps } = setup({ refund_reason: 'free_hour', refund_cents: 533 });
  stripe.fail('refunds.create', stripeError({ code: 'card_declined' }));
  strictEqual((await cancelOrder(deps, { id: 'p1' }, { orderId: 'o1' })).body.refunded, false);
  strictEqual(db.callsTo('venue_order_refund_failed').length, 1);
});

Deno.test('refused: no order id, or the database\'s reason', async () => {
  const { db, deps } = setup({ refund_cents: 0 });
  deepStrictEqual(await cancelOrder(deps, { id: 'p1' }, {}), { status: 400, body: { error: 'order_required' } });
  strictEqual(db.calls.length, 0);
  for (const [reason, status] of [['order_not_found', 404], ['order_done', 409], ['order_cancelled', 409]] as const) {
    db.fail('venue_order_cancel', reason);
    deepStrictEqual(await cancelOrder(deps, { id: 'p1' }, { orderId: 'o1' }), { status, body: { error: reason } });
  }
});

Deno.test('an error that isn\'t the database\'s refusal is thrown', async () => {
  const { deps } = setup({ refund_cents: 0 });
  const failing = { ...deps, db: { rpc: () => Promise.reject(new Error('network')) } } as never;
  let thrown = false;
  try {
    await cancelOrder(failing, { id: 'p1' }, { orderId: 'o1' });
  } catch {
    thrown = true;
  }
  strictEqual(thrown, true);
});
