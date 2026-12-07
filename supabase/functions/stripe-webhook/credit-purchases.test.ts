// stripe-webhook, credit purchases (R7b; spec 13 "Credit pays the service
// fee; adding credit"): the credit is issued only from the verified
// payment_intent.succeeded, with Stripe's real fee (the venue's), once; a
// failed or cancelled payment marks the purchase failed. C1: a refund or a
// dispute goes to its database function. A duplicate event changes nothing.
import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict';
import type Stripe from 'npm:stripe@^22';
import { createDbFake } from '../_shared/db-fake.ts';
import { intent } from '../_shared/intent-fixtures.ts';
import { createStripeFake } from '../_shared/stripe-fake.ts';
import { disputeFeeCents, handleCreditPurchaseEvent } from './credit-purchases.ts';

function event(type: string, object: Record<string, unknown>) {
  return { id: 'evt_1', type, created: 1794225600, data: { object } } as unknown as Stripe.Event;
}

const metadata = { kind: 'credit_purchase', purchase_id: 'cp1', venue_id: 'v1', profile_id: 'p1' };

function setup() {
  const db = createDbFake();
  db.respond('credit_purchase_paid', { result: 'paid', credit_id: 'c1' });
  db.respond('credit_purchase_failed', { result: 'failed' });
  db.respond('credit_purchase_money_alert', true);
  const stripe = createStripeFake();
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test("paid: the credit is issued with the amount taken and Stripe's real fee, found by the intent or the purchase", async () => {
  const { db, stripe, deps } = setup();
  const paid = intent('pi_cp1', 'succeeded', { amount: 5000, stripeFee: 100, captureMethod: 'automatic', metadata });
  stripe.respond('paymentIntents.retrieve', paid);

  strictEqual(await handleCreditPurchaseEvent(event('payment_intent.succeeded', paid), deps), true);

  const [retrieve] = stripe.callsTo('paymentIntents.retrieve');
  strictEqual(retrieve.id, 'pi_cp1');
  deepStrictEqual(retrieve.params, { expand: ['latest_charge.balance_transaction'] }, 'the real fee, from the balance transaction');
  deepStrictEqual(db.callsTo('credit_purchase_paid')[0].args, {
    p_intent_id: 'pi_cp1', p_amount_cents: 5000, p_stripe_fee_cents: 100, p_purchase_id: 'cp1',
  });
});

Deno.test('the same event twice: the database answers duplicate and nothing else happens', async () => {
  const { db, stripe, deps } = setup();
  const paid = intent('pi_cp1', 'succeeded', { amount: 5000, stripeFee: 100, captureMethod: 'automatic', metadata });
  stripe.respond('paymentIntents.retrieve', paid);
  db.respond('credit_purchase_paid', { result: 'duplicate', credit_id: 'c1' });
  strictEqual(await handleCreditPurchaseEvent(event('payment_intent.succeeded', paid), deps), true);
  strictEqual(db.callsTo('credit_purchase_paid').length, 1);
  strictEqual(stripe.callsTo('refunds.create').length, 0, 'no money moves here');
});

Deno.test("Stripe's fee not attached yet: nothing recorded, the webhook fails so Stripe sends it again", async () => {
  const { db, stripe, deps } = setup();
  const early = intent('pi_cp1', 'succeeded', { amount: 5000, captureMethod: 'automatic', metadata, balance: false });
  stripe.respond('paymentIntents.retrieve', early);
  await rejects(() => handleCreditPurchaseEvent(event('payment_intent.succeeded', early), deps));
  strictEqual(db.callsTo('credit_purchase_paid').length, 0);
});

Deno.test('failed or cancelled: the purchase is marked failed; no credit', async () => {
  for (const type of ['payment_intent.payment_failed', 'payment_intent.canceled']) {
    const { db, deps } = setup();
    const failed = intent('pi_cp1', type === 'payment_intent.canceled' ? 'canceled' : 'requires_payment_method', { metadata });
    strictEqual(await handleCreditPurchaseEvent(event(type, failed), deps), true, type);
    deepStrictEqual(db.callsTo('credit_purchase_failed')[0].args, { p_intent_id: 'pi_cp1' });
    strictEqual(db.callsTo('credit_purchase_paid').length, 0);
  }
});

Deno.test('held (never: it is charged at once): nothing to do', async () => {
  const { db, deps } = setup();
  const held = intent('pi_cp1', 'requires_capture', { metadata });
  strictEqual(await handleCreditPurchaseEvent(event('payment_intent.amount_capturable_updated', held), deps), true);
  strictEqual(db.calls.length, 0);
});

// ---- C1: refunds and disputes (spec 13, "Refunds and disputes on bought credit") ----

const charge = (refunded: number, intentId: string | null = 'pi_cp1') =>
  ({ id: 'ch_1', object: 'charge', payment_intent: intentId, amount: 5000, amount_refunded: refunded });
const dispute = (status: string, intentId: string | null = 'pi_cp1') =>
  ({ id: 'dp_1', object: 'dispute', payment_intent: { id: intentId }, charge: 'ch_1', amount: 5000, status, reason: 'fraudulent' });
const lostDispute = {
  id: 'dp_1', object: 'dispute', status: 'lost', amount: 5000,
  // The withdrawal (Stripe's €20.00 fee), nothing given back.
  balance_transactions: [{ id: 'txn_1', amount: -7000, fee: 2000 }],
};

Deno.test('charge.refunded: Stripe\'s total so far goes to the database, which applies only what is new', async () => {
  const { db, stripe, deps } = setup();
  db.respond('credit_purchase_refunded', { result: 'refunded', refunded_cents: 2000, taken_back_cents: 2000 });
  strictEqual(await handleCreditPurchaseEvent(event('charge.refunded', charge(2000)), deps), true);
  deepStrictEqual(db.callsTo('credit_purchase_refunded')[0].args, {
    p_intent_id: 'pi_cp1', p_charge_id: 'ch_1', p_refunded_total_cents: 2000,
  });
  strictEqual(stripe.calls.length, 0, 'nothing at Stripe: the refund was made in the dashboard');
  strictEqual(db.callsTo('credit_purchase_money_alert').length, 0, 'not only an alert any more');
});

Deno.test('charge.refunded twice, then an older one: each is passed on, the database answers duplicate', async () => {
  const { db, deps } = setup();
  db.respond('credit_purchase_refunded', { result: 'duplicate' });
  for (const refunded of [3000, 3000, 1000]) {
    strictEqual(await handleCreditPurchaseEvent(event('charge.refunded', charge(refunded)), deps), true, `${refunded}`);
  }
  deepStrictEqual(db.callsTo('credit_purchase_refunded').map((c) => c.args.p_refunded_total_cents), [3000, 3000, 1000]);
  strictEqual(db.calls.length, 3, 'nothing else');
});

Deno.test('charge.dispute.created: the credit is frozen', async () => {
  const { db, stripe, deps } = setup();
  db.respond('credit_purchase_dispute_opened', { result: 'frozen', on_hold_cents: 4000 });
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.created', dispute('needs_response')), deps), true);
  deepStrictEqual(db.callsTo('credit_purchase_dispute_opened')[0].args, {
    p_intent_id: 'pi_cp1', p_dispute_id: 'dp_1', p_amount_cents: 5000,
  });
  strictEqual(stripe.calls.length, 0);

  db.respond('credit_purchase_dispute_opened', { result: 'duplicate' });
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.created', dispute('needs_response')), deps), true,
    'repeated: the database answers duplicate');
});

Deno.test('charge.dispute.closed, won: unfrozen; no fee is read', async () => {
  const { db, stripe, deps } = setup();
  db.respond('credit_purchase_dispute_closed', { result: 'won', released_cents: 4000 });
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.closed', dispute('won')), deps), true);
  deepStrictEqual(db.callsTo('credit_purchase_dispute_closed')[0].args, {
    p_intent_id: 'pi_cp1', p_dispute_id: 'dp_1', p_status: 'won', p_amount_cents: 5000, p_fee_cents: null,
  });
  strictEqual(stripe.calls.length, 0);
});

Deno.test("charge.dispute.closed, lost: Stripe's fee from the dispute's balance transactions", async () => {
  const { db, stripe, deps } = setup();
  stripe.respond('disputes.retrieve', lostDispute);
  db.respond('credit_purchase_dispute_closed', { result: 'lost', taken_back_cents: 4000, dispute_fee_cents: 2000 });
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.closed', dispute('lost')), deps), true);
  strictEqual(stripe.callsTo('disputes.retrieve')[0].id, 'dp_1', 'read from Stripe');
  deepStrictEqual(db.callsTo('credit_purchase_dispute_closed')[0].args, {
    p_intent_id: 'pi_cp1', p_dispute_id: 'dp_1', p_status: 'lost', p_amount_cents: 5000, p_fee_cents: 2000,
  });
});

Deno.test('a fee Stripe gave back counts against; a negative total is refused', async () => {
  const { stripe } = setup();
  stripe.respond('disputes.retrieve', { ...lostDispute, balance_transactions: [{ fee: 2000 }, { fee: -500 }] });
  strictEqual(await disputeFeeCents(stripe.stripe, 'dp_1'), 1500);
  stripe.respond('disputes.retrieve', { ...lostDispute, balance_transactions: [{ fee: -500 }] });
  await rejects(() => disputeFeeCents(stripe.stripe, 'dp_1'));
  stripe.respond('disputes.retrieve', { ...lostDispute, balance_transactions: [] });
  strictEqual(await disputeFeeCents(stripe.stripe, 'dp_1'), 0);
});

Deno.test('out of order: closed before created, then created; each goes to the database, which keeps it right', async () => {
  const { db, stripe, deps } = setup();
  stripe.respond('disputes.retrieve', lostDispute);
  db.respond('credit_purchase_dispute_closed', { result: 'lost', taken_back_cents: 4000, dispute_fee_cents: 2000 });
  db.respond('credit_purchase_dispute_opened', { result: 'duplicate' });
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.closed', dispute('lost')), deps), true);
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.created', dispute('needs_response')), deps), true);
  deepStrictEqual(db.calls.map((c) => c.fn), ['credit_purchase_dispute_closed', 'credit_purchase_dispute_opened']);
});

Deno.test('a purchase not paid in our books yet: the database refuses and the webhook fails, so Stripe retries', async () => {
  const { db, deps } = setup();
  db.fail('credit_purchase_refunded', 'purchase_not_paid');
  await rejects(() => handleCreditPurchaseEvent(event('charge.refunded', charge(5000)), deps));
});

Deno.test("a refund or dispute that isn't a purchase's: left to the existing handlers", async () => {
  const { db, stripe, deps } = setup();
  db.respond('credit_purchase_refunded', { result: 'unknown' });
  db.respond('credit_purchase_dispute_opened', { result: 'unknown' });
  db.respond('credit_purchase_dispute_closed', { result: 'unknown' });
  strictEqual(await handleCreditPurchaseEvent(event('charge.refunded', charge(680, 'pi_share')), deps), false);
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.created', dispute('needs_response', 'pi_share')), deps), false);
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.closed', dispute('won', 'pi_share')), deps), false);
  strictEqual(await handleCreditPurchaseEvent(event('charge.refunded', charge(680, null)), deps), false);
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.created', { ...dispute('won'), payment_intent: null }), deps), false);
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.closed', { ...dispute('lost'), payment_intent: null }), deps), false);
  strictEqual(db.calls.length, 3, 'no intent: nothing asked');
  strictEqual(stripe.calls.length, 0);
});

Deno.test('any other payment or event: not handled here', async () => {
  const { db, deps } = setup();
  const share = intent('pi_share', 'succeeded', { metadata: { kind: 'share', share_id: 's1' } });
  strictEqual(await handleCreditPurchaseEvent(event('payment_intent.succeeded', share), deps), false);
  strictEqual(await handleCreditPurchaseEvent(event('payment_intent.payment_failed', share), deps), false);
  strictEqual(await handleCreditPurchaseEvent(event('account.updated', { id: 'acct_1' }), deps), false);
  strictEqual(db.calls.length, 0);
});
