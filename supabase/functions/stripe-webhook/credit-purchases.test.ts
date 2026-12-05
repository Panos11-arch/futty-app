// stripe-webhook, credit purchases (R7b; spec 13 "Credit pays the service
// fee; adding credit"): the credit is issued only from the verified
// payment_intent.succeeded, with Stripe's real fee (the venue's), once; a
// failed or cancelled payment marks the purchase failed; a refund or a
// dispute only alerts the founders. A duplicate event changes nothing.
import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict';
import type Stripe from 'npm:stripe@^22';
import { createDbFake } from '../_shared/db-fake.ts';
import { intent } from '../_shared/intent-fixtures.ts';
import { createStripeFake } from '../_shared/stripe-fake.ts';
import { handleCreditPurchaseEvent } from './credit-purchases.ts';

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

Deno.test('a refund or a dispute of a purchase: an alert for the founders only', async () => {
  const refunded = setup();
  const charge = { id: 'ch_1', object: 'charge', payment_intent: 'pi_cp1', amount: 5000, amount_refunded: 5000 };
  strictEqual(await handleCreditPurchaseEvent(event('charge.refunded', charge), refunded.deps), true);
  deepStrictEqual(refunded.db.callsTo('credit_purchase_money_alert')[0].args, {
    p_intent_id: 'pi_cp1', p_what: 'refund',
    p_details: { charge_id: 'ch_1', amount_cents: 5000, refunded_cents: 5000, event_id: 'evt_1' },
  });
  strictEqual(refunded.stripe.calls.length, 0, 'nothing at Stripe');

  const disputed = setup();
  const dispute = { id: 'dp_1', object: 'dispute', payment_intent: { id: 'pi_cp1' }, charge: 'ch_1', amount: 5000, reason: 'fraudulent' };
  strictEqual(await handleCreditPurchaseEvent(event('charge.dispute.created', dispute), disputed.deps), true);
  deepStrictEqual(disputed.db.callsTo('credit_purchase_money_alert')[0].args, {
    p_intent_id: 'pi_cp1', p_what: 'dispute',
    p_details: { dispute_id: 'dp_1', charge_id: 'ch_1', amount_cents: 5000, reason: 'fraudulent', event_id: 'evt_1' },
  });
});

Deno.test("a refund or dispute that isn't a purchase's: not handled here", async () => {
  const { db, deps } = setup();
  db.respond('credit_purchase_money_alert', false);
  const charge = { id: 'ch_2', object: 'charge', payment_intent: 'pi_share', amount: 680, amount_refunded: 680 };
  strictEqual(await handleCreditPurchaseEvent(event('charge.refunded', charge), deps), false);
  const noIntent = { id: 'ch_3', object: 'charge', payment_intent: null, amount: 680, amount_refunded: 680 };
  strictEqual(await handleCreditPurchaseEvent(event('charge.refunded', noIntent), deps), false);
  strictEqual(db.callsTo('credit_purchase_money_alert').length, 1, 'no intent: nothing asked');
});

Deno.test('any other payment or event: not handled here', async () => {
  const { db, deps } = setup();
  const share = intent('pi_share', 'succeeded', { metadata: { kind: 'share', share_id: 's1' } });
  strictEqual(await handleCreditPurchaseEvent(event('payment_intent.succeeded', share), deps), false);
  strictEqual(await handleCreditPurchaseEvent(event('payment_intent.payment_failed', share), deps), false);
  strictEqual(await handleCreditPurchaseEvent(event('account.updated', { id: 'acct_1' }), deps), false);
  strictEqual(db.calls.length, 0);
});
