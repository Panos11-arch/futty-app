// create-credit-purchase (R7b; spec 13 "Credit pays the service fee; adding
// credit"): a player adds credit at one venue. The database checks the rules
// (on, €10 to €200, a venue that sells credit, no debt) for the verified
// caller; the payment is the amount the database accepted, charged at once
// to Futty, no fee, with the card saved for later. The credit itself is
// issued only by the verified webhook.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import { createStripeFake } from '../_shared/stripe-fake.ts';
import { createCreditPurchase } from './handler.ts';

const caller = { id: 'p1', email: 'p1@futty.test' };
const started = {
  purchase_id: 'cp1', amount_cents: 5000, venue_id: 'v1', venue_name: 'Nuevo Campo', stripe_customer_id: 'cus_1',
};

function setup(overrides: Record<string, unknown> = {}, livemode = false) {
  const db = createDbFake();
  db.respond('start_credit_purchase', { ...started, ...overrides });
  db.respond('attach_credit_purchase_intent', null);
  db.respond('set_stripe_customer', null);
  const stripe = createStripeFake();
  stripe.respond('paymentIntents.create', (call: { params?: Record<string, unknown> }) =>
    ({ id: 'pi_new', status: 'requires_payment_method', amount: call.params?.amount, client_secret: 'pi_new_secret' }));
  stripe.respond('paymentIntents.cancel', { id: 'pi_new', status: 'canceled' });
  stripe.respond('customers.create', { id: 'cus_new' });
  stripe.respond('ephemeralKeys.create', { id: 'ephkey_1', secret: 'ek_secret_1' });
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe, livemode } };
}

Deno.test('starts the purchase as the caller, then one payment for it, keyed by the purchase row', async () => {
  const { db, stripe, deps } = setup();
  const result = await createCreditPurchase(deps, caller, { venueId: 'v1', amountCents: 5000 });

  deepStrictEqual(result, {
    status: 200,
    body: {
      purchaseId: 'cp1', clientSecret: 'pi_new_secret', customerId: 'cus_1', ephemeralKey: 'ek_secret_1',
      amountCents: 5000, venueName: 'Nuevo Campo',
    },
  });
  deepStrictEqual(db.callsTo('start_credit_purchase')[0].args, {
    p_profile_id: 'p1', p_venue_id: 'v1', p_amount_cents: 5000, p_livemode: false,
  });

  const create = stripe.callsTo('paymentIntents.create')[0];
  strictEqual(create.params?.amount, 5000, "the database's amount: no service fee, no discount");
  strictEqual(create.params?.currency, 'eur');
  strictEqual(create.params?.customer, 'cus_1');
  strictEqual(create.params?.capture_method, undefined, 'charged at once, not held');
  strictEqual(create.params?.setup_future_usage, 'off_session', 'the card is saved for later');
  deepStrictEqual(create.params?.automatic_payment_methods, { enabled: true }, 'card, Apple Pay or Google Pay');
  strictEqual(create.params?.transfer_data, undefined, 'no Connect transfer: the venue is paid by run-payouts');
  strictEqual(create.params?.application_fee_amount, undefined);
  deepStrictEqual(create.params?.metadata, { kind: 'credit_purchase', purchase_id: 'cp1', venue_id: 'v1', profile_id: 'p1' });
  strictEqual(create.idempotencyKey, 'credit-purchase-cp1');

  deepStrictEqual(db.callsTo('attach_credit_purchase_intent')[0].args, {
    p_purchase_id: 'cp1', p_profile_id: 'p1', p_intent_id: 'pi_new',
  });
  const key = stripe.callsTo('ephemeralKeys.create')[0];
  deepStrictEqual(key.params, { customer: 'cus_1' });
  strictEqual(key.idempotencyKey, 'credit-purchase-key-cp1');
  strictEqual(typeof key.options?.apiVersion, 'string', 'ephemeral keys pin the API version');
});

Deno.test('live keys: the database checks the venue can be paid in live mode', async () => {
  const { db, deps } = setup({}, true);
  await createCreditPurchase(deps, caller, { venueId: 'v1', amountCents: 2000 });
  strictEqual(db.callsTo('start_credit_purchase')[0].args.p_livemode, true);
});

Deno.test('a player without a Stripe customer gets one first, keyed by the player', async () => {
  const { db, stripe, deps } = setup({ stripe_customer_id: null });
  const result = await createCreditPurchase(deps, caller, { venueId: 'v1', amountCents: 5000 });
  strictEqual(stripe.callsTo('customers.create')[0].idempotencyKey, 'customer-p1');
  deepStrictEqual(db.callsTo('set_stripe_customer')[0].args, { p_profile_id: 'p1', p_customer_id: 'cus_new' });
  strictEqual(stripe.callsTo('paymentIntents.create')[0].params?.customer, 'cus_new');
  strictEqual((result.body as { customerId: string }).customerId, 'cus_new');
});

Deno.test('the database refusing is passed through, with no Stripe call', async () => {
  const cases: [string, number][] = [
    ['credit_purchase_disabled', 403],
    ['credit_amount_invalid', 400],
    ['venue_not_found', 404],
    ['venue_not_selling_credit', 409],
    ['player_in_debt', 409],
  ];
  for (const [error, status] of cases) {
    const { db, stripe, deps } = setup();
    db.fail('start_credit_purchase', error);
    deepStrictEqual(await createCreditPurchase(deps, caller, { venueId: 'v1', amountCents: 5000 }), { status, body: { error } });
    strictEqual(stripe.calls.length, 0, `${error}: nothing at Stripe`);
  }
});

Deno.test('a venue and a whole number of cents are needed; anything else never reaches the database', async () => {
  for (const body of [{ amountCents: 5000 }, { venueId: '', amountCents: 5000 }, { venueId: 'v1' },
                      { venueId: 'v1', amountCents: 50.5 }, { venueId: 'v1', amountCents: '5000' }]) {
    const { db, deps } = setup();
    const result = await createCreditPurchase(deps, caller, body as never);
    strictEqual(result.status, 400, JSON.stringify(body));
    strictEqual(db.callsTo('start_credit_purchase').length, 0);
  }
});

Deno.test('the purchase changing meanwhile: its payment is cancelled at once and the refusal passed through', async () => {
  const { db, stripe, deps } = setup();
  db.fail('attach_credit_purchase_intent', 'purchase_not_started');
  const result = await createCreditPurchase(deps, caller, { venueId: 'v1', amountCents: 5000 });
  deepStrictEqual(result, { status: 409, body: { error: 'purchase_not_started' } });
  const cancel = stripe.callsTo('paymentIntents.cancel')[0];
  strictEqual(cancel.id, 'pi_new');
  strictEqual(cancel.idempotencyKey, 'cancel-pi_new');
  strictEqual(stripe.callsTo('ephemeralKeys.create').length, 0);
});

Deno.test('a Stripe error that is not ours to explain is thrown (index.ts answers 500)', async () => {
  const { stripe, deps } = setup();
  stripe.fail('paymentIntents.create', new Error('network'));
  let thrown = false;
  try {
    await createCreditPurchase(deps, caller, { venueId: 'v1', amountCents: 5000 });
  } catch {
    thrown = true;
  }
  strictEqual(thrown, true);
});
