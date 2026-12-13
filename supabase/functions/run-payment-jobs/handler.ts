// The payment timing job (docs/specs/13-payments-bookings.md, "When money is
// held and taken"), for bookings made since P4a:
//   1. takes (captures) every share whose free hour is over (60 minutes
//      after its hold, or 6 hours before kickoff if that's sooner); a failed
//      capture is tried again after 1, 5, 15, 60 minutes, then hourly, and
//      the third failure raises an admin alert (share_capture_failed);
//   2. cancels every booking whose booker didn't complete payment within 15
//      minutes, releasing its pitches and any money on it. What the booker
//      started (a payment, or a card saved with a SetupIntent) is checked at
//      Stripe first and judged by Stripe's event time;
//   3. finishes giving back the money on every cancelled booking that still
//      has some (a release run that died part-way);
//   4. places every booker's guarantee hold that is due (72 hours before
//      kickoff, or a retry 6 hours after a failure, until kickoff), and
//      looks up at Stripe any hold that got no answer;
//   5. retries every release or refund that failed before;
//   6. cancellations (P4b): finishes any Stripe work a cancellation left
//      (a hold to release, a kept share to take), sends the card refund to
//      every player who didn't choose credit within 48 hours, retries the
//      booker's whole-team charge every 6 hours until the original
//      kickoff, and expires venue credit 12 months after it was issued.
//      P1a (the 7 December policy): card refunds go out at once
//      (refund_part), and the card part a 5 v 5 -> 6 v 6 switch gives back
//      is refunded (switch_refunds_due);
//   7. gives back venue credit set aside for a payment not completed within
//      15 minutes (the intent is cancelled at Stripe first);
//   8. retries every booking's match sync that failed (spec 13, "Bookings
//      and their match"): after 1, 5, 15, then every 60 minutes, until it
//      succeeds or the match is void. The database records each failure
//      and raises the one admin alert at the third;
//   9. Gipedo Pano (P8, _shared/gipedo.ts): lapses opponents' offers not
//      held within 15 minutes, asks the booking captain to choose when
//      there's no opponent 24 hours before kickoff (and cancels free with no
//      choice by 6 hours before), settles every match with a final result
//      and carries out each settlement at Stripe. It runs before step 3, so
//      a booking it cancels has its hold released in the same run.
//  10. Booking v2 (B1c): side B's captain who didn't pay or hold his part
//      within the 15-minute payment window loses side B and the invite
//      reopens (booking_side_b_lapse_due). It runs before step 3, so what
//      he started at Stripe is released in the same run. S20A (b): the same
//      for a card player who accepted an invite (booking_player_lapse_due,
//      15 minutes or kickoff), and unanswered player invites expire at
//      kickoff (booking_invites_expire_due). 24 hours before
//      kickoff with no side B, the lone captain is asked to choose
//      (booking_no_opponent_due), and reminded once 2 hours before the
//      6-hour cut-off (B3, booking_no_opponent_reminder_due, the lead from
//      app_rules); with no choice by 6 hours before, it's
//      cancelled free (booking_no_opponent_auto_cancel_due) and the release
//      step gives everything back in the same run. Once a half pitch with
//      an odd price is played, the cent Futty absorbs is recorded as a
//      transfer to the venue (booking_odd_cent_due). B1d: each Losers pay
//      guarantee is counted 24 hours before kickoff, for the side's spots
//      still without a hold (losers_pay_count_guarantees), before step 4
//      places any guarantee hold.
//  11. S10B tournament entries (_shared/tournament-entry.ts): each
//      tournament whose registration deadline has passed is handled
//      (unpaid subs dropped, teams whose starters haven't all paid
//      released, the waiting list), then every entry refund due is sent
//      to Stripe in full and recorded.
//  12. R7b credit purchases (_shared/credit-purchases.ts): one not paid
//      within 30 minutes expires, its payment cancelled at Stripe first.
//  13. P4a La Rouleta (_shared/rouleta.ts): from 24 hours 30 minutes before
//      kickoff, every player of one still missing teams is told once
//      (la_rouleta_send_warnings); at 24 hours it is cancelled with fewer
//      than 4 teams (its holds released by step 3 in the same run) or
//      confirmed, each team's split fixed (la_rouleta_deadline_tick). Each
//      saved card is held from 7 days before kickoff (la_rouleta_holds_due),
//      and at confirmation each fixed share is taken from its hold
//      (la_rouleta_captures_due, a partial capture).
//  14. P3a orders from a venue's menu (_shared/venue-orders.ts): every order
//      refund due (one cancel-order, refund-order or cancel-booking couldn't
//      send, or a trigger made due) is sent to the card, keyed by the order,
//      and recorded; an order not paid within 30 minutes expires, its
//      payment cancelled at Stripe first.
//  15. Spec 13 moving bookings (_shared/move-format.ts): a move to a bigger
//      format charges its difference off-session on the booker's card (the
//      webhook moves the booking), and one unpaid by its deadline expires,
//      its payment cancelled at Stripe first; a move to a smaller format
//      refunds the pitch price difference.
// Which ones are due is decided in the database, in Cyprus time. One item
// failing never stops the others.
import type Stripe from 'npm:stripe@^22';
import { type Db, rpc } from '../_shared/db.ts';
import { type DueGuarantee, placeGuaranteeHold } from '../_shared/guarantee.ts';
import { runCancellationFees, runCancellationWork, runLateShareRefunds, runSwitchRefunds } from '../_shared/cancellation.ts';
import { releaseUnfinishedCreditReservations } from '../_shared/credit.ts';
import { expireCreditPurchases } from '../_shared/credit-purchases.ts';
import { runTournamentEntryJobs } from '../_shared/tournament-entry.ts';
import { expireVenueOrders, runOrderRefunds } from '../_shared/venue-orders.ts';
import { runGipedoJobs } from '../_shared/gipedo.ts';
import { expireMoveFormatCharges, runMoveFormatCharges, runMoveFormatRefunds } from '../_shared/move-format.ts';
import {
  captureRouletaShare,
  type DueRouletaCapture,
  type DueRouletaHold,
  placeRouletaHold,
} from '../_shared/rouleta.ts';
import { idempotencyKeys } from '../_shared/money.ts';
import { errorText, releaseBookingMoney, releaseOrQueue, runReleaseQueue, stripeFeeCents } from '../_shared/release.ts';

export type Deps = { stripe: Stripe; db: Db };

type DueShare = { share_id: string; booking_id: string; stripe_payment_intent_id: string; amount_cents: number };
type Expiring = {
  booking_id: string;
  booker_share_id?: string | null;
  booker_intent_id: string | null;
  booker_setup_intent_id?: string | null;
  booked_at?: string;
};

// The booker's payment went through (or is going through): its webhook
// decides, by the time Stripe says it happened.
const PAID_OR_PAYING = new Set(['requires_capture', 'processing', 'succeeded']);

export async function runPaymentJobs(deps: Deps) {
  const summary = {
    captured: 0, captureFailed: 0, refunded: 0,
    expired: 0,
    resumed: 0,
    held: 0, holdFailed: 0, holdRetry: 0,
    released: 0, releaseFailed: 0,
    cancellationDone: 0, cancellationFailed: 0,
    switchRefunded: 0, switchRefundFailed: 0,
    lateRefunded: 0, lateRefundFailed: 0,
    feePaid: 0, feeFailed: 0, feeRetry: 0,
    creditExpired: 0,
    creditReleased: 0,
    matchSynced: 0, matchSyncFailed: 0,
    gipedoSettled: 0, gipedoFailed: 0,
    sideBLapsed: 0, playerLapsed: 0, invitesExpired: 0, noOpponent: 0, noOpponentReminded: 0, noOpponentCancelled: 0, oddCent: 0, losersPayGuarantees: 0,
    tournamentsAtDeadline: 0, entryRefunds: 0, entryRefundsFailed: 0,
    creditPurchasesExpired: 0, creditPurchasesFailed: 0,
    rouletaWarned: 0, rouletaDeadlines: 0, rouletaHeld: 0, rouletaHoldFailed: 0, rouletaHoldRetry: 0,
    rouletaCaptured: 0, rouletaCaptureFailed: 0,
    orderRefunds: 0, orderRefundsFailed: 0, ordersExpired: 0, ordersExpiryFailed: 0,
    moveFormatSent: 0, moveFormatBooker: 0, moveFormatRetry: 0, moveFormatExpired: 0, moveFormatExpiryFailed: 0,
    moveFormatRefunded: 0, moveFormatRefundFailed: 0,
  };

  for (const share of await rpc<DueShare[]>(deps.db, 'shares_due_for_capture')) {
    try {
      // The same key on every run: if a run dies after Stripe captured, the
      // next run's capture is the same request, not a second charge.
      const intent = await captureShare(deps, share);
      // Fee not ready: the share stays 'authorized' and backs off (below);
      // the next run's capture is the same request, which Stripe replays
      // without taking anything again, and the fee is read once attached.
      const result = await rpc<{ result: string; reason?: string }>(deps.db, 'share_captured', {
        p_share_id: share.share_id,
        p_amount_cents: intent.amount_received,
        p_stripe_fee_cents: await stripeFeeCents(deps.stripe, intent),
      });
      if (result.result === 'refund') {
        // The booking was cancelled while this was being taken.
        await releaseOrQueue(deps, {
          booking_id: share.booking_id, share_id: share.share_id, intent_id: intent.id, reason: result.reason ?? 'booking_cancelled',
        });
        summary.refunded += 1;
      } else {
        summary.captured += 1;
      }
    } catch (err) {
      // Left 'authorized', tried again after its back-off.
      console.error(`run-payment-jobs: capture failed for share ${share.share_id}:`, err);
      summary.captureFailed += 1;
      try {
        await rpc(deps.db, 'share_capture_failed', { p_share_id: share.share_id, p_error: errorText(err) });
      } catch (recordErr) {
        console.error(`run-payment-jobs: couldn't record the failed capture of share ${share.share_id}:`, recordErr);
      }
    }
  }

  for (const booking of await rpc<Expiring[]>(deps.db, 'bookings_past_payment_window')) {
    try {
      if (await expireIfUnpaid(deps, booking)) summary.expired += 1;
    } catch (err) {
      // Left as it is: the next run looks again.
      console.error(`run-payment-jobs: payment window check failed for booking ${booking.booking_id}:`, err);
    }
  }

  try {
    const gipedo = await runGipedoJobs(deps);
    summary.gipedoSettled = gipedo.captured + gipedo.released + gipedo.gone;
    summary.gipedoFailed = gipedo.failed;
  } catch (err) {
    console.error('run-payment-jobs: Gipedo Pano jobs failed:', err);
  }

  for (const [key, fn] of [
    ['sideBLapsed', 'booking_side_b_lapse_due'],
    // S20A (b): an invited card player's 15 minutes; unanswered invites at kickoff.
    ['playerLapsed', 'booking_player_lapse_due'],
    ['invitesExpired', 'booking_invites_expire_due'],
    ['noOpponent', 'booking_no_opponent_due'],
    ['noOpponentReminded', 'booking_no_opponent_reminder_due'],
    ['noOpponentCancelled', 'booking_no_opponent_auto_cancel_due'],
    ['oddCent', 'booking_odd_cent_due'],
    ['losersPayGuarantees', 'losers_pay_count_guarantees'],
    // P4a: the La Rouleta warning, then its deadline (before step 3, so a
    // cancelled one's holds are released in the same run).
    ['rouletaWarned', 'la_rouleta_send_warnings'],
    ['rouletaDeadlines', 'la_rouleta_deadline_tick'],
  ] as const) {
    try {
      summary[key] = await rpc<number>(deps.db, fn);
    } catch (err) {
      console.error(`run-payment-jobs: ${fn} failed:`, err);
    }
  }

  for (const { booking_id } of await rpc<{ booking_id: string }[]>(deps.db, 'bookings_with_money_to_release')) {
    try {
      await releaseBookingMoney(deps, booking_id, 'booking_cancelled');
      summary.resumed += 1;
    } catch (err) {
      // Still on the booking: found again next run.
      console.error(`run-payment-jobs: finishing the release of booking ${booking_id} failed:`, err);
    }
  }

  for (const guarantee of await rpc<DueGuarantee[]>(deps.db, 'guarantees_due_for_hold', {})) {
    try {
      const result = await placeGuaranteeHold(deps, guarantee);
      if (result === 'held') summary.held += 1;
      if (result === 'failed') summary.holdFailed += 1;
      if (result === 'retry') summary.holdRetry += 1;
    } catch (err) {
      console.error(`run-payment-jobs: guarantee ${guarantee.guarantee_id} failed:`, err);
    }
  }

  try {
    for (const hold of await rpc<DueRouletaHold[]>(deps.db, 'la_rouleta_holds_due', {})) {
      try {
        const result = await placeRouletaHold(deps, hold);
        if (result === 'held') summary.rouletaHeld += 1;
        if (result === 'failed') summary.rouletaHoldFailed += 1;
        if (result === 'retry') summary.rouletaHoldRetry += 1;
      } catch (err) {
        console.error(`run-payment-jobs: La Rouleta hold for share ${hold.share_id} failed:`, err);
      }
    }
  } catch (err) {
    console.error('run-payment-jobs: La Rouleta holds failed:', err);
  }
  try {
    for (const share of await rpc<DueRouletaCapture[]>(deps.db, 'la_rouleta_captures_due')) {
      try {
        await captureRouletaShare(deps, share);
        summary.rouletaCaptured += 1;
      } catch (err) {
        // Left 'authorized', tried again after its back-off.
        console.error(`run-payment-jobs: La Rouleta capture failed for share ${share.share_id}:`, err);
        summary.rouletaCaptureFailed += 1;
        try {
          await rpc(deps.db, 'share_capture_failed', { p_share_id: share.share_id, p_error: errorText(err) });
        } catch (recordErr) {
          console.error(`run-payment-jobs: couldn't record the failed capture of share ${share.share_id}:`, recordErr);
        }
      }
    }
  } catch (err) {
    console.error('run-payment-jobs: La Rouleta captures failed:', err);
  }

  const queue = await runReleaseQueue(deps);
  summary.released = queue.released;
  summary.releaseFailed = queue.failed;

  // One part failing never stops the others.
  try {
    const work = await runCancellationWork(deps, null);
    summary.cancellationDone = work.done;
    summary.cancellationFailed = work.failed;
  } catch (err) {
    console.error('run-payment-jobs: cancellation work failed:', err);
  }
  try {
    const switched = await runSwitchRefunds(deps);
    summary.switchRefunded = switched.done;
    summary.switchRefundFailed = switched.failed;
  } catch (err) {
    console.error('run-payment-jobs: switch refunds failed:', err);
  }
  try {
    const late = await runLateShareRefunds(deps);
    summary.lateRefunded = late.done;
    summary.lateRefundFailed = late.failed;
  } catch (err) {
    console.error('run-payment-jobs: late refunds failed:', err);
  }
  try {
    const fees = await runCancellationFees(deps);
    summary.feePaid = fees.paid;
    summary.feeFailed = fees.failed;
    summary.feeRetry = fees.retry;
  } catch (err) {
    console.error('run-payment-jobs: cancellation charges failed:', err);
  }
  try {
    // Safe on every run: only credit past its expiry, once.
    summary.creditExpired = await rpc<number>(deps.db, 'expire_venue_credits');
  } catch (err) {
    console.error('run-payment-jobs: expiring credit failed:', err);
  }
  try {
    summary.creditReleased = (await releaseUnfinishedCreditReservations(deps)).released;
  } catch (err) {
    console.error('run-payment-jobs: releasing unfinished credit failed:', err);
  }
  try {
    const sync = await retryMatchSyncs(deps);
    summary.matchSynced = sync.synced;
    summary.matchSyncFailed = sync.failed;
  } catch (err) {
    console.error('run-payment-jobs: match sync retries failed:', err);
  }
  try {
    Object.assign(summary, await runTournamentEntryJobs(deps));
  } catch (err) {
    console.error('run-payment-jobs: tournament entries failed:', err);
  }
  try {
    const purchases = await expireCreditPurchases(deps);
    summary.creditPurchasesExpired = purchases.expired;
    summary.creditPurchasesFailed = purchases.failed;
  } catch (err) {
    console.error('run-payment-jobs: expiring credit purchases failed:', err);
  }
  const orderRefunds = await runOrderRefunds(deps);
  summary.orderRefunds = orderRefunds.refunded;
  summary.orderRefundsFailed = orderRefunds.failed;
  try {
    const orders = await expireVenueOrders(deps);
    summary.ordersExpired = orders.expired;
    summary.ordersExpiryFailed = orders.failed;
  } catch (err) {
    console.error('run-payment-jobs: expiring orders failed:', err);
  }
  // Spec 13 moving bookings: expiries first, so a deadline that passed is
  // never charged again.
  try {
    const expired = await expireMoveFormatCharges(deps);
    summary.moveFormatExpired = expired.expired;
    summary.moveFormatExpiryFailed = expired.failed;
  } catch (err) {
    console.error('run-payment-jobs: expiring format changes failed:', err);
  }
  try {
    const charges = await runMoveFormatCharges(deps);
    summary.moveFormatSent = charges.sent;
    summary.moveFormatBooker = charges.booker;
    summary.moveFormatRetry = charges.retry;
  } catch (err) {
    console.error('run-payment-jobs: format change charges failed:', err);
  }
  try {
    const refunds = await runMoveFormatRefunds(deps);
    summary.moveFormatRefunded = refunds.refunded;
    summary.moveFormatRefundFailed = refunds.failed;
  } catch (err) {
    console.error('run-payment-jobs: format change refunds failed:', err);
  }

  return summary;
}

/** Failed match syncs whose next try is due. sync_booking_match catches the
 *  match code's error itself, records it and returns false; one booking
 *  failing never stops the others. */
/** Takes a share's hold, keyed on the share so every run sends the same
 *  request. Refused because the share was already taken (e.g. by a run
 *  whose recording failed, once Stripe has forgotten the key), the taken
 *  intent is returned to be recorded; anything else is thrown as it was. */
async function captureShare(deps: Deps, share: DueShare): Promise<Stripe.PaymentIntent> {
  try {
    return await deps.stripe.paymentIntents.capture(
      share.stripe_payment_intent_id,
      { expand: ['latest_charge.balance_transaction'] },
      { idempotencyKey: idempotencyKeys.capture(share.share_id) },
    );
  } catch (err) {
    let intent: Stripe.PaymentIntent;
    try {
      intent = await deps.stripe.paymentIntents.retrieve(share.stripe_payment_intent_id, {
        expand: ['latest_charge.balance_transaction'],
      });
    } catch {
      throw err;
    }
    if (intent.status !== 'succeeded') throw err;
    return intent;
  }
}

async function retryMatchSyncs(deps: Deps): Promise<{ synced: number; failed: number }> {
  const result = { synced: 0, failed: 0 };
  for (const { booking_id } of await rpc<{ booking_id: string }[]>(deps.db, 'booking_match_syncs_due')) {
    try {
      if (await rpc<boolean>(deps.db, 'sync_booking_match', { p_booking_id: booking_id })) result.synced += 1;
      else result.failed += 1;
    } catch (err) {
      // Still queued: found again next run.
      console.error(`run-payment-jobs: match sync for booking ${booking_id} failed:`, err);
      result.failed += 1;
    }
  }
  return result;
}

/** A booking past its 15-minute window: what the booker started is checked
 *  at Stripe; a payment that went through is left to its webhook, a card
 *  saved in time counts by Stripe's event time. Otherwise whatever the
 *  booker started is cancelled, so it can't complete late, and the booking
 *  expires. Returns whether it expired. */
async function expireIfUnpaid(deps: Deps, booking: Expiring): Promise<boolean> {
  if (booking.booker_intent_id) {
    const intent = await deps.stripe.paymentIntents.retrieve(booking.booker_intent_id);
    if (PAID_OR_PAYING.has(intent.status)) return false;
    if (intent.status !== 'canceled') {
      await deps.stripe.paymentIntents.cancel(intent.id, {}, { idempotencyKey: idempotencyKeys.cancelIntent(intent.id) });
    }
  } else if (booking.booker_setup_intent_id) {
    const setupIntent = await deps.stripe.setupIntents.retrieve(booking.booker_setup_intent_id);
    if (setupIntent.status === 'processing') return false;
    if (setupIntent.status === 'succeeded') return await settleSavedCard(deps, booking, setupIntent);
    if (setupIntent.status !== 'canceled') {
      await deps.stripe.setupIntents.cancel(setupIntent.id, {}, { idempotencyKey: idempotencyKeys.cancelIntent(setupIntent.id) });
    }
  }

  if (await rpc<boolean>(deps.db, 'expire_unpaid_booking', { p_booking_id: booking.booking_id })) {
    await releaseBookingMoney(deps, booking.booking_id, 'payment_window_expired');
    return true;
  }
  return false;
}

/** The booker saved their card: settled exactly as the webhook would, at
 *  the time of Stripe's setup_intent.succeeded event. Inside the window it
 *  counts; after it, the booking expires and its money goes back. */
async function settleSavedCard(deps: Deps, booking: Expiring, setupIntent: Stripe.SetupIntent): Promise<boolean> {
  const at = await savedAt(deps.stripe, setupIntent.id, booking.booked_at);
  if (!at) return false; // Stripe hasn't listed the event yet: next run.
  const pm = setupIntent.payment_method;
  const result = await rpc<{ result: string }>(deps.db, 'share_card_saved', {
    p_share_id: booking.booker_share_id,
    p_setup_intent_id: setupIntent.id,
    p_payment_method_id: typeof pm === 'string' ? pm : pm?.id ?? null,
    p_at: at,
  });
  if (result.result !== 'expired') return false;
  await releaseBookingMoney(deps, booking.booking_id, 'payment_window_expired');
  return true;
}

/** When Stripe says this SetupIntent succeeded: its setup_intent.succeeded
 *  event, made since the booking. */
async function savedAt(stripe: Stripe, setupIntentId: string, bookedAt: string | undefined): Promise<string | null> {
  const since = bookedAt ? Math.floor(Date.parse(bookedAt) / 1000) : undefined;
  let startingAfter: string | undefined;
  for (;;) {
    const page = await stripe.events.list({
      type: 'setup_intent.succeeded',
      ...(since !== undefined ? { created: { gte: since } } : {}),
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    const event = page.data.find((e) => (e.data.object as { id?: string }).id === setupIntentId);
    if (event) return new Date(event.created * 1000).toISOString();
    if (!page.has_more || page.data.length === 0) return null;
    startingAfter = page.data[page.data.length - 1].id;
  }
}
