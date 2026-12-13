// stripe-webhook, moving a booking to a bigger format (spec 13, moving
// bookings, section 4; worked example E): the booking moves only from the
// verified payment_intent.succeeded, with Stripe's real fee, once; paid
// after the change ended, all of it goes back.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import type Stripe from 'npm:stripe@^22';
import { createDbFake } from '../_shared/db-fake.ts';
import { intent } from '../_shared/intent-fixtures.ts';
import { createStripeFake } from '../_shared/stripe-fake.ts';
import { handleMoveFormatEvent } from './move-format.ts';

function event(type: string, object: Record<string, unknown>) {
  return { id: 'evt_1', type, created: 1794225600, data: { object } } as unknown as Stripe.Event;
}

const metadata = { kind: 'move_format_charge', move_id: 'm1', booking_id: 'b1', profile_id: 'p1', fee_cents: '180' };

function setup() {
  const db = createDbFake();
  db.respond('booking_move_format_paid', { result: 'moved', booking_id: 'b1' });
  for (const fn of ['record_intent_capture', 'record_intent_refund', 'record_intent_cancelled']) db.respond(fn, true);
  db.respond('money_release_done', null);
  db.respond('queue_money_release', 'r1');
  const stripe = createStripeFake();
  stripe.respond('refunds.create', { id: 're_1', status: 'succeeded', amount: 4180 });
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test("E: €41.80 paid, Stripe's real fee, the booking moves", async () => {
  const { db, stripe, deps } = setup();
  const paid = intent('pi_m1', 'succeeded', { amount: 4180, stripeFee: 84, captureMethod: 'automatic', metadata });
  stripe.respond('paymentIntents.retrieve', paid);

  strictEqual(await handleMoveFormatEvent(event('payment_intent.succeeded', paid), deps), true);

  deepStrictEqual(stripe.callsTo('paymentIntents.retrieve')[0].params, { expand: ['latest_charge.balance_transaction'] });
  deepStrictEqual(db.callsTo('booking_move_format_paid')[0].args, {
    p_move_id: 'm1', p_intent_id: 'pi_m1', p_amount_cents: 4180, p_stripe_fee_cents: 84,
  });
  strictEqual(stripe.callsTo('refunds.create').length, 0, 'no money moves back');
});

Deno.test('paid after the change expired: all of it back, nothing moves', async () => {
  const { db, stripe, deps } = setup();
  const paid = intent('pi_m1', 'succeeded', { amount: 4180, stripeFee: 84, captureMethod: 'automatic', metadata });
  stripe.respond('paymentIntents.retrieve', paid);
  db.respond('booking_move_format_paid', { result: 'refund', booking_id: 'b1', reason: 'move_format_not_due' });

  strictEqual(await handleMoveFormatEvent(event('payment_intent.succeeded', paid), deps), true);

  const [refund] = stripe.callsTo('refunds.create');
  deepStrictEqual(refund.params, { payment_intent: 'pi_m1', amount: 4180, metadata: { booking_id: 'b1' } });
  strictEqual(db.callsTo('record_intent_refund')[0].args.p_reason, 'move_format_not_due');
});

Deno.test('a failed or cancelled payment changes nothing; other payments are not ours', async () => {
  const { db, deps } = setup();
  const failed = intent('pi_m1', 'requires_payment_method', { amount: 4180, metadata });
  strictEqual(await handleMoveFormatEvent(event('payment_intent.payment_failed', failed), deps), true);
  strictEqual(await handleMoveFormatEvent(event('payment_intent.canceled', failed), deps), true);
  strictEqual(db.calls.length, 0);

  const other = intent('pi_x', 'succeeded', { metadata: { kind: 'top_up' } });
  strictEqual(await handleMoveFormatEvent(event('payment_intent.succeeded', other), deps), false);
  strictEqual(await handleMoveFormatEvent(event('charge.refunded', { id: 'ch_1' }), deps), false);
});
