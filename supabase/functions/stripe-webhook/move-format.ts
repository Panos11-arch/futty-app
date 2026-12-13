// Stripe events for the difference of a move to a bigger format (spec 13,
// moving bookings, section 4; worked example E). The booking moves only
// here, from the verified payment_intent.succeeded, with Stripe's real fee:
// booking_move_format_paid records the money (ledger reason
// move_format_charge) and moves it, once. If the change is no longer
// waiting (it expired, or the move is no longer allowed), all of it goes
// straight back. A failed or cancelled payment changes nothing: the booker
// can pay in the app until the deadline, and run-payment-jobs ends it after.
// Returns true when it handled the event.
import type Stripe from 'npm:stripe@^22';
import { type Db, rpc } from '../_shared/db.ts';
import { releaseOrQueue, stripeFeeCents } from '../_shared/release.ts';

export type Deps = { stripe: Stripe; db: Db };

const KIND = 'move_format_charge';

type Result = { result: 'moved' | 'duplicate' | 'refund'; booking_id: string; reason?: string };

export async function handleMoveFormatEvent(event: Stripe.Event, deps: Deps): Promise<boolean> {
  if (!event.type.startsWith('payment_intent.')) return false;
  const intent = event.data.object as Stripe.PaymentIntent;
  if (intent.metadata?.kind !== KIND || !intent.metadata.move_id) return false;
  if (event.type !== 'payment_intent.succeeded') return true;

  const full = await deps.stripe.paymentIntents.retrieve(intent.id, { expand: ['latest_charge.balance_transaction'] });
  const done = await rpc<Result>(deps.db, 'booking_move_format_paid', {
    p_move_id: intent.metadata.move_id,
    p_intent_id: intent.id,
    p_amount_cents: full.amount_received,
    p_stripe_fee_cents: await stripeFeeCents(deps.stripe, full),
  });
  if (done.result === 'refund') {
    await releaseOrQueue(deps, {
      booking_id: done.booking_id,
      intent_id: intent.id,
      reason: done.reason ?? 'move_format_refused',
    });
  }
  return true;
}
