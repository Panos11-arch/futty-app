// P3a (docs/specs/13-payments-bookings.md, "In-app orders from the venue's
// menu"): an order's money back to the card, and unpaid orders expiring.
//
// The database decides what goes back and why (venue_order_cancel, the
// booking or the spot cancelled, venue_order_refund_by_venue) and marks the
// refund due; here every refund due is sent to Stripe, keyed by the order,
// then recorded (venue_order_refunded: the ledger, the venue's payable of
// Stripe's fee on a full refund, the player told). A refund Stripe refuses
// is recorded and tried again on the next run (the database alerts the
// founders on the third refusal). If Stripe says the charge is already
// refunded, that refund is recorded. Used by cancel-order, refund-order,
// cancel-booking and run-payment-jobs.
//
// An order started more than 30 minutes ago and not paid expires: its
// payment is cancelled at Stripe first (keyed by the intent), so it can never
// be paid after; one going through or done is left to the webhook.
import type Stripe from 'npm:stripe@^22';
import { type Db, rpc } from './db.ts';
import { idempotencyKeys } from './money.ts';
import { errorText } from './release.ts';

export type Deps = { stripe: Stripe; db: Db };

type DueRefund = { order_id: string; intent_id: string; amount_cents: number };
type DueExpiry = { order_id: string; intent_id: string | null };

const PAID_OR_PAYING = new Set(['requires_capture', 'processing', 'succeeded']);

/** Sends the order refunds due (all, one order's, or one booking's). */
export async function runOrderRefunds(
  deps: Deps,
  only: { orderId?: string; bookingId?: string } = {},
): Promise<{ refunded: number; failed: number }> {
  const summary = { refunded: 0, failed: 0 };
  let due: DueRefund[];
  try {
    due = (await rpc<DueRefund[]>(deps.db, 'venue_order_refunds_due', {
      p_order_id: only.orderId ?? null,
      p_booking_id: only.bookingId ?? null,
    })) ?? [];
  } catch (err) {
    console.error('venue orders: listing the refunds due failed:', err);
    summary.failed += 1;
    return summary;
  }
  for (const refund of due) {
    try {
      let refundId: string;
      try {
        const made = await deps.stripe.refunds.create(
          {
            payment_intent: refund.intent_id,
            amount: refund.amount_cents,
            metadata: { kind: 'venue_order_refund', venue_order_id: refund.order_id },
          },
          { idempotencyKey: idempotencyKeys.venueOrderRefund(refund.order_id) },
        );
        refundId = made.id;
      } catch (err) {
        const existing = await alreadyRefunded(deps, refund, err);
        if (!existing) throw err;
        refundId = existing;
      }
      await rpc(deps.db, 'venue_order_refunded', {
        p_order_id: refund.order_id,
        p_refund_id: refundId,
        p_amount_cents: refund.amount_cents,
      });
      summary.refunded += 1;
    } catch (err) {
      summary.failed += 1;
      console.error(`venue orders: refunding order ${refund.order_id} failed:`, err);
      try {
        await rpc(deps.db, 'venue_order_refund_failed', { p_order_id: refund.order_id, p_error: errorText(err) });
      } catch (recordErr) {
        console.error(`venue orders: recording the failed refund of order ${refund.order_id} failed:`, recordErr);
      }
    }
  }
  return summary;
}

/** The id of the refund already made on the intent, when Stripe answered
 *  charge_already_refunded; null for any other error. */
async function alreadyRefunded(deps: Deps, refund: DueRefund, err: unknown): Promise<string | null> {
  if ((err as { code?: string })?.code !== 'charge_already_refunded') return null;
  const refunds = await deps.stripe.refunds.list({ payment_intent: refund.intent_id, limit: 100 });
  const made = refunds.data.find((r) => r.status === 'succeeded' || r.status === 'pending');
  return made?.id ?? null;
}

/** Expires the orders started 30 minutes ago and never paid. */
export async function expireVenueOrders(deps: Deps): Promise<{ expired: number; paying: number; failed: number }> {
  const result = { expired: 0, paying: 0, failed: 0 };
  const due = (await rpc<DueExpiry[]>(deps.db, 'venue_orders_to_expire')) ?? [];
  for (const order of due) {
    try {
      if (order.intent_id) {
        const intent = await deps.stripe.paymentIntents.retrieve(order.intent_id);
        if (PAID_OR_PAYING.has(intent.status)) {
          result.paying += 1;
          continue;
        }
        if (intent.status !== 'canceled') {
          await deps.stripe.paymentIntents.cancel(
            order.intent_id,
            {},
            { idempotencyKey: idempotencyKeys.cancelIntent(order.intent_id) },
          );
        }
      }
      if (await rpc<boolean>(deps.db, 'venue_order_expired', { p_order_id: order.order_id })) {
        result.expired += 1;
      }
    } catch (err) {
      console.error(`run-payment-jobs: expiring order ${order.order_id} failed:`, err);
      result.failed += 1;
    }
  }
  return result;
}
