// R7b: a credit purchase not paid within 30 minutes expires (run-payment-
// jobs). Its payment is cancelled at Stripe first, keyed by the intent; one
// going through or done is left to the webhook, which issues the credit.
// No credit is ever issued here.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from './db-fake.ts';
import { createStripeFake, stripeError } from './stripe-fake.ts';
import { expireCreditPurchases } from './credit-purchases.ts';

function setup(due: unknown[], statuses: Record<string, string> = {}) {
  const db = createDbFake();
  db.respond('credit_purchases_to_expire', due);
  db.respond('credit_purchase_expired', true);
  const stripe = createStripeFake();
  stripe.respond('paymentIntents.retrieve', (call: { id?: string }) =>
    ({ id: call.id, status: statuses[call.id ?? ''] ?? 'requires_payment_method' }));
  stripe.respond('paymentIntents.cancel', (call: { id?: string }) => ({ id: call.id, status: 'canceled' }));
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test('an unpaid purchase: its payment is cancelled, keyed by the intent, then it expires', async () => {
  const { db, stripe, deps } = setup([{ purchase_id: 'cp1', intent_id: 'pi_1' }, { purchase_id: 'cp2', intent_id: null }]);
  deepStrictEqual(await expireCreditPurchases(deps), { expired: 2, paying: 0, failed: 0 });
  const [cancel] = stripe.callsTo('paymentIntents.cancel');
  strictEqual(cancel.id, 'pi_1');
  strictEqual(cancel.idempotencyKey, 'cancel-pi_1');
  deepStrictEqual(db.callsTo('credit_purchase_expired').map((c) => c.args), [{ p_purchase_id: 'cp1' }, { p_purchase_id: 'cp2' }]);
  strictEqual(stripe.callsTo('paymentIntents.retrieve').length, 1, 'no intent: nothing to ask Stripe');
});

Deno.test('a payment going through or done is left to the webhook; one cancelled already just expires', async () => {
  const { db, stripe, deps } = setup(
    [{ purchase_id: 'cp1', intent_id: 'pi_ok' }, { purchase_id: 'cp2', intent_id: 'pi_proc' }, { purchase_id: 'cp3', intent_id: 'pi_gone' }],
    { pi_ok: 'succeeded', pi_proc: 'processing', pi_gone: 'canceled' },
  );
  deepStrictEqual(await expireCreditPurchases(deps), { expired: 1, paying: 2, failed: 0 });
  strictEqual(stripe.callsTo('paymentIntents.cancel').length, 0);
  deepStrictEqual(db.callsTo('credit_purchase_expired').map((c) => c.args.p_purchase_id), ['cp3']);
});

Deno.test('Stripe refusing the cancel (it was just paid): not expired, tried again next run; the others still go', async () => {
  const { db, stripe, deps } = setup([{ purchase_id: 'cp1', intent_id: 'pi_1' }, { purchase_id: 'cp2', intent_id: 'pi_2' }]);
  stripe.respond('paymentIntents.cancel', (call: { id?: string }) => {
    if (call.id === 'pi_1') throw stripeError({ code: 'payment_intent_unexpected_state' });
    return { id: call.id, status: 'canceled' };
  });
  deepStrictEqual(await expireCreditPurchases(deps), { expired: 1, paying: 0, failed: 1 });
  deepStrictEqual(db.callsTo('credit_purchase_expired').map((c) => c.args.p_purchase_id), ['cp2']);
});

Deno.test('expired by another run meanwhile: not counted twice', async () => {
  const { db, deps } = setup([{ purchase_id: 'cp1', intent_id: null }]);
  db.respond('credit_purchase_expired', false);
  deepStrictEqual(await expireCreditPurchases(deps), { expired: 0, paying: 0, failed: 0 });
});
