import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict';
import { createStripeFake, stripeError } from './stripe-fake.ts';

Deno.test('records the method, params and idempotency key of each call', async () => {
  const fake = createStripeFake();
  fake.respond('refunds.create', { id: 're_1', status: 'succeeded' });

  const refund = await fake.stripe.refunds.create(
    { payment_intent: 'pi_1' },
    { idempotencyKey: 'refund-share-s1' },
  );

  strictEqual(refund.id, 're_1');
  deepStrictEqual(fake.calls, [{
    method: 'refunds.create',
    params: { payment_intent: 'pi_1' },
    idempotencyKey: 'refund-share-s1',
    options: { idempotencyKey: 'refund-share-s1' },
  }]);
});

Deno.test('records the id of id-first methods', async () => {
  const fake = createStripeFake();
  fake.respond('paymentIntents.capture', (call: { id?: string }) => ({ id: call.id, status: 'succeeded' }));

  const intent = await fake.stripe.paymentIntents.capture(
    'pi_2',
    { amount_to_capture: 680 },
    { idempotencyKey: 'capture-pi_2' },
  );

  strictEqual(intent.status, 'succeeded');
  deepStrictEqual(
    fake.callsTo('paymentIntents.capture').map(({ id, idempotencyKey, params }) => ({ id, idempotencyKey, params })),
    [{ id: 'pi_2', idempotencyKey: 'capture-pi_2', params: { amount_to_capture: 680 } }],
  );
});

Deno.test('throws scripted Stripe errors', async () => {
  const fake = createStripeFake();
  fake.fail('paymentIntents.capture', stripeError({ type: 'StripeCardError', code: 'card_declined' }));

  await rejects(fake.stripe.paymentIntents.capture('pi_3'), { type: 'StripeCardError', code: 'card_declined' });
  strictEqual(fake.calls.length, 1);
});

Deno.test('rejects calls with nothing scripted', async () => {
  const fake = createStripeFake();

  await rejects(fake.stripe.customers.create({ email: 'a@futty.test' }), /no response scripted for customers\.create/);
});

Deno.test('a balance: balance.retrieve, and transfers from the available part', async () => {
  const fake = createStripeFake();
  fake.setBalance({ available: 7000, pending: 3000 });
  const balance = await fake.stripe.balance.retrieve();
  deepStrictEqual(balance.available, [{ amount: 7000, currency: 'eur' }]);
  deepStrictEqual(balance.pending, [{ amount: 3000, currency: 'eur' }]);

  const transfer = await fake.stripe.transfers.create({ amount: 6000, currency: 'eur', destination: 'acct_1' });
  strictEqual(transfer.id, 'tr_fake_1');
  strictEqual(transfer.amount, 6000);
  strictEqual(fake.available(), 1000);
  await rejects(
    () => fake.stripe.transfers.create({ amount: 1500, currency: 'eur', destination: 'acct_2' }),
    (err: { code?: string }) => err.code === 'balance_insufficient',
  );
  strictEqual(fake.available(), 1000, 'nothing taken by a refused transfer');
  strictEqual((await fake.stripe.balance.retrieve()).available[0].amount, 1000, 'the balance follows');
});

Deno.test('a repeated idempotency key replays the stored response, as Stripe does, and moves nothing', async () => {
  const fake = createStripeFake();
  let captures = 0;
  fake.respond('paymentIntents.capture', (call: { id?: string }) => ({ id: call.id, status: 'succeeded', n: (captures += 1) }));

  const first = await fake.stripe.paymentIntents.capture('pi_1', {}, { idempotencyKey: 'capture-share-s1' });
  const again = await fake.stripe.paymentIntents.capture('pi_1', {}, { idempotencyKey: 'capture-share-s1' });
  await fake.stripe.paymentIntents.capture('pi_1', {}, { idempotencyKey: 'other-key' });

  deepStrictEqual(again, first);
  strictEqual(captures, 2, 'the replay never reached the handler');
  deepStrictEqual(fake.callsTo('paymentIntents.capture').map((c) => c.replayed), [undefined, true, undefined]);
  strictEqual(fake.made('paymentIntents.capture').length, 2);
});

Deno.test('a failed call is not stored: the same key is tried again', async () => {
  const fake = createStripeFake();
  fake.fail('refunds.create', stripeError({ code: 'api_error' }));
  await rejects(fake.stripe.refunds.create({ payment_intent: 'pi_1' }, { idempotencyKey: 'refund-pi_1-680' }));
  fake.respond('refunds.create', { id: 're_1' });
  strictEqual((await fake.stripe.refunds.create({ payment_intent: 'pi_1' }, { idempotencyKey: 'refund-pi_1-680' })).id, 're_1');
  strictEqual(fake.made('refunds.create').length, 2);
});
