// P3a: a player cancels his order from the venue's menu
// (docs/specs/13-payments-bookings.md, "In-app orders from the venue's menu":
// an order follows its booking's cancellation policy).
//
// The database (venue_order_cancel, for the verified caller's own paid order
// not yet marked done) decides what goes back, from when the order was paid
// and the booking's own cutoff and fee: everything within the free hour from
// paying; the booking's cancel_fee_cents (€0.50) kept and the rest back
// until the cutoff; nothing after it. The refund, if any, is then sent to
// the card at once (_shared/venue-orders.ts); one Stripe refuses is tried
// again by run-payment-jobs.
import { DbError, rpc } from '../_shared/db.ts';
import { type Deps as RefundDeps, runOrderRefunds } from '../_shared/venue-orders.ts';

export type Deps = RefundDeps;
export type Caller = { id: string };
export type Body = { orderId?: unknown };
export type Result = { status: number; body: Record<string, unknown> };

type Cancelled = { order_id: string; refund_reason: string; refund_cents: number };

const ERROR_STATUS: Record<string, number> = { order_not_found: 404 };

export async function cancelOrder(deps: Deps, caller: Caller, body: Body): Promise<Result> {
  if (typeof body.orderId !== 'string' || !body.orderId) {
    return { status: 400, body: { error: 'order_required' } };
  }
  let cancelled: Cancelled;
  try {
    cancelled = await rpc<Cancelled>(deps.db, 'venue_order_cancel', { p_profile_id: caller.id, p_order_id: body.orderId });
  } catch (err) {
    if (!(err instanceof DbError)) throw err;
    return { status: ERROR_STATUS[err.message] ?? 409, body: { error: err.message } };
  }
  const refunds = cancelled.refund_cents > 0 ? await runOrderRefunds(deps, { orderId: cancelled.order_id }) : null;
  return {
    status: 200,
    body: {
      orderId: cancelled.order_id,
      refundReason: cancelled.refund_reason,
      refundCents: cancelled.refund_cents,
      // false: the refund is due and run-payment-jobs tries again.
      refunded: refunds === null ? null : refunds.refunded > 0,
    },
  };
}
