// Stripe events for credit a player adds (R7b; docs/specs/13-payments-
// bookings.md, "Credit pays the service fee; adding credit"). Each state
// change is made by a database function that also writes the money ledger:
//   payment_intent.succeeded (credit_purchase)  the credit is issued, once,
//                                    with Stripe's real fee charged to the
//                                    venue (credit_purchase_paid). Found by
//                                    the intent, or by metadata.purchase_id.
//                                    If the fee isn't attached yet, nothing
//                                    is recorded and the webhook fails, so
//                                    Stripe sends the event again.
//   payment_intent.payment_failed, payment_intent.canceled (credit_purchase)
//                                    the purchase is failed; no credit
//   charge.refunded, charge.dispute.created
//                                    on a purchase's payment: out of scope
//                                    for R7b, so an alert for the founders
//                                    only (nothing else changes)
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

export async function handleCreditPurchaseEvent(event: Stripe.Event, deps: Deps): Promise<boolean> {
  if (event.type === 'charge.refunded') {
    const charge = event.data.object as Stripe.Charge;
    const intentId = intentIdOf(charge.payment_intent as string | { id: string } | null);
    if (!intentId) return false;
    return await rpc<boolean>(deps.db, 'credit_purchase_money_alert', {
      p_intent_id: intentId,
      p_what: 'refund',
      p_details: { charge_id: charge.id, amount_cents: charge.amount, refunded_cents: charge.amount_refunded, event_id: event.id },
    });
  }

  if (event.type === 'charge.dispute.created') {
    const dispute = event.data.object as Stripe.Dispute;
    const intentId = intentIdOf(dispute.payment_intent as string | { id: string } | null);
    if (!intentId) return false;
    return await rpc<boolean>(deps.db, 'credit_purchase_money_alert', {
      p_intent_id: intentId,
      p_what: 'dispute',
      p_details: {
        dispute_id: dispute.id,
        charge_id: intentIdOf(dispute.charge as string | { id: string } | null),
        amount_cents: dispute.amount,
        reason: dispute.reason,
        event_id: event.id,
      },
    });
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
