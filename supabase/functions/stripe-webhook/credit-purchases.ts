// Stripe events for credit a player adds (R7b; docs/specs/13-payments-
// bookings.md, "Credit pays the service fee; adding credit" and (C1)
// "Refunds and disputes on bought credit"). Each state change is made by a
// database function that also writes the money ledger and the notices:
//   payment_intent.succeeded (credit_purchase)  the credit is issued, once,
//                                    with Stripe's real fee charged to the
//                                    venue (credit_purchase_paid). Found by
//                                    the intent, or by metadata.purchase_id.
//                                    If the fee isn't attached yet, nothing
//                                    is recorded and the webhook fails, so
//                                    Stripe sends the event again.
//   payment_intent.payment_failed, payment_intent.canceled (credit_purchase)
//                                    the purchase is failed; no credit
//   charge.refunded                  C1: Stripe's total refunded so far;
//                                    credit_purchase_refunded applies only
//                                    what's new: unspent credit taken back,
//                                    the venue pays it back
//   charge.dispute.created           C1: the credit's unspent part is frozen
//                                    (credit_purchase_dispute_opened)
//   charge.dispute.closed            C1: won, unfrozen; lost, handled as a
//                                    refund, and Stripe's dispute fee, read
//                                    from the dispute's balance transactions,
//                                    owed by the venue
//                                    (credit_purchase_dispute_closed)
// A charge or dispute that isn't a purchase's is left to the other handlers
// (the database answers unknown). A purchase not yet paid in our books makes
// the database refuse (purchase_not_paid), so Stripe sends the event again.
// Returns true when it handled the event.
import type Stripe from 'npm:stripe@^22';
import { type Db, rpc } from '../_shared/db.ts';
import { stripeFeeCents } from '../_shared/release.ts';

export type Deps = { stripe: Stripe; db: Db };

const KIND = 'credit_purchase';

function intentIdOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value.id;
}

type Result = { result: string };

/** Stripe's fee on a lost dispute: the sum of its balance transactions'
 *  fees, from Stripe (never typed in). A fee Stripe gave back counts against. */
export async function disputeFeeCents(stripe: Stripe, disputeId: string): Promise<number> {
  // A dispute always carries its balance transactions in full (not expandable).
  const dispute = await stripe.disputes.retrieve(disputeId);
  const fee = (dispute.balance_transactions ?? []).reduce((sum, bt) => sum + (bt.fee ?? 0), 0);
  if (!Number.isInteger(fee) || fee < 0) throw new Error(`stripe-webhook: dispute ${disputeId} fee ${fee}`);
  return fee;
}

export async function handleCreditPurchaseEvent(event: Stripe.Event, deps: Deps): Promise<boolean> {
  if (event.type === 'charge.refunded') {
    const charge = event.data.object as Stripe.Charge;
    const intentId = intentIdOf(charge.payment_intent as string | { id: string } | null);
    if (!intentId) return false;
    const done = await rpc<Result>(deps.db, 'credit_purchase_refunded', {
      p_intent_id: intentId,
      p_charge_id: charge.id,
      p_refunded_total_cents: charge.amount_refunded,
    });
    return done.result !== 'unknown';
  }

  if (event.type === 'charge.dispute.created') {
    const dispute = event.data.object as Stripe.Dispute;
    const intentId = intentIdOf(dispute.payment_intent as string | { id: string } | null);
    if (!intentId) return false;
    const done = await rpc<Result>(deps.db, 'credit_purchase_dispute_opened', {
      p_intent_id: intentId,
      p_dispute_id: dispute.id,
      p_amount_cents: dispute.amount,
    });
    return done.result !== 'unknown';
  }

  if (event.type === 'charge.dispute.closed') {
    const dispute = event.data.object as Stripe.Dispute;
    const intentId = intentIdOf(dispute.payment_intent as string | { id: string } | null);
    if (!intentId) return false;
    const lost = dispute.status === 'lost';
    const done = await rpc<Result>(deps.db, 'credit_purchase_dispute_closed', {
      p_intent_id: intentId,
      p_dispute_id: dispute.id,
      p_status: dispute.status,
      p_amount_cents: dispute.amount,
      p_fee_cents: lost ? await disputeFeeCents(deps.stripe, dispute.id) : null,
    });
    return done.result !== 'unknown';
  }

  if (!event.type.startsWith('payment_intent.')) return false;
  const intent = event.data.object as Stripe.PaymentIntent;
  if (intent.metadata?.kind !== KIND) return false;

  if (event.type === 'payment_intent.succeeded') {
    const full = await deps.stripe.paymentIntents.retrieve(intent.id, { expand: ['latest_charge.balance_transaction'] });
    await rpc(deps.db, 'credit_purchase_paid', {
      p_intent_id: intent.id,
      p_amount_cents: full.amount_received,
      p_stripe_fee_cents: await stripeFeeCents(deps.stripe, full),
      p_purchase_id: intent.metadata.purchase_id ?? null,
    });
    return true;
  }
  if (event.type === 'payment_intent.payment_failed' || event.type === 'payment_intent.canceled') {
    await rpc(deps.db, 'credit_purchase_failed', { p_intent_id: intent.id });
    return true;
  }
  // Any other event on a purchase's payment (it is never held): nothing to do.
  return true;
}
