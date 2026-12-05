// R7b (docs/specs/13-payments-bookings.md, "Credit pays the service fee;
// adding credit"): a credit purchase started more than 30 minutes ago and
// not paid expires. Its payment is cancelled at Stripe first (keyed by the
// intent), so it can never be paid after; one going through or done is
// left to the webhook, which issues the credit (money taken always gets its
// credit). No credit is issued here. Run by run-payment-jobs; one purchase
// failing never stops the others.
import type Stripe from 'npm:stripe@^22';
import { type Db, rpc } from './db.ts';
import { idempotencyKeys } from './money.ts';

export type Deps = { stripe: Stripe; db: Db };

type Due = { purchase_id: string; intent_id: string | null };

const PAID_OR_PAYING = new Set(['requires_capture', 'processing', 'succeeded']);

export async function expireCreditPurchases(deps: Deps): Promise<{ expired: number; paying: number; failed: number }> {
  const result = { expired: 0, paying: 0, failed: 0 };
  const due = (await rpc<Due[]>(deps.db, 'credit_purchases_to_expire')) ?? [];
  for (const purchase of due) {
    try {
      if (purchase.intent_id) {
        const intent = await deps.stripe.paymentIntents.retrieve(purchase.intent_id);
        if (PAID_OR_PAYING.has(intent.status)) {
          result.paying += 1;
          continue;
        }
        if (intent.status !== 'canceled') {
          await deps.stripe.paymentIntents.cancel(
            purchase.intent_id,
            {},
            { idempotencyKey: idempotencyKeys.cancelIntent(purchase.intent_id) },
          );
        }
      }
      if (await rpc<boolean>(deps.db, 'credit_purchase_expired', { p_purchase_id: purchase.purchase_id })) {
        result.expired += 1;
      }
    } catch (err) {
      console.error(`run-payment-jobs: expiring credit purchase ${purchase.purchase_id} failed:`, err);
      result.failed += 1;
    }
  }
  return result;
}
