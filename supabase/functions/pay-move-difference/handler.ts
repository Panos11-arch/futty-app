// Paying the difference of a move to a bigger format in the app
// (docs/specs/13-payments-bookings.md, "Moving bookings, refunds until
// kickoff and phone numbers", section 4; worked example F). When the
// off-session charge needed 3-D Secure or the card said no, the booker pays
// on /booking-payment before the deadline (15 minutes from the move).
//
// The amount and the deadline are the database's (move_format_app_payment:
// the booker only, while the change waits for him). This only creates the
// payment; the booking moves when the verified webhook says it's paid
// (stripe-webhook/move-format.ts). The off-session try is cancelled first,
// so it can never be paid as well; the app payment is reused when opened
// again; one paid or going through is never replaced.
import type Stripe from 'npm:stripe@^22';
import { type Db, DbError, rpc } from '../_shared/db.ts';
import { idempotencyKeys } from '../_shared/money.ts';
import { releaseOrQueue } from '../_shared/release.ts';

export type Deps = { stripe: Stripe; db: Db };
export type Caller = { id: string; email?: string | null };
export type Body = { bookingId?: string };
export type Result = { status: number; body: Record<string, unknown> };

/** What public.move_format_app_payment returns. */
type Payment = {
  move_id: string;
  booking_id: string;
  amount_cents: number;
  fee_cents: number;
  pay_by: string;
  intent_id: string | null;
  app_intent: boolean;
  stripe_customer_id: string | null;
};

const ERROR_STATUS: Record<string, number> = {
  nothing_to_pay: 404,
  payment_expired: 410,
  payment_in_progress: 409,
};

const PAYING = new Set(['processing', 'requires_capture', 'succeeded']);

export async function payMoveDifference(deps: Deps, caller: Caller, body: Body): Promise<Result> {
  if (!body.bookingId) return { status: 400, body: { error: 'booking_required' } };

  let payment: Payment;
  try {
    payment = await rpc<Payment>(deps.db, 'move_format_app_payment', {
      p_booking_id: body.bookingId,
      p_profile_id: caller.id,
    });
  } catch (err) {
    if (!(err instanceof DbError)) throw err;
    return { status: ERROR_STATUS[err.message] ?? 409, body: { error: err.message } };
  }
  const customerId = payment.stripe_customer_id ?? await createCustomer(deps, caller);
  const ok = (secret: string | null) => ({
    status: 200,
    body: { clientSecret: secret, customerId, amountCents: payment.amount_cents, payBy: payment.pay_by },
  });

  if (payment.intent_id) {
    const existing = await deps.stripe.paymentIntents.retrieve(payment.intent_id);
    if (PAYING.has(existing.status)) return { status: 409, body: { error: 'already_paid' } };
    if (payment.app_intent && existing.status !== 'canceled' && existing.amount === payment.amount_cents) {
      return ok(existing.client_secret);
    }
    if (existing.status !== 'canceled') {
      await deps.stripe.paymentIntents.cancel(existing.id, {}, {
        idempotencyKey: idempotencyKeys.cancelIntent(existing.id),
      });
    }
  }

  const intent = await deps.stripe.paymentIntents.create({
    amount: payment.amount_cents,
    currency: 'eur',
    customer: customerId,
    automatic_payment_methods: { enabled: true },
    metadata: {
      kind: 'move_format_charge',
      move_id: payment.move_id,
      booking_id: payment.booking_id,
      profile_id: caller.id,
      fee_cents: String(payment.fee_cents),
    },
  }, { idempotencyKey: idempotencyKeys.moveFormatAppCharge(payment.booking_id, payment.move_id) });

  if (!await rpc<boolean>(deps.db, 'move_format_app_intent', { p_move_id: payment.move_id, p_intent_id: intent.id })) {
    // It expired or was paid meanwhile: this payment must never be paid.
    await releaseOrQueue(deps, { booking_id: payment.booking_id, intent_id: intent.id, reason: 'orphaned_intent' });
    return { status: 409, body: { error: 'payment_expired' } };
  }
  return ok(intent.client_secret);
}

async function createCustomer(deps: Deps, caller: Caller): Promise<string> {
  const customer = await deps.stripe.customers.create({
    email: caller.email ?? undefined,
    metadata: { profile_id: caller.id },
  }, { idempotencyKey: idempotencyKeys.customer(caller.id) });
  await rpc(deps.db, 'set_stripe_customer', { p_profile_id: caller.id, p_customer_id: customer.id });
  return customer.id;
}
