// P3a: an order's refunds at Stripe and the unpaid orders' expiry
// (docs/specs/13-payments-bookings.md, "In-app orders from the venue's menu").
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from './db-fake.ts';
import { createStripeFake, stripeError } from './stripe-fake.ts';
import { expireVenueOrders, runOrderRefunds } from './venue-orders.ts';

const due = (id: string, amount = 533) => ({ order_id: id, intent_id: `pi_${id}`, amount_cents: amount });

function setup(refunds: unknown[] = [], expiring: unknown[] = [], statuses: Record<string, string> = {}) {
  const db = createDbFake();
  db.respond('venue_order_refunds_due', refunds);
  db.respond('venue_order_refunded', true);
  db.respond('venue_order_refund_failed', null);
  db.respond('venue_orders_to_expire', expiring);
  db.respond('venue_order_expired', true);
  const stripe = createStripeFake();
  stripe.respond('refunds.create', (call: { params?: Record<string, unknown> }) =>
    ({ id: `re_${String(call.params?.payment_intent).slice(3)}`, status: 'succeeded', amount: call.params?.amount }));
  stripe.respond('paymentIntents.retrieve', (call: { id?: string }) =>
    ({ id: call.id, status: statuses[call.id ?? ''] ?? 'requires_payment_method' }));
  stripe.respond('paymentIntents.cancel', (call: { id?: string }) => ({ id: call.id, status: 'canceled' }));
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test('every refund due goes to the card, keyed by the order, then is recorded with its amount', async () => {
  const { db, stripe, deps } = setup([due('o1'), due('o2', 483)]);
  deepStrictEqual(await runOrderRefunds(deps), { refunded: 2, failed: 0 });
  const [first, second] = stripe.callsTo('refunds.create');
  deepStrictEqual(first.params, { payment_intent: 'pi_o1', amount: 533, metadata: { kind: 'venue_order_refund', venue_order_id: 'o1' } });
  strictEqual(first.idempotencyKey, 'venue-order-refund-o1');
  strictEqual(second.params?.amount, 483, 'window 2: what the order says, €0.50 kept');
  deepStrictEqual(db.callsTo('venue_order_refunded').map((c) => c.args), [
    { p_order_id: 'o1', p_refund_id: 're_o1', p_amount_cents: 533 },
    { p_order_id: 'o2', p_refund_id: 're_o2', p_amount_cents: 483 },
  ]);
  deepStrictEqual(db.callsTo('venue_order_refunds_due')[0].args, { p_order_id: null, p_booking_id: null });
});

Deno.test('one order, or one booking\'s orders', async () => {
  const { db, deps } = setup([due('o1')]);
  await runOrderRefunds(deps, { orderId: 'o1' });
  await runOrderRefunds(deps, { bookingId: 'b1' });
  deepStrictEqual(db.callsTo('venue_order_refunds_due').map((c) => c.args), [
    { p_order_id: 'o1', p_booking_id: null },
    { p_order_id: null, p_booking_id: 'b1' },
  ]);
});

Deno.test('Stripe refusing: recorded, tried again next run; the others still go', async () => {
  const { db, stripe, deps } = setup([due('o1'), due('o2')]);
  stripe.respond('refunds.create', (call: { params?: Record<string, unknown> }) => {
    if (call.params?.payment_intent === 'pi_o1') throw stripeError({ code: 'card_declined', message: 'nope' });
    return { id: 're_o2', status: 'succeeded' };
  });
  deepStrictEqual(await runOrderRefunds(deps), { refunded: 1, failed: 1 });
  strictEqual(db.callsTo('venue_order_refund_failed')[0].args.p_order_id, 'o1');
  deepStrictEqual(db.callsTo('venue_order_refunded').map((c) => c.args.p_order_id), ['o2']);
});

Deno.test('already refunded at Stripe: that refund is recorded', async () => {
  const { db, stripe, deps } = setup([due('o1')]);
  stripe.fail('refunds.create', stripeError({ code: 'charge_already_refunded', message: 'Charge has already been refunded.' }));
  stripe.respond('refunds.list', { data: [{ id: 're_old', status: 'succeeded' }] });
  deepStrictEqual(await runOrderRefunds(deps), { refunded: 1, failed: 0 });
  deepStrictEqual(db.callsTo('venue_order_refunded')[0].args, { p_order_id: 'o1', p_refund_id: 're_old', p_amount_cents: 533 });
});

Deno.test('a failure recording the failure is only logged', async () => {
  const { db, stripe, deps } = setup([due('o1')]);
  stripe.fail('refunds.create', stripeError({ code: 'card_declined' }));
  db.fail('venue_order_refund_failed', 'db down');
  deepStrictEqual(await runOrderRefunds(deps), { refunded: 0, failed: 1 });
});

Deno.test('the list itself failing: nothing refunded, nothing thrown', async () => {
  const { db, deps } = setup();
  db.fail('venue_order_refunds_due', 'db down');
  deepStrictEqual(await runOrderRefunds(deps), { refunded: 0, failed: 1 });
});

Deno.test('an unpaid order: its payment cancelled at Stripe first, keyed by the intent, then expired', async () => {
  const { db, stripe, deps } = setup([], [{ order_id: 'o1', intent_id: 'pi_1' }, { order_id: 'o2', intent_id: null }]);
  deepStrictEqual(await expireVenueOrders(deps), { expired: 2, paying: 0, failed: 0 });
  const [cancel] = stripe.callsTo('paymentIntents.cancel');
  strictEqual(cancel.id, 'pi_1');
  strictEqual(cancel.idempotencyKey, 'cancel-pi_1');
  deepStrictEqual(db.callsTo('venue_order_expired').map((c) => c.args), [{ p_order_id: 'o1' }, { p_order_id: 'o2' }]);
});

Deno.test('a payment going through is left to the webhook; one cancelled already just expires; a failure skips it', async () => {
  const { db, stripe, deps } = setup(
    [],
    [{ order_id: 'o1', intent_id: 'pi_ok' }, { order_id: 'o2', intent_id: 'pi_gone' }, { order_id: 'o3', intent_id: 'pi_bad' }],
    { pi_ok: 'succeeded', pi_gone: 'canceled' },
  );
  stripe.respond('paymentIntents.cancel', () => {
    throw stripeError({ code: 'payment_intent_unexpected_state' });
  });
  db.respond('venue_order_expired', false);
  deepStrictEqual(await expireVenueOrders(deps), { expired: 0, paying: 1, failed: 1 });
  deepStrictEqual(db.callsTo('venue_order_expired').map((c) => c.args.p_order_id), ['o2']);
  strictEqual(stripe.callsTo('paymentIntents.cancel').length, 1);
});
