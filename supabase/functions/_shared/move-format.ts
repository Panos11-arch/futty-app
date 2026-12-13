// Moving a booking to another format (docs/specs/13-payments-bookings.md,
// "Moving bookings, refunds until kickoff and phone numbers", section 4;
// worked examples E, F and G). booking_move writes the change; these are
// run-payment-jobs' parts of it:
//
//   runMoveFormatCharges  bigger: the difference, off-session on the card
//                         the booker paid with, as top-ups are, keyed on the
//                         booking and move ids. Paid or going through: the
//                         verified webhook moves the booking
//                         (stripe-webhook/move-format.ts). 3-D Secure or the
//                         card said no: the booker is told and pays on
//                         /booking-payment (move_format_charge_needs_booker).
//                         No answer: the same request again after a back-off.
//   expireMoveFormatCharges  unpaid by the deadline (15 minutes): its payment
//                         cancelled at Stripe, the target released, nothing
//                         changed (worked example F). A payment that went
//                         through meanwhile is left to its webhook.
//   runMoveFormatRefunds  smaller: the pitch price difference back to the
//                         booker's card (ledger reason move_format_refund),
//                         keyed on the booking and move ids.
import type Stripe from 'npm:stripe@^22';
import { type Db, rpc } from './db.ts';
import { cardProblemText, isCardProblem, type StripeErrorLike } from './guarantee.ts';
import { idempotencyKeys } from './money.ts';
import { errorText, refundPart } from './release.ts';

export type Deps = { stripe: Stripe; db: Db };

/** What public.move_format_charges_due returns. */
export type DueCharge = {
  move_id: string;
  booking_id: string;
  share_id: string;
  profile_id: string;
  amount_cents: number;
  fee_cents: number;
  stripe_customer_id: string | null;
  stripe_payment_method_id: string | null;
  previous_intent_id: string | null;
  attempts: number;
};

type Outcome = 'sent' | 'booker' | 'retry';

// Paid, or going through: the webhook decides.
const PAID_OR_PAYING = new Set(['succeeded', 'processing']);

export async function runMoveFormatCharges(deps: Deps): Promise<{ sent: number; booker: number; retry: number }> {
  const summary = { sent: 0, booker: 0, retry: 0 };
  const due = (await rpc<DueCharge[]>(deps.db, 'move_format_charges_due')) ?? [];
  for (const charge of due) {
    try {
      summary[await chargeDifference(deps, charge)] += 1;
    } catch (err) {
      summary.retry += 1;
      console.error(`move format: charging move ${charge.move_id} failed:`, err);
    }
  }
  return summary;
}

async function chargeDifference(deps: Deps, charge: DueCharge): Promise<Outcome> {
  const { stripe, db } = deps;
  if (charge.previous_intent_id) {
    // An earlier try got no final answer: what happened to it decides.
    try {
      const previous = await stripe.paymentIntents.retrieve(charge.previous_intent_id);
      if (PAID_OR_PAYING.has(previous.status)) return await sent(db, charge, previous.id);
      if (previous.status !== 'canceled') return await needsBooker(db, charge, previous.id, previous.status);
    } catch (err) {
      return await errored(db, charge, charge.previous_intent_id, errorText(err));
    }
  }
  if (!charge.stripe_customer_id || !charge.stripe_payment_method_id) {
    return await needsBooker(db, charge, null, 'no_saved_card');
  }

  let intent: Stripe.PaymentIntent;
  try {
    intent = await stripe.paymentIntents.create({
      amount: charge.amount_cents,
      currency: 'eur',
      customer: charge.stripe_customer_id,
      payment_method: charge.stripe_payment_method_id,
      off_session: true,
      confirm: true,
      // No share_id: the webhook must never take this for a share.
      metadata: {
        kind: 'move_format_charge',
        move_id: charge.move_id,
        booking_id: charge.booking_id,
        profile_id: charge.profile_id,
        fee_cents: String(charge.fee_cents),
      },
    }, { idempotencyKey: idempotencyKeys.moveFormatCharge(charge.booking_id, charge.move_id) });
  } catch (err) {
    const error = err as StripeErrorLike;
    if (!isCardProblem(error)) return await errored(db, charge, null, errorText(err));
    return await needsBooker(db, charge, error.raw?.payment_intent?.id ?? null, cardProblemText(error));
  }
  if (PAID_OR_PAYING.has(intent.status)) return await sent(db, charge, intent.id);
  // e.g. requires_action: the bank wants the booker present.
  return await needsBooker(db, charge, intent.id, intent.status);
}

async function sent(db: Db, charge: DueCharge, intentId: string): Promise<Outcome> {
  await rpc(db, 'move_format_charge_sent', { p_move_id: charge.move_id, p_intent_id: intentId });
  return 'sent';
}

async function needsBooker(db: Db, charge: DueCharge, intentId: string | null, error: string): Promise<Outcome> {
  await rpc(db, 'move_format_charge_needs_booker', { p_move_id: charge.move_id, p_intent_id: intentId, p_error: error });
  return 'booker';
}

async function errored(db: Db, charge: DueCharge, intentId: string | null, error: string): Promise<Outcome> {
  await rpc(db, 'move_format_charge_errored', { p_move_id: charge.move_id, p_intent_id: intentId, p_error: error });
  return 'retry';
}

/** What public.move_format_expired_due returns. */
type Expired = { move_id: string; booking_id: string; intent_id: string | null };

export async function expireMoveFormatCharges(deps: Deps): Promise<{ expired: number; failed: number }> {
  const summary = { expired: 0, failed: 0 };
  const due = (await rpc<Expired[]>(deps.db, 'move_format_expired_due')) ?? [];
  for (const change of due) {
    try {
      if (change.intent_id) {
        const intent = await deps.stripe.paymentIntents.retrieve(change.intent_id);
        // Paid in time or going through: its webhook moves it, or gives it back.
        if (PAID_OR_PAYING.has(intent.status)) continue;
        if (intent.status !== 'canceled') {
          await deps.stripe.paymentIntents.cancel(intent.id, {}, {
            idempotencyKey: idempotencyKeys.cancelIntent(intent.id),
          });
        }
      }
      if (await rpc<boolean>(deps.db, 'move_format_expired', { p_move_id: change.move_id })) summary.expired += 1;
    } catch (err) {
      summary.failed += 1;
      console.error(`move format: expiring move ${change.move_id} failed:`, err);
    }
  }
  return summary;
}

/** What public.move_format_refunds_due returns. */
type DueRefund = { move_id: string; booking_id: string; share_id: string; stripe_intent_id: string; amount_cents: number };

export async function runMoveFormatRefunds(deps: Deps): Promise<{ refunded: number; failed: number }> {
  const summary = { refunded: 0, failed: 0 };
  const due = (await rpc<DueRefund[]>(deps.db, 'move_format_refunds_due')) ?? [];
  for (const refund of due) {
    try {
      const made = await refundPart(deps.stripe, {
        intentId: refund.stripe_intent_id,
        amountCents: refund.amount_cents,
        idempotencyKey: idempotencyKeys.moveFormatRefund(refund.booking_id, refund.move_id),
        metadata: { kind: 'move_format_refund', move_id: refund.move_id, booking_id: refund.booking_id },
      });
      await rpc(deps.db, 'move_format_refund_done', {
        p_move_id: refund.move_id, p_refund_id: made.id, p_amount_cents: refund.amount_cents,
      });
      summary.refunded += 1;
    } catch (err) {
      summary.failed += 1;
      console.error(`move format: refunding move ${refund.move_id} failed:`, err);
      try {
        await rpc(deps.db, 'move_format_refund_failed', { p_move_id: refund.move_id, p_error: errorText(err) });
      } catch (recordErr) {
        console.error(`move format: recording the failed refund of move ${refund.move_id} failed:`, recordErr);
      }
    }
  }
  return summary;
}
