// refund-order (P3a; spec 13 "In-app orders from the venue's menu"): the
// venue's staff refund an order in full (items and service fee), once, not
// after its money was paid out; the venue owes Stripe's fee (the database).
// The refund goes to the card at once, keyed by the order.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import { createStripeFake, stripeError } from '../_shared/stripe-fake.ts';
import { refundOrder } from './handler.ts';

function setup() {
  const db = createDbFake();
  db.respond('venue_order_refund_by_venue', { order_id: 'o1', refund_reason: 'venue_refund', refund_cents: 533 });
  db.respond('venue_order_refunds_due', [{ order_id: 'o1', intent_id: 'pi_o1', amount_cents: 533 }]);
  db.respond('venue_order_refunded', true);
  db.respond('venue_order_refund_failed', null);
  const stripe = createStripeFake();
  stripe.respond('refunds.create', { id: 're_o1', status: 'succeeded' });
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test('the whole €5.33 back to the card, as the verified staff member', async () => {
  const { db, stripe, deps } = setup();
  deepStrictEqual(await refundOrder(deps, { id: 's1' }, { orderId: 'o1' }), {
    status: 200, body: { orderId: 'o1', refundCents: 533, refunded: true },
  });
  deepStrictEqual(db.callsTo('venue_order_refund_by_venue')[0].args, { p_profile_id: 's1', p_order_id: 'o1' });
  const [refund] = stripe.callsTo('refunds.create');
  deepStrictEqual(refund.params, { payment_intent: 'pi_o1', amount: 533, metadata: { kind: 'venue_order_refund', venue_order_id: 'o1' } });
  strictEqual(refund.idempotencyKey, 'venue-order-refund-o1');
  deepStrictEqual(db.callsTo('venue_order_refunded')[0].args, { p_order_id: 'o1', p_refund_id: 're_o1', p_amount_cents: 533 });
});

Deno.test('Stripe refusing: the refund stays due and is tried again', async () => {
  const { stripe, deps } = setup();
  stripe.fail('refunds.create', stripeError({ code: 'card_declined' }));
  strictEqual((await refundOrder(deps, { id: 's1' }, { orderId: 'o1' })).body.refunded, false);
});

Deno.test('refused: no order id; not staff; twice; after payout', async () => {
  const { db, stripe, deps } = setup();
  deepStrictEqual(await refundOrder(deps, { id: 's1' }, { orderId: 7 }), { status: 400, body: { error: 'order_required' } });
  for (const [reason, status] of [
    ['not_venue_staff', 403], ['order_not_found', 404], ['order_already_refunded', 409], ['order_paid_out', 409],
  ] as const) {
    db.fail('venue_order_refund_by_venue', reason);
    deepStrictEqual(await refundOrder(deps, { id: 'p1' }, { orderId: 'o1' }), { status, body: { error: reason } });
  }
  strictEqual(stripe.calls.length, 0, 'nothing sent to Stripe');
});

Deno.test('an error that isn\'t the database\'s refusal is thrown', async () => {
  const { deps } = setup();
  const failing = { ...deps, db: { rpc: () => Promise.reject(new Error('network')) } } as never;
  let thrown = false;
  try {
    await refundOrder(failing, { id: 's1' }, { orderId: 'o1' });
  } catch {
    thrown = true;
  }
  strictEqual(thrown, true);
});
