// create-order-payment (P3a; spec 13 "In-app orders from the venue's
// menu"): a player with a booking at the venue that Cyprus day orders from
// its menu. The database prices the basket from the venue's menu only (any
// price the app sends is ignored) and refuses what can't be ordered; the
// service fee is the smallest whole-cent amount that covers Stripe's fee on
// the whole payment (_shared/money.ts), checked again by the database. One
// payment for the total, keyed by the order row; the order is paid only by
// the verified webhook.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import { createStripeFake } from '../_shared/stripe-fake.ts';
import { createOrderPayment } from './handler.ts';

const caller = { id: 'p1', email: 'p1@futty.test' };
const quote = { venue_id: 'v1', items_cents: 500, service_fee_cents: 33, total_cents: 533 };
const started = { ...quote, order_id: 'o1', venue_name: 'Nuevo Campo', stripe_customer_id: 'cus_1' };
const body = { bookingId: 'b1', timing: 'before_kickoff', items: [{ itemId: 'i1', quantity: 2 }] };

function setup(overrides: Record<string, unknown> = {}, livemode = false) {
  const db = createDbFake();
  db.respond('venue_order_quote_at', { ...quote, ...overrides });
  db.respond('start_venue_order', { ...started, ...overrides });
  db.respond('attach_venue_order_intent', null);
  db.respond('set_stripe_customer', null);
  const stripe = createStripeFake();
  stripe.respond('paymentIntents.create', (call: { params?: Record<string, unknown> }) =>
    ({ id: 'pi_new', status: 'requires_payment_method', amount: call.params?.amount, client_secret: 'pi_new_secret' }));
  stripe.respond('paymentIntents.cancel', { id: 'pi_new', status: 'canceled' });
  stripe.respond('customers.create', { id: 'cus_new' });
  stripe.respond('ephemeralKeys.create', { id: 'ephkey_1', secret: 'ek_secret_1' });
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe, livemode } };
}

Deno.test('€5.00 of items: the fee €0.33, one payment of €5.33 keyed by the order row', async () => {
  const { db, stripe, deps } = setup();
  const result = await createOrderPayment(deps, caller, body);

  deepStrictEqual(result, {
    status: 200,
    body: {
      orderId: 'o1', clientSecret: 'pi_new_secret', customerId: 'cus_1', ephemeralKey: 'ek_secret_1',
      itemsCents: 500, serviceFeeCents: 33, totalCents: 533, venueName: 'Nuevo Campo',
    },
  });
  const items = [{ item_id: 'i1', quantity: 2 }];
  const [quoted] = db.callsTo('venue_order_quote_at');
  strictEqual(quoted.args.p_booking_id, 'b1');
  strictEqual(quoted.args.p_profile_id, 'p1', 'as the verified caller');
  deepStrictEqual(quoted.args.p_items, items);
  deepStrictEqual(db.callsTo('start_venue_order')[0].args, {
    p_profile_id: 'p1', p_booking_id: 'b1', p_timing: 'before_kickoff', p_items: items, p_fee_cents: 33, p_livemode: false,
  });

  const create = stripe.callsTo('paymentIntents.create')[0];
  strictEqual(create.params?.amount, 533, "the database's total");
  strictEqual(create.params?.currency, 'eur');
  strictEqual(create.params?.customer, 'cus_1');
  strictEqual(create.params?.capture_method, undefined, 'charged at once');
  deepStrictEqual(create.params?.automatic_payment_methods, { enabled: true });
  strictEqual(create.params?.transfer_data, undefined, 'the venue is paid with its booking\'s payout');
  deepStrictEqual(create.params?.metadata, {
    kind: 'venue_order', venue_order_id: 'o1', booking_id: 'b1', venue_id: 'v1', profile_id: 'p1',
  });
  strictEqual(create.idempotencyKey, 'venue-order-o1');
  deepStrictEqual(db.callsTo('attach_venue_order_intent')[0].args, { p_order_id: 'o1', p_profile_id: 'p1', p_intent_id: 'pi_new' });
  const key = stripe.callsTo('ephemeralKeys.create')[0];
  strictEqual(key.idempotencyKey, 'venue-order-key-o1');
});

Deno.test('€7.00 of items: the fee €0.36', async () => {
  const { db, stripe, deps } = setup({ items_cents: 700, service_fee_cents: 36, total_cents: 736 });
  await createOrderPayment(deps, caller, body);
  strictEqual(db.callsTo('start_venue_order')[0].args.p_fee_cents, 36);
  strictEqual(stripe.callsTo('paymentIntents.create')[0].params?.amount, 736);
});

Deno.test('a price the app sends is never passed on', async () => {
  const { db, deps } = setup();
  await createOrderPayment(deps, caller, {
    ...body,
    items: [{ itemId: 'i1', quantity: 2, priceCents: 1, price_cents: 1 }],
    totalCents: 1,
    serviceFeeCents: 0,
  } as never);
  deepStrictEqual(db.callsTo('start_venue_order')[0].args.p_items, [{ item_id: 'i1', quantity: 2 }]);
  strictEqual(db.callsTo('start_venue_order')[0].args.p_fee_cents, 33, 'the fee from the server\'s items total');
});

Deno.test('a new customer is made once, keyed by the player, when he has none', async () => {
  const { stripe, db, deps } = setup({ stripe_customer_id: null });
  const result = await createOrderPayment(deps, caller, body);
  strictEqual(result.body.customerId, 'cus_new');
  strictEqual(stripe.callsTo('customers.create')[0].idempotencyKey, 'customer-p1');
  deepStrictEqual(db.callsTo('set_stripe_customer')[0].args, { p_profile_id: 'p1', p_customer_id: 'cus_new' });
});

Deno.test('a bad body: refused before the database', async () => {
  for (const [bad, error] of [
    [{ ...body, bookingId: undefined }, 'booking_required'],
    [{ ...body, timing: 'half_time' }, 'invalid_timing'],
    [{ ...body, items: [] }, 'invalid_items'],
    [{ ...body, items: 'i1' }, 'invalid_items'],
    [{ ...body, items: [{ itemId: 'i1', quantity: 0 }] }, 'invalid_items'],
    [{ ...body, items: [{ itemId: 'i1', quantity: 1.5 }] }, 'invalid_items'],
    [{ ...body, items: [{ quantity: 1 }] }, 'invalid_items'],
    [{ ...body, items: [null] }, 'invalid_items'],
  ] as const) {
    const { db, stripe, deps } = setup();
    deepStrictEqual(await createOrderPayment(deps, caller, bad as never), { status: 400, body: { error } });
    strictEqual(db.calls.length, 0);
    strictEqual(stripe.calls.length, 0);
  }
});

Deno.test('the database refusing: its reason, no payment', async () => {
  for (const [reason, status] of [
    ['no_booking_today', 409],
    ['not_in_booking', 403],
    ['item_not_found', 404],
    ['item_inactive', 409],
    ['alcohol_not_sold_in_app', 409],
    ['order_too_small', 400],
  ] as const) {
    const { db, stripe, deps } = setup();
    db.fail('venue_order_quote_at', reason);
    deepStrictEqual(await createOrderPayment(deps, caller, body), { status, body: { error: reason } });
    strictEqual(stripe.calls.length, 0, reason);
  }
});

Deno.test('the database disagreeing on the fee (fee_mismatch): no payment', async () => {
  const { db, stripe, deps } = setup();
  db.fail('start_venue_order', 'fee_mismatch');
  deepStrictEqual(await createOrderPayment(deps, caller, body), { status: 409, body: { error: 'fee_mismatch' } });
  strictEqual(stripe.calls.length, 0);
});

Deno.test('the order gone before the payment is attached: the payment is cancelled, never paid', async () => {
  const { db, stripe, deps } = setup();
  db.fail('attach_venue_order_intent', 'order_not_started');
  deepStrictEqual(await createOrderPayment(deps, caller, body), { status: 409, body: { error: 'order_not_started' } });
  const cancel = stripe.callsTo('paymentIntents.cancel')[0];
  strictEqual(cancel.id, 'pi_new');
  strictEqual(cancel.idempotencyKey, 'cancel-pi_new');
  strictEqual(stripe.callsTo('ephemeralKeys.create').length, 0);
});

Deno.test('an error that isn\'t the database\'s refusal is thrown', async () => {
  const { stripe, deps } = setup();
  stripe.fail('paymentIntents.create', new Error('network') as never);
  let thrown = false;
  try {
    await createOrderPayment(deps, caller, body);
  } catch {
    thrown = true;
  }
  strictEqual(thrown, true);
});
