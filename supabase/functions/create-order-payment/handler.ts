// P3a: a player orders from the venue's menu (docs/specs/13-payments-bookings.md,
// "In-app orders from the venue's menu", decided by Panos on 7 December).
//
// The app names the booking, before kickoff or after the match, and the
// items with their quantities. Nothing else it sends is used: any price,
// fee or total in the body is ignored. The database (for the verified
// caller) checks he has his own spot, not cancelled, in a booking at that
// venue on that Cyprus day, inside the order window; the items are that
// venue's active menu items, never alcohol; and prices them from the menu
// (venue_order_quote_at). The service fee is the smallest whole-cent amount
// that covers Stripe's 1.5% + €0.25 on the whole payment (_shared/money.ts),
// sent back to the database, which checks it again (start_venue_order).
// Futty keeps nothing from it.
//
// Charged at once to Futty's own Stripe account; the venue gets the items
// total with its booking's payout. This only creates the payment: the order
// is paid when the verified webhook says so (stripe-webhook/venue-orders.ts).
// An order not paid within 30 minutes expires (run-payment-jobs).
import type Stripe from 'npm:stripe@^22';
import { type Db, DbError, rpc } from '../_shared/db.ts';
import { idempotencyKeys, orderServiceFeeCents } from '../_shared/money.ts';

// Ephemeral keys need an explicit API version, the one
// @stripe/stripe-react-native's native SDK expects (as create-setup-intent).
export const STRIPE_API_VERSION = '2024-06-20';

export type Deps = {
  stripe: Stripe;
  db: Db;
  /** The mode of the Stripe key (sk_live_: live). */
  livemode: boolean;
};
export type Caller = { id: string; email?: string | null };
export type Body = { bookingId?: unknown; timing?: unknown; items?: unknown };
export type Result = { status: number; body: Record<string, unknown> };

type Quote = { venue_id: string; items_cents: number; service_fee_cents: number; total_cents: number };
type Started = Quote & { order_id: string; venue_name: string; stripe_customer_id: string | null };
type Line = { item_id: string; quantity: number };

const TIMINGS = new Set(['before_kickoff', 'after_match']);

const ERROR_STATUS: Record<string, number> = {
  not_in_booking: 403,
  item_not_found: 404,
  booking_not_found: 404,
  invalid_items: 400,
  invalid_timing: 400,
  order_too_small: 400,
  order_too_large: 400,
};

/** The app's lines as the database takes them: the item and how many, nothing else. */
function lines(items: unknown): Line[] | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const out: Line[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) return null;
    const { itemId, quantity } = item as Record<string, unknown>;
    if (typeof itemId !== 'string' || !itemId) return null;
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity <= 0) return null;
    out.push({ item_id: itemId, quantity });
  }
  return out;
}

export async function createOrderPayment(deps: Deps, caller: Caller, body: Body): Promise<Result> {
  if (typeof body.bookingId !== 'string' || !body.bookingId) {
    return { status: 400, body: { error: 'booking_required' } };
  }
  if (typeof body.timing !== 'string' || !TIMINGS.has(body.timing)) {
    return { status: 400, body: { error: 'invalid_timing' } };
  }
  const items = lines(body.items);
  if (!items) return { status: 400, body: { error: 'invalid_items' } };

  let started: Started;
  try {
    const quote = await rpc<Quote>(deps.db, 'venue_order_quote_at', {
      p_booking_id: body.bookingId,
      p_profile_id: caller.id,
      p_timing: body.timing,
      p_items: items,
      p_now: new Date().toISOString(),
    });
    started = await rpc<Started>(deps.db, 'start_venue_order', {
      p_profile_id: caller.id,
      p_booking_id: body.bookingId,
      p_timing: body.timing,
      p_items: items,
      p_fee_cents: orderServiceFeeCents(quote.items_cents),
      p_livemode: deps.livemode,
    });
  } catch (err) {
    return dbRefusal(err);
  }
  const customerId = started.stripe_customer_id ?? await createCustomer(deps, caller);

  const intent = await deps.stripe.paymentIntents.create({
    amount: started.total_cents,
    currency: 'eur',
    customer: customerId,
    automatic_payment_methods: { enabled: true },
    description: 'Futty: order',
    metadata: {
      kind: 'venue_order',
      venue_order_id: started.order_id,
      booking_id: body.bookingId,
      venue_id: started.venue_id,
      profile_id: caller.id,
    },
  }, { idempotencyKey: idempotencyKeys.venueOrder(started.order_id) });

  try {
    await rpc(deps.db, 'attach_venue_order_intent', {
      p_order_id: started.order_id, p_profile_id: caller.id, p_intent_id: intent.id,
    });
  } catch (err) {
    if (!(err instanceof DbError)) throw err;
    // The order expired or changed meanwhile: this payment must never be paid.
    await deps.stripe.paymentIntents.cancel(intent.id, {}, { idempotencyKey: idempotencyKeys.cancelIntent(intent.id) });
    return dbRefusal(err);
  }

  const ephemeralKey = await deps.stripe.ephemeralKeys.create(
    { customer: customerId },
    { apiVersion: STRIPE_API_VERSION, idempotencyKey: idempotencyKeys.venueOrderKey(started.order_id) },
  );
  return {
    status: 200,
    body: {
      orderId: started.order_id,
      clientSecret: intent.client_secret,
      customerId,
      ephemeralKey: ephemeralKey.secret,
      itemsCents: started.items_cents,
      serviceFeeCents: started.service_fee_cents,
      totalCents: started.total_cents,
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
