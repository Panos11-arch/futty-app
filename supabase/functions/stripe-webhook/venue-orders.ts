// Stripe events for orders from a venue's menu (P3a; docs/specs/13-payments-
// bookings.md, "In-app orders from the venue's menu"). Each state change is
// made by a database function that also writes the money ledger and the
// notices:
//   payment_intent.succeeded (venue_order)  the order is paid, once, with
//                                    Stripe's real fee (venue_order_paid:
//                                    the venue is owed the items total, the
//                                    service fee paid Stripe; the venue's
//                                    staff told). Found by the intent, or by
//                                    metadata.venue_order_id. If the player's
//                                    spot or the game went meanwhile, the
//                                    order is refunded in full at once.
//   payment_intent.payment_failed, payment_intent.canceled (venue_order)
//                                    the order failed; nothing owed
//   charge.dispute.created           an order's: the founders are told
//                                    (venue_order_disputed)
// Refunds are made by us (_shared/venue-orders.ts) and recorded there, so
// charge.refunded needs nothing here. Returns true when it handled the event.
import type Stripe from 'npm:stripe@^22';
import { type Db, rpc } from '../_shared/db.ts';
import { stripeFeeCents } from '../_shared/release.ts';
import { runOrderRefunds } from '../_shared/venue-orders.ts';

export type Deps = { stripe: Stripe; db: Db };

const KIND = 'venue_order';

type Result = { result: string; order_id?: string };

export async function handleVenueOrderEvent(event: Stripe.Event, deps: Deps): Promise<boolean> {
  if (event.type === 'charge.dispute.created') {
    const dispute = event.data.object as Stripe.Dispute;
    const intent = dispute.payment_intent as string | { id: string } | null;
    const intentId = typeof intent === 'string' ? intent : intent?.id;
    if (!intentId) return false;
    return await rpc<boolean>(deps.db, 'venue_order_disputed', {
      p_intent_id: intentId,
      p_dispute_id: dispute.id,
      p_amount_cents: dispute.amount,
    });
  }

  if (!event.type.startsWith('payment_intent.')) return false;
  const intent = event.data.object as Stripe.PaymentIntent;
  if (intent.metadata?.kind !== KIND) return false;

  if (event.type === 'payment_intent.succeeded') {
    const full = await deps.stripe.paymentIntents.retrieve(intent.id, { expand: ['latest_charge.balance_transaction'] });
    const done = await rpc<Result>(deps.db, 'venue_order_paid', {
      p_intent_id: intent.id,
      p_amount_cents: full.amount_received,
      p_stripe_fee_cents: await stripeFeeCents(deps.stripe, full),
      p_order_id: intent.metadata.venue_order_id ?? null,
    });
    if (done.result === 'refund_due' && done.order_id) {
      await runOrderRefunds(deps, { orderId: done.order_id });
    }
    return true;
  }
  if (event.type === 'payment_intent.payment_failed' || event.type === 'payment_intent.canceled') {
    await rpc(deps.db, 'venue_order_failed', { p_intent_id: intent.id });
    return true;
  }
  // Any other event on an order's payment (it is never held): nothing to do.
  return true;
}
