// The Stripe side of a cancellation: refunds after the card-or-credit
// choice, and the booker's whole-team charge across retries.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { chargeCancellationFee, runCancellationFees, runCancellationLine, runSwitchRefunds } from './cancellation.ts';
import { createDbFake } from './db-fake.ts';
import { intent } from './intent-fixtures.ts';
import { createStripeFake, stripeError } from './stripe-fake.ts';

function setup() {
  const db = createDbFake();
  for (const fn of ['record_money_movement', 'record_intent_capture', 'record_intent_refund', 'cancellation_line_refunded']) {
    db.respond(fn, true);
  }
  db.respond('money_release_done', null);
  db.respond('cancellation_claim_refund', true);
  db.respond('queue_money_release', 'r1');
  db.respond('cancellation_line_failed', { result: 'failed' });
  db.respond('cancellation_fee_paid', { result: 'paid' });
  db.respond('cancellation_fee_attempted', { result: 'failed' });
  db.respond('cancellation_line_work', []);
  db.respond('cancellation_line_card_refunded', true);
  db.respond('switch_refund_done', true);
  const stripe = createStripeFake();
  stripe.respond('paymentIntents.cancel', (c: { id?: string }) => ({ id: c.id, status: 'canceled' }));
  stripe.respond('refunds.create', (c: { params?: Record<string, unknown> }) => ({ id: 're_1', status: 'succeeded', amount: c.params?.amount }));
  return { db, stripe, deps: { db: db.db, stripe: stripe.stripe } };
}

const refund = (pi: string | null, amount = 680) => ({
  line_id: 'l1', kind: 'refund' as const, booking_id: 'b1', share_id: 's1', guarantee_id: null, stripe_intent_id: pi,
  amount_cents: amount, reason: 'venue_refund_choice', attempts: 0,
});

const fee = (extra: Record<string, unknown> = {}) => ({
  fee_id: 'f1', booking_id: 'b1', cancellation_id: 'c1', profile_id: 'p1', amount_cents: 600,
  stripe_customer_id: 'cus_1', stripe_payment_method_id: 'pm_1', attempt: 2, off_session: true, previous_intent_id: null,
  ...extra,
});

Deno.test('a card refund gives back what was taken, keyed on the intent, then closes the line', async () => {
  const { db, stripe, deps } = setup();
  stripe.respond('paymentIntents.retrieve', intent('pi_r', 'succeeded'));
  strictEqual(await runCancellationLine(deps, refund('pi_r')), true);
  deepStrictEqual(stripe.callsTo('refunds.create').map((c) => [c.params?.amount, c.idempotencyKey]), [[680, 'refund-pi_r-680']]);
  strictEqual(db.callsTo('record_intent_refund')[0].args.p_reason, 'venue_refund_choice');
  deepStrictEqual(db.callsTo('cancellation_line_refunded')[0].args, { p_line_id: 'l1', p_outcome: 'refunded' });
});

Deno.test('a refund is claimed in the database before Stripe; a line already settled is left alone', async () => {
  const { db, stripe, deps } = setup();
  db.respond('cancellation_claim_refund', false);
  strictEqual(await runCancellationLine(deps, refund('pi_r')), true);
  deepStrictEqual(db.callsTo('cancellation_claim_refund')[0].args, { p_line_id: 'l1' });
  strictEqual(stripe.calls.length, 0, 'no refund once credit was chosen');
  strictEqual(db.callsTo('cancellation_line_refunded').length, 0);
  strictEqual(db.callsTo('cancellation_line_failed').length, 0);
});

Deno.test('a share paid only with credit: nothing at Stripe, the credit goes back in the database', async () => {
  const { db, stripe, deps } = setup();
  await runCancellationLine(deps, refund(null, 0));
  strictEqual(stripe.calls.length, 0);
  deepStrictEqual(db.callsTo('cancellation_line_refunded')[0].args, { p_line_id: 'l1', p_outcome: 'nothing' });
});

Deno.test('nothing to charge (paid, or past kickoff): no Stripe call', async () => {
  const { db, stripe, deps } = setup();
  db.respond('cancellation_fee_to_charge', []);
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'none' });
  strictEqual(stripe.calls.length, 0);
});

Deno.test('a retry first checks the last try: paid after 3-D Secure, it is recorded, not charged again', async () => {
  const { db, stripe, deps } = setup();
  db.respond('cancellation_fee_to_charge', [fee({ previous_intent_id: 'pi_3ds' })]);
  stripe.respond('paymentIntents.retrieve', intent('pi_3ds', 'succeeded', { amount: 600, stripeFee: 34 }));
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'paid' });
  strictEqual(stripe.callsTo('paymentIntents.create').length, 0);
  deepStrictEqual(db.callsTo('cancellation_fee_paid')[0].args, {
    p_fee_id: 'f1', p_intent_id: 'pi_3ds', p_amount_cents: 600, p_stripe_fee_cents: 34,
  });
});

Deno.test('a retry cancels the unfinished last try first, so it can never be paid as well', async () => {
  const { stripe, deps, db } = setup();
  db.respond('cancellation_fee_to_charge', [fee({ previous_intent_id: 'pi_open' })]);
  stripe.respond('paymentIntents.retrieve', intent('pi_open', 'requires_action', { amount: 600 }));
  stripe.respond('paymentIntents.create', () => intent('pi_new', 'succeeded', { amount: 600 }));
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'paid' });
  deepStrictEqual(stripe.callsTo('paymentIntents.cancel').map((c) => c.idempotencyKey), ['cancel-pi_open']);
  const [create] = stripe.callsTo('paymentIntents.create');
  strictEqual(create.params?.off_session, true);
  strictEqual(create.idempotencyKey, 'cancel-fee-f1-attempt-2');
});

Deno.test('the last try went through while it was being cancelled: recorded as paid', async () => {
  const { stripe, deps, db } = setup();
  db.respond('cancellation_fee_to_charge', [fee({ previous_intent_id: 'pi_race' })]);
  let retrieves = 0;
  stripe.respond('paymentIntents.retrieve', () =>
    intent('pi_race', retrieves++ === 0 ? 'requires_action' : 'succeeded', { amount: 600 }));
  stripe.fail('paymentIntents.cancel', stripeError({ code: 'payment_intent_unexpected_state' }));
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'paid' });
  strictEqual(stripe.callsTo('paymentIntents.create').length, 0);
});

Deno.test('a second payment for the same charge is refunded', async () => {
  const { stripe, deps, db } = setup();
  db.respond('cancellation_fee_to_charge', [fee({ previous_intent_id: 'pi_old' })]);
  db.respond('cancellation_fee_paid', { result: 'refund', reason: 'duplicate_cancellation_fee' });
  stripe.respond('paymentIntents.retrieve', intent('pi_old', 'succeeded', { amount: 600 }));
  await chargeCancellationFee(deps, 'f1');
  deepStrictEqual(stripe.callsTo('refunds.create').map((c) => c.idempotencyKey), ['refund-pi_old-600']);
});

Deno.test('off-session, a bank asking for 3-D Secure is a failed try', async () => {
  const { stripe, deps, db } = setup();
  db.respond('cancellation_fee_to_charge', [fee()]);
  stripe.respond('paymentIntents.create', () => intent('pi_auth', 'requires_action', { amount: 600 }));
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'failed' });
  deepStrictEqual(db.callsTo('cancellation_fee_attempted')[0].args, {
    p_fee_id: 'f1', p_intent_id: 'pi_auth', p_outcome: 'failed', p_error: 'requires_action',
  });
});

Deno.test('no saved card: a failed try, theirs to fix', async () => {
  const { stripe, deps, db } = setup();
  db.respond('cancellation_fee_to_charge', [fee({ stripe_payment_method_id: null })]);
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'failed' });
  strictEqual(stripe.calls.length, 0);
  strictEqual(db.callsTo('cancellation_fee_attempted')[0].args.p_error, 'no_saved_card');
});

Deno.test('a payment still processing waits for its webhook', async () => {
  const { stripe, deps, db } = setup();
  db.respond('cancellation_fee_to_charge', [fee()]);
  stripe.respond('paymentIntents.create', () => intent('pi_proc', 'processing', { amount: 600 }));
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'processing' });
  strictEqual(db.callsTo('cancellation_fee_attempted')[0].args.p_outcome, 'error');
  db.respond('cancellation_fee_to_charge', [fee({ previous_intent_id: 'pi_proc' })]);
  stripe.respond('paymentIntents.retrieve', intent('pi_proc', 'processing', { amount: 600 }));
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'processing' });
});

Deno.test('Stripe unreachable while checking the last try: retried soon', async () => {
  const { stripe, deps, db } = setup();
  db.respond('cancellation_fee_to_charge', [fee({ previous_intent_id: 'pi_x' })]);
  stripe.fail('paymentIntents.retrieve', stripeError({ type: 'StripeConnectionError', code: 'api_connection_error' }));
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'retry' });
});

Deno.test('the job counts every outcome', async () => {
  const { stripe, deps, db } = setup();
  db.respond('cancellation_fees_due', [{ fee_id: 'f1' }, { fee_id: 'f2' }, { fee_id: 'f3' }]);
  db.respond('cancellation_fee_to_charge', (a: Record<string, unknown>) => [fee({ fee_id: a.p_fee_id })]);
  stripe.respond('paymentIntents.create', (c: { idempotencyKey?: string }) => {
    if (c.idempotencyKey!.includes('f2')) throw stripeError({ type: 'StripeCardError', code: 'card_declined' });
    if (c.idempotencyKey!.includes('f3')) throw stripeError({ type: 'StripeAPIError' });
    return intent('pi_ok', 'succeeded', { amount: 600 });
  });
  deepStrictEqual(await runCancellationFees(deps), { paid: 1, failed: 1, retry: 1 });
});

// "stripe_fee_unknown": Stripe can attach the balance transaction (the fee)
// a moment after the payment. Recorded once, with Stripe's real fee; never
// charged or captured a second time.

const capture = { ...refund('pi_1'), kind: 'capture' as const, reason: 'cancelled_late' };

Deno.test('a share captured on cancelling before Stripe attached its fee: backs off, then recorded once, never captured again', async () => {
  const { db, stripe, deps } = setup();
  db.respond('cancellation_line_captured', true);
  let captured = false;
  let feeReady = false;
  stripe.respond('paymentIntents.retrieve', () =>
    captured ? intent('pi_1', 'succeeded', { stripeFee: 35, balance: feeReady }) : intent('pi_1', 'requires_capture'));
  stripe.respond('paymentIntents.capture', () => {
    captured = true;
    return intent('pi_1', 'succeeded', { balance: false });
  });

  strictEqual(await runCancellationLine(deps, capture), false);
  deepStrictEqual(db.callsTo('cancellation_line_failed').map((c) => c.args), [{ p_line_id: 'l1', p_error: 'stripe_fee_not_ready: pi_1' }]);
  strictEqual(db.callsTo('cancellation_line_captured').length, 0, 'never recorded with a fee of 0 or a guess');

  feeReady = true;
  strictEqual(await runCancellationLine(deps, capture), true);
  deepStrictEqual(db.callsTo('cancellation_line_captured').map((c) => c.args), [{ p_line_id: 'l1', p_amount_cents: 680, p_stripe_fee_cents: 35 }]);
  strictEqual(stripe.callsTo('paymentIntents.capture').length, 1, 'never captured a second time');
});

Deno.test('the whole-team charge taken before Stripe attached its fee: looked up again, recorded once with the real fee', async () => {
  const { db, stripe, deps } = setup();
  db.respond('cancellation_fee_to_charge', [fee()]);
  stripe.respond('paymentIntents.create', intent('pi_fee', 'succeeded', { amount: 600, captureMethod: 'automatic', balance: false }));
  stripe.respond('paymentIntents.retrieve', intent('pi_fee', 'succeeded', { amount: 600, stripeFee: 34, captureMethod: 'automatic' }));

  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'paid' });
  deepStrictEqual(db.callsTo('cancellation_fee_paid').map((c) => c.args), [{
    p_fee_id: 'f1', p_intent_id: 'pi_fee', p_amount_cents: 600, p_stripe_fee_cents: 34,
  }]);
  strictEqual(db.callsTo('cancellation_fee_attempted').length, 0);
});

Deno.test('the whole-team charge, fee still not ready: its intent is saved, it backs off, and the next try records it once without charging again', async () => {
  const { db, stripe, deps } = setup();
  db.respond('cancellation_fee_to_charge', [fee()]);
  let feeReady = false;
  stripe.respond('paymentIntents.create', intent('pi_fee', 'succeeded', { amount: 600, captureMethod: 'automatic', balance: false }));
  stripe.respond('paymentIntents.retrieve', () =>
    intent('pi_fee', 'succeeded', { amount: 600, stripeFee: 34, captureMethod: 'automatic', balance: feeReady }));

  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'processing' }, 'money moved: never "failed" or "retry"');
  deepStrictEqual(db.callsTo('cancellation_fee_attempted').map((c) => c.args), [{
    p_fee_id: 'f1', p_intent_id: 'pi_fee', p_outcome: 'error', p_error: 'stripe_fee_not_ready: pi_fee',
  }]);
  strictEqual(db.callsTo('cancellation_fee_paid').length, 0, 'never recorded with a fee of 0 or a guess');

  // After the back-off the database hands it back with the saved intent.
  db.respond('cancellation_fee_to_charge', [fee({ attempt: 2, previous_intent_id: 'pi_fee' })]);
  feeReady = true;
  deepStrictEqual(await chargeCancellationFee(deps, 'f1'), { status: 'paid' });

  deepStrictEqual(db.callsTo('cancellation_fee_paid').map((c) => c.args), [{
    p_fee_id: 'f1', p_intent_id: 'pi_fee', p_amount_cents: 600, p_stripe_fee_cents: 34,
  }]);
  strictEqual(stripe.callsTo('paymentIntents.create').length, 1, 'never charged a second time');
});

// P1a, the 7 December policy: no credit. Card money goes back at once, as a
// partial refund keyed on the cancellation line; the database says how much.

const refundPart = (amount: number, pi: string | null = 'pi_p') => ({
  ...refund(pi, amount), kind: 'refund_part' as const, reason: 'my_spot_keep_and_refund',
});

Deno.test('P1a window 2: €5.95 of €6.45 back to the card, keyed on the line, recorded with the refund id', async () => {
  const { db, stripe, deps } = setup();
  stripe.respond('refunds.create', (c: { params?: Record<string, unknown> }) => ({ id: 're_p1', status: 'pending', amount: c.params?.amount }));
  strictEqual(await runCancellationLine(deps, refundPart(595)), true);
  deepStrictEqual(stripe.callsTo('refunds.create').map((c) => [c.params?.payment_intent, c.params?.amount, c.idempotencyKey]),
    [['pi_p', 595, 'cancel-refund-l1']]);
  deepStrictEqual(db.callsTo('cancellation_line_card_refunded')[0].args,
    { p_line_id: 'l1', p_refund_id: 're_p1', p_amount_cents: 595 });
  strictEqual(stripe.callsTo('paymentIntents.retrieve').length, 0, 'not the "everything left" release');
  strictEqual(db.callsTo('cancellation_claim_refund').length, 0, 'no choice to claim');
});

Deno.test('P1a: nothing on the card (paid with credit): no Stripe call, the credit goes back in the database', async () => {
  const { db, stripe, deps } = setup();
  strictEqual(await runCancellationLine(deps, refundPart(0, null)), true);
  strictEqual(stripe.calls.length, 0);
  deepStrictEqual(db.callsTo('cancellation_line_card_refunded')[0].args, { p_line_id: 'l1', p_refund_id: null, p_amount_cents: 0 });
});

Deno.test('P1a: a refund Stripe failed is never recorded as given back; the line keeps failing (and alerts)', async () => {
  const { db, stripe, deps } = setup();
  stripe.respond('refunds.create', () => ({ id: 're_bad', status: 'failed', amount: 595 }));
  strictEqual(await runCancellationLine(deps, refundPart(595)), false);
  // The retry is the same request (Stripe replays the failed refund).
  strictEqual(await runCancellationLine(deps, refundPart(595)), false);
  strictEqual(db.callsTo('cancellation_line_card_refunded').length, 0);
  deepStrictEqual(db.callsTo('cancellation_line_failed').map((c) => c.args.p_error),
    ['refund_failed: re_bad', 'refund_failed: re_bad']);
  deepStrictEqual(stripe.callsTo('refunds.create').map((c) => c.idempotencyKey), ['cancel-refund-l1', 'cancel-refund-l1']);
});

Deno.test('P1a: Stripe unreachable: not recorded, retried later with the same key', async () => {
  const { db, stripe, deps } = setup();
  stripe.fail('refunds.create', new Error('down'));
  strictEqual(await runCancellationLine(deps, refundPart(595)), false);
  strictEqual(db.callsTo('cancellation_line_card_refunded').length, 0);
  strictEqual(db.callsTo('cancellation_line_failed').length, 1);
});

Deno.test('P1a window 2, a share only held: taken first, then the part above the fee goes back at once', async () => {
  const { db, stripe, deps } = setup();
  db.respond('cancellation_line_captured', true);
  db.respond('cancellation_line_work', [refundPart(595, 'pi_1')]);
  stripe.respond('paymentIntents.retrieve', intent('pi_1', 'requires_capture'));
  stripe.respond('paymentIntents.capture', intent('pi_1', 'succeeded', { stripeFee: 35, amount: 645 }));
  strictEqual(await runCancellationLine(deps, { ...capture, amount_cents: 645, reason: 'my_spot_keep_and_refund' }), true);
  deepStrictEqual(stripe.callsTo('paymentIntents.capture').map((c) => c.idempotencyKey), ['capture-share-s1']);
  deepStrictEqual(stripe.callsTo('refunds.create').map((c) => [c.params?.amount, c.idempotencyKey]), [[595, 'cancel-refund-l1']]);
  deepStrictEqual(db.callsTo('cancellation_line_work')[0].args, { p_line_id: 'l1' });
  strictEqual(db.callsTo('cancellation_line_card_refunded').length, 1);
});

Deno.test('P1a 5 v 5 -> 6 v 6: €1.00 back to each card, once per share, recorded; a failure waits for the next run', async () => {
  const { db, stripe, deps } = setup();
  db.respond('switch_refunds_due', [
    { share_id: 's1', booking_id: 'b1', stripe_intent_id: 'pi_1', amount_cents: 100 },
    { share_id: 's2', booking_id: 'b1', stripe_intent_id: 'pi_2', amount_cents: 100 },
  ]);
  stripe.respond('refunds.create', (c: { params?: Record<string, unknown> }) =>
    c.params?.payment_intent === 'pi_2'
      ? { id: 're_2', status: 'canceled', amount: 100 }
      : { id: 're_s1', status: 'succeeded', amount: c.params?.amount });
  deepStrictEqual(await runSwitchRefunds(deps), { done: 1, failed: 1 });
  deepStrictEqual(stripe.callsTo('refunds.create').map((c) => [c.params?.payment_intent, c.params?.amount, c.idempotencyKey]),
    [['pi_1', 100, 'switch-refund-s1'], ['pi_2', 100, 'switch-refund-s2']]);
  deepStrictEqual(db.callsTo('switch_refund_done').map((c) => c.args),
    [{ p_share_id: 's1', p_refund_id: 're_s1', p_amount_cents: 100 }]);
});
