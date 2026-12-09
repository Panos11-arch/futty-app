import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict';
import { createDbFake } from './db-fake.ts';
import { intent } from './intent-fixtures.ts';
import { idempotencyKeys } from './money.ts';
import { captureRouletaShare, type DueRouletaHold, placeRouletaHold } from './rouleta.ts';
import { createStripeFake, stripeError } from './stripe-fake.ts';

const due: DueRouletaHold = {
  share_id: 's1',
  booking_id: 'b1',
  profile_id: 'p1',
  amount_cents: 1200,
  stripe_customer_id: 'cus_1',
  stripe_payment_method_id: 'pm_1',
  attempts: 0,
};

function setup() {
  const db = createDbFake();
  db.respond('la_rouleta_hold_placed', { result: 'held', share_id: 's1' });
  db.respond('la_rouleta_hold_failed', { result: 'failed', notified: true });
  db.respond('la_rouleta_hold_errored', null);
  db.respond('share_captured', { result: 'captured' });
  for (const fn of ['record_money_movement', 'money_release_done', 'queue_money_release']) db.respond(fn, null);
  const stripe = createStripeFake();
  stripe.respond('paymentIntents.cancel', (call: { id?: string }) => ({ id: call.id, status: 'canceled' }));
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

Deno.test('P4a keys: a La Rouleta hold per card and attempt, one capture per share', () => {
  strictEqual(idempotencyKeys.rouletaHold('s1', 'pm_1', 1), 'rouleta-hold-s1-pm_1-attempt-1');
  strictEqual(
    new Set([
      idempotencyKeys.rouletaHold('s1', 'pm_1', 1),
      idempotencyKeys.rouletaHold('s1', 'pm_2', 1),
      idempotencyKeys.rouletaHold('s1', 'pm_1', 2),
    ]).size,
    3,
    'a new card or a new attempt is a new request',
  );
  strictEqual(idempotencyKeys.rouletaCapture('s1'), 'rouleta-capture-s1');
});

Deno.test('a La Rouleta hold: €12.00 held off-session, uncaptured, keyed on the share, recorded', async () => {
  const { db, stripe, deps } = setup();
  stripe.respond('paymentIntents.create', intent('pi_1', 'requires_capture', { amount: 1200 }));
  strictEqual(await placeRouletaHold(deps, due), 'held');
  const [create] = stripe.callsTo('paymentIntents.create');
  deepStrictEqual(create.params, {
    amount: 1200, currency: 'eur', customer: 'cus_1', payment_method: 'pm_1', off_session: true, confirm: true,
    capture_method: 'manual', metadata: { kind: 'rouleta_hold', share_id: 's1', booking_id: 'b1' },
  });
  strictEqual(create.idempotencyKey, 'rouleta-hold-s1-pm_1-attempt-1');
  deepStrictEqual(db.callsTo('la_rouleta_hold_placed')[0].args, { p_share_id: 's1', p_intent_id: 'pi_1', p_amount_cents: 1200 });
});

Deno.test('a card that says no: a failed hold, recorded with the reason (the player is told once by the database)', async () => {
  const { db, stripe, deps } = setup();
  stripe.fail('paymentIntents.create', stripeError({ type: 'StripeCardError', code: 'card_declined' }));
  strictEqual(await placeRouletaHold(deps, { ...due, attempts: 1 }), 'failed');
  strictEqual(stripe.callsTo('paymentIntents.create')[0].idempotencyKey, 'rouleta-hold-s1-pm_1-attempt-2', 'a retry is a new attempt');
  deepStrictEqual(db.callsTo('la_rouleta_hold_failed')[0].args, { p_share_id: 's1', p_intent_id: null, p_error: 'card_declined' });
});

Deno.test('3-D Secure needed: failed, and the intent left behind is cancelled so it can never hold money', async () => {
  const { db, stripe, deps } = setup();
  stripe.respond('paymentIntents.create', intent('pi_2', 'requires_action', { amount: 1200 }));
  stripe.respond('paymentIntents.retrieve', intent('pi_2', 'requires_action', { amount: 1200 }));
  strictEqual(await placeRouletaHold(deps, due), 'failed');
  deepStrictEqual(db.callsTo('la_rouleta_hold_failed')[0].args, { p_share_id: 's1', p_intent_id: 'pi_2', p_error: 'requires_action' });
  strictEqual(stripe.callsTo('paymentIntents.cancel')[0].id, 'pi_2');
});

Deno.test('no answer from Stripe: backs off without telling the player', async () => {
  const { db, stripe, deps } = setup();
  stripe.fail('paymentIntents.create', stripeError({ type: 'StripeConnectionError', statusCode: 500 }));
  strictEqual(await placeRouletaHold(deps, due), 'retry');
  strictEqual(db.callsTo('la_rouleta_hold_failed').length, 0);
  strictEqual(db.callsTo('la_rouleta_hold_errored')[0].args.p_share_id, 's1');
});

Deno.test('held after the La Rouleta was cancelled: the hold is released at once', async () => {
  const { db, stripe, deps } = setup();
  db.respond('la_rouleta_hold_placed', { result: 'release', reason: 'booking_cancelled' });
  stripe.respond('paymentIntents.create', intent('pi_3', 'requires_capture', { amount: 1200 }));
  stripe.respond('paymentIntents.retrieve', intent('pi_3', 'requires_capture', { amount: 1200 }));
  strictEqual(await placeRouletaHold(deps, due), 'released');
  strictEqual(stripe.callsTo('paymentIntents.cancel')[0].id, 'pi_3');
});

Deno.test('confirmation: only the fixed share is taken from the hold (€8.57 of €12.00), with Stripe\'s fee', async () => {
  const { db, stripe, deps } = setup();
  stripe.respond('paymentIntents.capture', intent('pi_1', 'succeeded', { amount: 857, stripeFee: 38 }));
  const capture = { share_id: 's1', booking_id: 'b1', stripe_payment_intent_id: 'pi_1', amount_cents: 857 };
  strictEqual(await captureRouletaShare(deps, capture), 'captured');
  const [call] = stripe.callsTo('paymentIntents.capture');
  strictEqual(call.id, 'pi_1');
  deepStrictEqual(call.params, { amount_to_capture: 857, expand: ['latest_charge.balance_transaction'] });
  strictEqual(call.idempotencyKey, 'rouleta-capture-s1');
  deepStrictEqual(db.callsTo('share_captured')[0].args, { p_share_id: 's1', p_amount_cents: 857, p_stripe_fee_cents: 38 });
});

Deno.test('a capture already taken by a run whose recording failed is looked up and recorded once', async () => {
  const { db, stripe, deps } = setup();
  stripe.fail('paymentIntents.capture', stripeError({ code: 'payment_intent_unexpected_state' }));
  stripe.respond('paymentIntents.retrieve', intent('pi_1', 'succeeded', { amount: 1200 }));
  const capture = { share_id: 's1', booking_id: 'b1', stripe_payment_intent_id: 'pi_1', amount_cents: 1200 };
  strictEqual(await captureRouletaShare(deps, capture), 'captured');
  strictEqual(db.callsTo('share_captured')[0].args.p_amount_cents, 1200);

  const other = setup();
  other.stripe.fail('paymentIntents.capture', stripeError({ code: 'charge_expired_for_capture' }));
  other.stripe.respond('paymentIntents.retrieve', intent('pi_1', 'canceled'));
  await rejects(captureRouletaShare(other.deps, capture), /Fake Stripe error/, 'a hold that is gone fails and is retried');
  strictEqual(other.db.callsTo('share_captured').length, 0);
});

Deno.test('taken while the La Rouleta was being cancelled: refunded at once', async () => {
  const { db, stripe, deps } = setup();
  db.respond('share_captured', { result: 'refund', reason: 'booking_cancelled' });
  stripe.respond('paymentIntents.capture', intent('pi_1', 'succeeded', { amount: 1200 }));
  stripe.respond('paymentIntents.retrieve', intent('pi_1', 'succeeded', { amount: 1200 }));
  for (const fn of ['record_intent_capture', 'record_intent_refund']) db.respond(fn, true);
  stripe.respond('refunds.create', { id: 're_1', status: 'succeeded', amount: 1200 });
  const capture = { share_id: 's1', booking_id: 'b1', stripe_payment_intent_id: 'pi_1', amount_cents: 1200 };
  strictEqual(await captureRouletaShare(deps, capture), 'refunded');
  strictEqual(stripe.callsTo('refunds.create').length, 1);
});
