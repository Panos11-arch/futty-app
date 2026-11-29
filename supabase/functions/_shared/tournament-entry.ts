// S10B: run-payment-jobs' tournament step (docs/specs/13-payments-bookings.md,
// "Tournament entry (S10B)"). The deadline is handled in the database
// (tournament_deadline_tick: dropping unpaid subs, releasing teams whose
// starters haven't all paid, the waiting list), which marks every refund it
// makes due. Every refund due (the deadline's, a removed player's, a
// withdrawn team's, the organiser's cancel, a payment that landed late) is
// sent to Stripe here: the whole amount, keyed by the payment row, then
// recorded (tournament_entry_refunded). Futty absorbs Stripe's fee. A refund
// Stripe refuses is recorded and tried again on the next run (the database
// alerts an admin on the third refusal). If Stripe says the charge is
// already refunded (a refund made another way), that refund is recorded.
import type Stripe from 'npm:stripe@^22';
import { type Db, rpc } from './db.ts';
import { idempotencyKeys } from './money.ts';
import { errorText } from './release.ts';

export type Deps = { stripe: Stripe; db: Db };

type DueRefund = { payment_id: string; stripe_intent_id: string; amount_cents: number };

export type TournamentEntrySummary = { tournamentsAtDeadline: number; entryRefunds: number; entryRefundsFailed: number };

export async function runTournamentEntryJobs(deps: Deps): Promise<TournamentEntrySummary> {
  const summary: TournamentEntrySummary = { tournamentsAtDeadline: 0, entryRefunds: 0, entryRefundsFailed: 0 };

  try {
    const tick = await rpc<{ tournaments: number }>(deps.db, 'tournament_deadline_tick');
    summary.tournamentsAtDeadline = tick?.tournaments ?? 0;
  } catch (err) {
    // The refunds already due still go; the deadline is tried again next run.
    console.error('run-payment-jobs: the tournament deadline step failed:', err);
  }

  const due = await rpc<DueRefund[]>(deps.db, 'tournament_entry_refunds_due');
  for (const refund of due ?? []) {
    try {
      const made = await deps.stripe.refunds.create(
        {
          payment_intent: refund.stripe_intent_id,
          amount: refund.amount_cents,
          metadata: { kind: 'tournament_entry_refund', payment_id: refund.payment_id },
        },
        { idempotencyKey: idempotencyKeys.tournamentEntryRefund(refund.payment_id) },
      );
      await rpc(deps.db, 'tournament_entry_refunded', { p_payment_id: refund.payment_id, p_refund_id: made.id });
      summary.entryRefunds += 1;
    } catch (err) {
      try {
        const existing = await alreadyRefunded(deps, refund, err);
        if (existing) {
          await rpc(deps.db, 'tournament_entry_refunded', { p_payment_id: refund.payment_id, p_refund_id: existing });
          summary.entryRefunds += 1;
          continue;
        }
      } catch (listErr) {
        err = listErr;
      }
      summary.entryRefundsFailed += 1;
      try {
        await rpc(deps.db, 'tournament_entry_refund_failed', { p_payment_id: refund.payment_id, p_error: errorText(err) });
      } catch (recordErr) {
        console.error(`run-payment-jobs: recording the failed refund of entry ${refund.payment_id} failed:`, recordErr);
      }
    }
  }
  return summary;
}

/** The id of the refund already made on the intent, when Stripe answered
 *  charge_already_refunded; null for any other error. */
async function alreadyRefunded(deps: Deps, refund: DueRefund, err: unknown): Promise<string | null> {
  if ((err as { code?: string })?.code !== 'charge_already_refunded') return null;
  const refunds = await deps.stripe.refunds.list({ payment_intent: refund.stripe_intent_id, limit: 100 });
  const made = refunds.data.find((r) => r.status === 'succeeded' || r.status === 'pending');
  return made?.id ?? null;
}
