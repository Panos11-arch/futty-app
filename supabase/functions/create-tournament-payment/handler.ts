// S10B: a squad member pays a tournament's entry fee for himself
// (docs/specs/13-payments-bookings.md, "Tournament entry (S10B)").
//
// The amount is the tournament's fee, read in the database
// (plan_tournament_entry, for the verified caller); the app names the
// tournament only. Charged at once (no hold: a hold can't last until the
// deadline), entirely to Futty's own Stripe account: no Connect transfer,
// no application fee, no venue. Card, Apple Pay or Google Pay (automatic
// payment methods); no service fee, no Premium discount, no credit.
//
// This only creates the payment; it is recorded when the verified webhook
// says it went through (stripe-webhook/modes.ts, tournament_entry_paid). A
// payment already started is reused; one going through or done is refused;
// one Stripe cancelled is replaced.
import type Stripe from 'npm:stripe@^22';
import { type Db, DbError, rpc } from '../_shared/db.ts';
import { idempotencyKeys } from '../_shared/money.ts';

export type Deps = { stripe: Stripe; db: Db };
export type Caller = { id: string; email?: string | null };
export type Body = { tournamentId?: string };
export type Result = { status: number; body: Record<string, unknown> };

/** What public.plan_tournament_entry returns. */
type Plan = {
  payment_id: string;
  tournament_id: string;
  amount_cents: number;
  stripe_payment_intent_id: string | null;
  stripe_customer_id: string | null;
};

const ERROR_STATUS: Record<string, number> = {
  tournament_not_found: 404,
  payment_not_found: 404,
  not_in_squad: 403,
};

// A payment going through, or already through: never replaced.
const PAYING = new Set(['processing', 'requires_capture', 'succeeded']);

export async function createTournamentPayment(deps: Deps, caller: Caller, body: Body): Promise<Result> {
  if (typeof body.tournamentId !== 'string' || !body.tournamentId) {
    return { status: 400, body: { error: 'tournament_required' } };
  }

  let plan: Plan;
  try {
    plan = await rpc<Plan>(deps.db, 'plan_tournament_entry', { p_tournament_id: body.tournamentId, p_profile_id: caller.id });
  } catch (err) {
    return dbRefusal(err);
  }
  const customerId = plan.stripe_customer_id ?? await createCustomer(deps, caller);

  const previous = plan.stripe_payment_intent_id;
  if (previous) {
    const existing = await deps.stripe.paymentIntents.retrieve(previous);
    if (PAYING.has(existing.status)) return { status: 409, body: { error: 'already_paid' } };
    if (existing.status !== 'canceled') {
      return { status: 200, body: { clientSecret: existing.client_secret, customerId, amountCents: plan.amount_cents } };
    }
  }

  const intent = await deps.stripe.paymentIntents.create({
    amount: plan.amount_cents,
    currency: 'eur',
    customer: customerId,
    automatic_payment_methods: { enabled: true },
    metadata: { kind: 'tournament_entry', payment_id: plan.payment_id, tournament_id: plan.tournament_id, profile_id: caller.id },
  }, { idempotencyKey: idempotencyKeys.tournamentEntry(plan.payment_id, previous) });

  try {
    await rpc(deps.db, 'attach_tournament_entry_intent', {
      p_payment_id: plan.payment_id, p_profile_id: caller.id, p_intent_id: intent.id,
    });
  } catch (err) {
    if (!(err instanceof DbError)) throw err;
    // Something changed meanwhile (the deadline passed): this payment must never be paid.
    await deps.stripe.paymentIntents.cancel(intent.id, {}, { idempotencyKey: idempotencyKeys.cancelIntent(intent.id) });
    return dbRefusal(err);
  }
  return { status: 200, body: { clientSecret: intent.client_secret, customerId, amountCents: plan.amount_cents } };
}

function dbRefusal(err: unknown): Result {
  if (!(err instanceof DbError)) throw err;
  return { status: ERROR_STATUS[err.message] ?? 409, body: { error: err.message } };
}

async function createCustomer(deps: Deps, caller: Caller): Promise<string> {
  const customer = await deps.stripe.customers.create({
    email: caller.email ?? undefined,
    metadata: { profile_id: caller.id },
  }, { idempotencyKey: idempotencyKeys.customer(caller.id) });
  await rpc(deps.db, 'set_stripe_customer', { p_profile_id: caller.id, p_customer_id: customer.id });
  return customer.id;
}
