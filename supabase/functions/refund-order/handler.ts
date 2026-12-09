// P3a: Refund order, for the venue's staff (docs/specs/13-payments-bookings.md,
// "In-app orders from the venue's menu").
//
// The database (venue_order_refund_by_venue, for the verified caller, who
// must be staff of the order's venue) refunds the player in full, items and
// service fee, once per order, and refuses once the order's money has been
// paid out to the venue. Stripe keeps its fee on the refund: the venue owes
// it, as a payable taken from its next payout. The refund is then sent to the
// card at once (_shared/venue-orders.ts); one Stripe refuses is tried again
// by run-payment-jobs.
import { DbError, rpc } from '../_shared/db.ts';
import { type Deps as RefundDeps, runOrderRefunds } from '../_shared/venue-orders.ts';

export type Deps = RefundDeps;
export type Caller = { id: string };
export type Body = { orderId?: unknown };
export type Result = { status: number; body: Record<string, unknown> };

type Refunding = { order_id: string; refund_reason: string; refund_cents: number };

const ERROR_STATUS: Record<string, number> = { not_venue_staff: 403, order_not_found: 404 };

export async function refundOrder(deps: Deps, caller: Caller, body: Body): Promise<Result> {
  if (typeof body.orderId !== 'string' || !body.orderId) {
    return { status: 400, body: { error: 'order_required' } };
  }
  let refunding: Refunding;
  try {
    refunding = await rpc<Refunding>(deps.db, 'venue_order_refund_by_venue', {
      p_profile_id: caller.id, p_order_id: body.orderId,
    });
  } catch (err) {
    if (!(err instanceof DbError)) throw err;
    return { status: ERROR_STATUS[err.message] ?? 409, body: { error: err.message } };
  }
  const refunds = await runOrderRefunds(deps, { orderId: refunding.order_id });
  return {
    status: 200,
    body: {
      orderId: refunding.order_id,
      refundCents: refunding.refund_cents,
      // false: the refund is due and run-payment-jobs tries again.
      refunded: refunds.refunded > 0,
    },
  };
}
