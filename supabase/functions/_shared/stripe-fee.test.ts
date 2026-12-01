// Stripe's fee on a payment (docs/specs/13-payments-bookings.md: "the fee
// recorded when the payment was taken (from its balance transaction)").
// Stripe can attach the balance transaction a moment after the charge, and a
// create or capture replayed under the same idempotency key returns the
// stored response, still without it: the fee is read again with a retrieve,
// and never guessed.
import { rejects, strictEqual } from 'node:assert/strict';
import { intent } from './intent-fixtures.ts';
import { errorText, stripeFeeCents, StripeFeeNotReady } from './release.ts';
import { createStripeFake } from './stripe-fake.ts';

type Intent = Parameters<typeof stripeFeeCents>[1];
const asIntent = (value: unknown) => value as Intent;

Deno.test('the fee on the balance transaction Stripe returned: no other call', async () => {
  const fake = createStripeFake();
  strictEqual(await stripeFeeCents(fake.stripe, asIntent(intent('pi_1', 'succeeded', { stripeFee: 35 }))), 35);
  strictEqual(fake.calls.length, 0);
});

Deno.test('no balance transaction yet: the intent is retrieved with it expanded, and its fee used', async () => {
  const fake = createStripeFake();
  fake.respond('paymentIntents.retrieve', intent('pi_1', 'succeeded', { stripeFee: 35 }));

  const fee = await stripeFeeCents(fake.stripe, asIntent(intent('pi_1', 'succeeded', { balance: false })));

  strictEqual(fee, 35);
  const [retrieve] = fake.callsTo('paymentIntents.retrieve');
  strictEqual(retrieve.id, 'pi_1');
  strictEqual(JSON.stringify(retrieve.params), JSON.stringify({ expand: ['latest_charge.balance_transaction'] }));
  strictEqual(retrieve.idempotencyKey, undefined, 'a retrieve is never a replay');
});

Deno.test('a charge not expanded (only its id) is retrieved too', async () => {
  const fake = createStripeFake();
  fake.respond('paymentIntents.retrieve', intent('pi_1', 'succeeded', { stripeFee: 41 }));
  const bare = { ...intent('pi_1', 'succeeded'), latest_charge: 'ch_pi_1' };

  strictEqual(await stripeFeeCents(fake.stripe, asIntent(bare)), 41);
});

Deno.test('a balance transaction given only by its id is retrieved too', async () => {
  const fake = createStripeFake();
  fake.respond('paymentIntents.retrieve', intent('pi_1', 'succeeded', { stripeFee: 41 }));
  const bare = intent('pi_1', 'succeeded');
  (bare.latest_charge as { balance_transaction: unknown }).balance_transaction = 'txn_1';

  strictEqual(await stripeFeeCents(fake.stripe, asIntent(bare)), 41);
});

Deno.test('still missing after the retrieve: "fee not ready", never 0 or a guess', async () => {
  const fake = createStripeFake();
  fake.respond('paymentIntents.retrieve', intent('pi_1', 'succeeded', { balance: false }));

  const err = await stripeFeeCents(fake.stripe, asIntent(intent('pi_1', 'succeeded', { balance: false }))).then(
    () => null,
    (e: unknown) => e,
  );

  strictEqual(err instanceof StripeFeeNotReady, true);
  strictEqual((err as StripeFeeNotReady).intentId, 'pi_1');
  strictEqual(errorText(err), 'stripe_fee_not_ready: pi_1');
  strictEqual(fake.callsTo('paymentIntents.retrieve').length, 1, 'one retrieve, no loop');
});

Deno.test('a fee that is not a whole number of cents is not a fee: not ready', async () => {
  const fake = createStripeFake();
  const odd = intent('pi_1', 'succeeded');
  (odd.latest_charge as { balance_transaction: { fee: unknown } }).balance_transaction.fee = null;
  fake.respond('paymentIntents.retrieve', odd);

  await rejects(stripeFeeCents(fake.stripe, asIntent(odd)), StripeFeeNotReady);
});

Deno.test("Stripe's real fee of 0 is a fee", async () => {
  const fake = createStripeFake();
  strictEqual(await stripeFeeCents(fake.stripe, asIntent(intent('pi_1', 'succeeded', { stripeFee: 0 }))), 0);
});

Deno.test('the retrieve failing is thrown as it is (the caller keeps the intent: money moved)', async () => {
  const fake = createStripeFake();
  fake.fail('paymentIntents.retrieve', new Error('connection reset'));

  await rejects(stripeFeeCents(fake.stripe, asIntent(intent('pi_1', 'succeeded', { balance: false }))), /connection reset/);
});
