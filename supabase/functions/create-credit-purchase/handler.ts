// R7b: a player adds credit at one venue (docs/specs/13-payments-bookings.md,
// "Credit pays the service fee; adding credit", decided by Panos on 2
// December).
//
// The app names the venue and the amount the player chose; the database
// (start_credit_purchase, for the verified caller) checks Add credit is on,
// the amount is within app_rules (€10 to €200), the venue is live, not the
// demo venue and can receive payouts in this key's mode, and the player
// owes nothing. The payment is the amount it accepted: no service fee, no
// Premium discount. Charged at once to Futty's own Stripe account (the venue
// gets it, less Stripe's real fee, in its next payout); card, Apple Pay or
// Google Pay; the card is saved for later (setup_future_usage off_session).
//
// This only creates the payment. The credit is issued when the verified
// webhook says it went through (stripe-webhook/credit-purchases.ts). Each
// try is a new purchase row: one not paid within 30 minutes expires
// (run-payment-jobs).
import type Stripe from 'npm:stripe@^22';
import { type Db, DbError, rpc } from '../_shared/db.ts';
import { idempotencyKeys } from '../_shared/money.ts';

// Ephemeral keys need an explicit API version, the one
// @stripe/stripe-react-native's native SDK expects (as create-setup-intent).
export const STRIPE_API_VERSION = '2024-06-20';

export type Deps = {
  stripe: Stripe;
  db: Db;
  /** The mode of the Stripe key (sk_live_: live): the venue's account must be of it. */
  livemode: boolean;
};
export type Caller = { id: string; email?: string | null };
export type Body = { venueId?: unknown; amountCents?: unknown };
export type Result = { status: number; body: Record<string, unknown> };

/** What public.start_credit_purchase returns. */
type Started = {
  purchase_id: string;
  amount_cents: number;
  venue_id: string;
  venue_name: string;
  stripe_customer_id: string | null;
};

const ERROR_STATUS: Record<string, number> = {
  credit_purchase_disabled: 403,
  credit_amount_invalid: 400,
  venue_not_found: 404,
};

export async function createCreditPurchase(deps: Deps, caller: Caller, body: Body): Promise<Result> {
  if (typeof body.venueId !== 'string' || !body.venueId) {
    return { status: 400, body: { error: 'venue_required' } };
  }
  if (typeof body.amountCents !== 'number' || !Number.isInteger(body.amountCents)) {
    return { status: 400, body: { error: 'credit_amount_invalid' } };
  }

  let started: Started;
  try {
    started = await rpc<Started>(deps.db, 'start_credit_purchase', {
      p_profile_id: caller.id,
      p_venue_id: body.venueId,
      p_amount_cents: body.amountCents,
      p_livemode: deps.livemode,
    });
  } catch (err) {
    return dbRefusal(err);
  }
  const customerId = started.stripe_customer_id ?? await createCustomer(deps, caller);

  const intent = await deps.stripe.paymentIntents.create({
    amount: started.amount_cents,
    currency: 'eur',
    customer: customerId,
    automatic_payment_methods: { enabled: true },
    setup_future_usage: 'off_session',
    description: 'Futty: credit',
    metadata: { kind: 'credit_purchase', purchase_id: started.purchase_id, venue_id: started.venue_id, profile_id: caller.id },
  }, { idempotencyKey: idempotencyKeys.creditPurchase(started.purchase_id) });

  try {
    await rpc(deps.db, 'attach_credit_purchase_intent', {
      p_purchase_id: started.purchase_id, p_profile_id: caller.id, p_intent_id: intent.id,
    });
  } catch (err) {
    if (!(err instanceof DbError)) throw err;
    // The purchase expired or changed meanwhile: this payment must never be paid.
    await deps.stripe.paymentIntents.cancel(intent.id, {}, { idempotencyKey: idempotencyKeys.cancelIntent(intent.id) });
    return dbRefusal(err);
  }

  const ephemeralKey = await deps.stripe.ephemeralKeys.create(
    { customer: customerId },
    { apiVersion: STRIPE_API_VERSION, idempotencyKey: idempotencyKeys.creditPurchaseKey(started.purchase_id) },
  );
  return {
    status: 200,
    body: {
      purchaseId: started.purchase_id,
      clientSecret: intent.client_secret,
      customerId,
      ephemeralKey: ephemeralKey.secret,
      amountCents: started.amount_cents,
      venueName: started.venue_name,
    },
  };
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
