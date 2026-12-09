// La Rouleta quick tournaments (docs/specs/13-payments-bookings.md, "La
// Rouleta quick tournaments", P4a). Each player's card is saved when he joins;
// nothing is held then. run-payment-jobs:
//   - holds each saved card for his share (€12.00 on a 5-a-side) from 7 days
//     before kickoff (la_rouleta_holds_due), off-session, uncaptured. A card
//     that says no is recorded, the player told once, and tried again every 6
//     hours until the 24-hour deadline (la_rouleta_hold_failed); no answer
//     from Stripe backs off without telling anyone (la_rouleta_hold_errored).
//     Still not held at the deadline, his spot is released (no money taken).
//   - at confirmation (24 hours before kickoff, with 4 teams), takes each
//     player's fixed share from his hold (la_rouleta_captures_due): a partial
//     capture, so Stripe releases the rest of the hold, recorded by
//     share_captured with Stripe's actual fee.
// Holds and captures are keyed on our share ids, so a run that dies part-way
// never holds or takes twice.
import type Stripe from 'npm:stripe@^22';
import { type Db, rpc } from './db.ts';
import { cardProblemText, isCardProblem, type StripeErrorLike } from './guarantee.ts';
import { idempotencyKeys } from './money.ts';
import { errorText, releaseOrQueue, stripeFeeCents } from './release.ts';

export type Deps = { stripe: Stripe; db: Db };

/** A row of public.la_rouleta_holds_due. */
export type DueRouletaHold = {
  share_id: string;
  booking_id: string;
  profile_id: string;
  amount_cents: number;
  stripe_customer_id: string;
  stripe_payment_method_id: string;
  attempts: number;
  api_errors?: number;
};

/** A row of public.la_rouleta_captures_due. */
export type DueRouletaCapture = {
  share_id: string;
  booking_id: string;
  stripe_payment_intent_id: string;
  amount_cents: number;
};

export type RouletaHoldResult = 'held' | 'failed' | 'released' | 'retry';

export async function placeRouletaHold(deps: Deps, due: DueRouletaHold): Promise<RouletaHoldResult> {
  const { stripe, db } = deps;
  let intent: Stripe.PaymentIntent;
  try {
    intent = await stripe.paymentIntents.create({
      amount: due.amount_cents,
      currency: 'eur',
      customer: due.stripe_customer_id,
      payment_method: due.stripe_payment_method_id,
      off_session: true,
      confirm: true,
      capture_method: 'manual',
      metadata: { kind: 'rouleta_hold', share_id: due.share_id, booking_id: due.booking_id },
    }, {
      idempotencyKey: idempotencyKeys.rouletaHold(due.share_id, due.stripe_payment_method_id, due.attempts + 1),
    });
  } catch (err) {
    const error = err as StripeErrorLike;
    if (!isCardProblem(error)) {
      console.error(`rouleta hold ${due.share_id}: no answer from Stripe, retrying after a back-off:`, err);
      await rpc(db, 'la_rouleta_hold_errored', { p_share_id: due.share_id, p_error: errorText(err) });
      return 'retry';
    }
    const leftOver = error.raw?.payment_intent?.id ?? null;
    await rpc(db, 'la_rouleta_hold_failed', {
      p_share_id: due.share_id,
      p_intent_id: leftOver,
      p_error: cardProblemText(error),
    });
    if (leftOver) await release(deps, due, leftOver, 'rouleta_hold_failed');
    return 'failed';
  }

  if (intent.status !== 'requires_capture') {
    // e.g. requires_action: the bank wants the player present (3-D Secure).
    await rpc(db, 'la_rouleta_hold_failed', { p_share_id: due.share_id, p_intent_id: intent.id, p_error: intent.status });
    await release(deps, due, intent.id, 'rouleta_hold_failed');
    return 'failed';
  }

  const placed = await rpc<{ result: string; reason?: string }>(db, 'la_rouleta_hold_placed', {
    p_share_id: due.share_id,
    p_intent_id: intent.id,
    p_amount_cents: intent.amount_capturable,
  });
  if (placed.result === 'release') {
    await release(deps, due, intent.id, placed.reason ?? 'booking_cancelled');
    return 'released';
  }
  return 'held';
}

/** Takes the player's fixed share from his hold (amount_to_capture), keyed
 *  on the share so every run sends the same request; Stripe releases the
 *  rest of the hold. A capture refused because it was already taken (a run
 *  whose recording failed) is looked up and recorded. */
export async function captureRouletaShare(deps: Deps, due: DueRouletaCapture): Promise<'captured' | 'refunded'> {
  let intent: Stripe.PaymentIntent;
  try {
    intent = await deps.stripe.paymentIntents.capture(
      due.stripe_payment_intent_id,
      { amount_to_capture: due.amount_cents, expand: ['latest_charge.balance_transaction'] },
      { idempotencyKey: idempotencyKeys.rouletaCapture(due.share_id) },
    );
  } catch (err) {
    let found: Stripe.PaymentIntent;
    try {
      found = await deps.stripe.paymentIntents.retrieve(due.stripe_payment_intent_id, {
        expand: ['latest_charge.balance_transaction'],
      });
    } catch {
      throw err;
    }
    if (found.status !== 'succeeded') throw err;
    intent = found;
  }
  const result = await rpc<{ result: string; reason?: string }>(deps.db, 'share_captured', {
    p_share_id: due.share_id,
    p_amount_cents: intent.amount_received,
    p_stripe_fee_cents: await stripeFeeCents(deps.stripe, intent),
  });
  if (result.result === 'refund') {
    await releaseOrQueue(deps, {
      booking_id: due.booking_id, share_id: due.share_id, intent_id: intent.id, reason: result.reason ?? 'booking_cancelled',
    });
    return 'refunded';
  }
  return 'captured';
}

function release(deps: Deps, due: DueRouletaHold, intentId: string, reason: string) {
  return releaseOrQueue(deps, { booking_id: due.booking_id, share_id: due.share_id, intent_id: intentId, reason });
}
