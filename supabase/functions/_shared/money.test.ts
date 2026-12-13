// Money helpers for Edge Functions. The money maths and spec 13's worked
// examples are tested in the database (supabase/tests/pay-modes-1-amounts.test.sql,
// pay-booking-screens-1-quote.test.sql), where every fee comes from app_rules.
import { strictEqual } from 'node:assert/strict';
import { cardChargeCents, idempotencyKeys, orderServiceFeeCents, stripeCardFeeCents } from './money.ts';

Deno.test('the card charge follows from a share\'s breakdown', () => {
  strictEqual(cardChargeCents({ pitch_cents: 600, fee_cents: 80, payment_method: 'card' }), 680);
  strictEqual(cardChargeCents({ pitch_cents: 600, fee_cents: 80, payment_method: 'cash' }), 80);
  strictEqual(cardChargeCents({ pitch_cents: 6000, fee_cents: 495, payment_method: 'card' }), 6495);
  strictEqual(cardChargeCents({ pitch_cents: 600, fee_cents: 80, payment_method: 'card', credit_cents: 500 }), 180,
    'credit pays part of the pitch');
  strictEqual(cardChargeCents({ pitch_cents: 600, fee_cents: 0, payment_method: 'card', credit_cents: 600 }), 0,
    'a Premium share paid with €6.00 credit');
});

// R7a (spec 13, "Credit pays the service fee"): credit pays the pitch part
// first, then the fee; fee_cents is the fee the card pays and
// credit_fee_cents the fee paid from credit. The same examples as
// supabase/tests/pay-r7a-credit-pays-fee.test.sql.
Deno.test('credit pays the service fee too', () => {
  strictEqual(
    cardChargeCents({ pitch_cents: 600, fee_cents: 0, payment_method: 'card', credit_cents: 680, credit_fee_cents: 80 }),
    0,
    '€20.00 credit on a €6.80 share: all from credit',
  );
  strictEqual(
    cardChargeCents({ pitch_cents: 600, fee_cents: 80, payment_method: 'card', credit_cents: 500, credit_fee_cents: 0 }),
    180,
    '€5.00 credit + €1.80 by card',
  );
  strictEqual(
    cardChargeCents({ pitch_cents: 600, fee_cents: 50, payment_method: 'card', credit_cents: 630, credit_fee_cents: 30 }),
    50,
    '€6.30 credit + €0.50 by card',
  );
  strictEqual(
    cardChargeCents({ pitch_cents: 6000, fee_cents: 550, payment_method: 'card', credit_cents: 5000, credit_fee_cents: 0 }),
    1550,
    'the booker paying for everyone: €50 credit + €15.50 by card',
  );
  strictEqual(
    cardChargeCents({ pitch_cents: 6000, fee_cents: 0, payment_method: 'card', credit_cents: 6550, credit_fee_cents: 550 }),
    0,
    '€65.50 credit pays it all',
  );
});

// The same examples as supabase/tests/pay-cancellations-7-credit.test.sql.
Deno.test('idempotency keys are built from our ids and stable on retry', () => {
  const card = { shareId: 's1', amountCents: 680, method: 'card', captureMethod: 'manual', previousIntentId: null } as const;
  strictEqual(idempotencyKeys.shareIntent(card), 'share-s1-680-card-manual-after-none');
  strictEqual(idempotencyKeys.shareIntent(card), idempotencyKeys.shareIntent({ ...card }), 'the same request, the same key');
  strictEqual(idempotencyKeys.shareIntent({ ...card, previousIntentId: 'pi_old' }), 'share-s1-680-card-manual-after-pi_old');
  strictEqual(idempotencyKeys.legacyShareIntent('s1', null), 'share-s1-after-none');
  strictEqual(idempotencyKeys.capture('s1'), 'capture-share-s1');
  strictEqual(idempotencyKeys.cancelIntent('pi_1'), 'cancel-pi_1');
  strictEqual(idempotencyKeys.refund('pi_1', 680), 'refund-pi_1-680');
  strictEqual(idempotencyKeys.cancelRefund('l1'), 'cancel-refund-l1', 'P1a: one refund per cancellation line');
  strictEqual(idempotencyKeys.switchRefund('s1'), 'switch-refund-s1', 'P1a: one switch refund per share');
  // Spec 13, moving bookings (13 December): keyed on the booking and move ids.
  strictEqual(idempotencyKeys.moveFormatCharge('b1', 'm1'), 'move-format-charge-b1-m1');
  strictEqual(idempotencyKeys.moveFormatAppCharge('b1', 'm1'), 'move-format-charge-b1-m1-app');
  strictEqual(idempotencyKeys.moveFormatRefund('b1', 'm1'), 'move-format-refund-b1-m1');
  strictEqual(idempotencyKeys.lateShareRefund('r1'), 'late-share-refund-r1', 'P1d: one refund per late refund');
  strictEqual(idempotencyKeys.guaranteeHold('g1', 'pm_1', 1), 'guarantee-g1-pm_1-attempt-1');
  strictEqual(idempotencyKeys.guaranteeCard('g1', 'pm_1'), 'guarantee-card-g1-after-pm_1');
  strictEqual(idempotencyKeys.guaranteeCard('g1', null), 'guarantee-card-g1-after-none');
  strictEqual(idempotencyKeys.rouletaHold('s1', 'pm_1', 1), 'rouleta-hold-s1-pm_1-attempt-1', 'P4a: a La Rouleta hold');
  strictEqual(idempotencyKeys.rouletaCapture('s1'), 'rouleta-capture-s1', 'P4a: its share taken once');
  strictEqual(idempotencyKeys.customer('p1'), 'customer-p1');
  strictEqual(idempotencyKeys.shareCardSetup('s1', 'cash', null), 'setup-share-s1-cash-after-none');
  strictEqual(idempotencyKeys.shareCardSetup('s1', 'card', null, 'seti_old'), 'setup-share-s1-card-after-none-setup-seti_old');
  strictEqual(idempotencyKeys.cancelFee('f1', 1), 'cancel-fee-f1-attempt-1');
  strictEqual(idempotencyKeys.cancelFee('f1', 2), 'cancel-fee-f1-attempt-2', 'each retry is a new request');
});

Deno.test('P4c keys: a top-up and the guarantee collection are one request each, retries included', () => {
  strictEqual(idempotencyKeys.topUp('i1'), 'top-up-i1');
  strictEqual(idempotencyKeys.topUp('i1'), idempotencyKeys.topUp('i1'), 'a retry after no answer is the same request');
  strictEqual(idempotencyKeys.collectGuarantee('c1'), 'collect-guarantee-c1');
});

Deno.test('P4c keys: paying a debt or a cash part names the amount and the payment it replaces', () => {
  strictEqual(idempotencyKeys.owed('debt', 'd1', 680, null), 'owed-debt-d1-680-after-none');
  strictEqual(idempotencyKeys.owed('cash', 's1', 600, 'pi_old'), 'owed-cash-s1-600-after-pi_old');
  const keys = new Set([
    idempotencyKeys.owed('debt', 'd1', 680, null),
    idempotencyKeys.owed('debt', 'd1', 680, 'pi_old'),
    idempotencyKeys.owed('debt', 'd1', 750, null),
    idempotencyKeys.owed('cash', 'd1', 680, null),
  ]);
  strictEqual(keys.size, 4);
});

Deno.test('a retry with a different amount, method or timing gets a new key', () => {
  const card = { shareId: 's1', amountCents: 680, method: 'card', captureMethod: 'manual', previousIntentId: null } as const;
  const keys = new Set([
    idempotencyKeys.shareIntent(card),
    idempotencyKeys.shareIntent({ ...card, amountCents: 80, method: 'cash' }),
    idempotencyKeys.shareIntent({ ...card, captureMethod: 'automatic' }),
    idempotencyKeys.shareIntent({ ...card, amountCents: 600 }),
  ]);
  strictEqual(keys.size, 4);
});

Deno.test('a guarantee hold on a new card, or a new attempt, gets a new key', () => {
  const keys = new Set([
    idempotencyKeys.guaranteeHold('g1', 'pm_1', 1),
    idempotencyKeys.guaranteeHold('g1', 'pm_2', 1),
    idempotencyKeys.guaranteeHold('g1', 'pm_1', 2),
  ]);
  strictEqual(keys.size, 3);
});

Deno.test('a refund is keyed on the intent and what is left, whatever the reason, so two runs make one refund', () => {
  strictEqual(idempotencyKeys.refund('pi_1', 680), idempotencyKeys.refund('pi_1', 680));
  strictEqual(idempotencyKeys.refund('pi_1', 380), 'refund-pi_1-380', 'a later partial refund is a new request');
});

Deno.test('P8 key: a Gipedo Pano settlement takes one amount once, retries included', () => {
  strictEqual(idempotencyKeys.gipedoCapture('g1', 3275), 'gipedo-capture-g1-3275');
  strictEqual(idempotencyKeys.gipedoCapture('g1', 3275), idempotencyKeys.gipedoCapture('g1', 3275));
});

Deno.test('P8 review: a Gipedo Pano offer made again is a new attempt with its own key', () => {
  const hold = { shareId: 's1', amountCents: 6550, method: 'card' as const, captureMethod: 'manual' as const, previousIntentId: null };
  strictEqual(idempotencyKeys.shareIntent({ ...hold, offerAttempt: 1 }), 'share-s1-6550-card-manual-after-none',
    'the first offer keeps the usual key');
  strictEqual(idempotencyKeys.shareIntent({ ...hold, offerAttempt: null }), 'share-s1-6550-card-manual-after-none');
  strictEqual(idempotencyKeys.shareIntent({ ...hold, offerAttempt: 2 }), 'share-s1-offer-2-6550-card-manual-after-none');
  strictEqual(idempotencyKeys.gipedoRelease('g1'), 'gipedo-release-g1', 'a settlement releasing a hold: keyed on our row');
});

Deno.test('P4d: a transfer and a Connect account are keyed on our row ids', () => {
  strictEqual(idempotencyKeys.payout('po1'), 'payout-po1', 'one payout row, one transfer');
  strictEqual(idempotencyKeys.connectAccount('v1', false), 'connect-account-v1-test', 'one Express account per venue and mode');
  strictEqual(idempotencyKeys.connectAccount('v1', true), 'connect-account-v1-live');
});

Deno.test('B1c key: paying the other half names the amount and the payment it replaces', () => {
  strictEqual(idempotencyKeys.otherHalf('o1', 2275, null), 'other-half-o1-2275-after-none');
  strictEqual(idempotencyKeys.otherHalf('o1', 2275, 'pi_old'), 'other-half-o1-2275-after-pi_old');
});

Deno.test('S10B: a tournament entry payment and its refund are keyed by the payment row', () => {
  strictEqual(idempotencyKeys.tournamentEntry('tp1', null), 'tournament-entry-tp1');
  strictEqual(idempotencyKeys.tournamentEntry('tp1', 'pi_old'), 'tournament-entry-tp1-after-pi_old');
  strictEqual(idempotencyKeys.tournamentEntryRefund('tp1'), 'tournament-entry-refund-tp1');
  strictEqual(idempotencyKeys.tournamentEntryOrphanRefund('pi_x'), 'tournament-entry-orphan-pi_x');
  strictEqual(idempotencyKeys.creditPurchase('cp1'), 'credit-purchase-cp1', 'R7b: one purchase row, one payment');
  strictEqual(idempotencyKeys.creditPurchaseKey('cp1'), 'credit-purchase-key-cp1', 'R7b: its ephemeral key');
});

// P3a (spec 13, "In-app orders from the venue's menu"): one service fee that
// covers Stripe's 1.5% + €0.25 on the whole payment (items + fee), as Stripe
// rounds it, the smallest whole-cent amount that does. The same examples as
// supabase/tests/pay-menu-orders-1-order.test.sql.
Deno.test('P3a: Stripe\'s fee on a payment, rounded to the cent as Stripe rounds it', () => {
  strictEqual(stripeCardFeeCents(533), 33, '1.5% of €5.33 is 7.995 cents, rounded up to 8, + 25');
  strictEqual(stripeCardFeeCents(736), 36, '1.5% of €7.36 is 11.04 cents: 11 + 25');
  strictEqual(stripeCardFeeCents(532), 33, '7.98 cents: 8 + 25');
  strictEqual(stripeCardFeeCents(0), 25);
});

Deno.test('P3a: the order\'s service fee: €5.00 → €0.33, €7.00 → €0.36', () => {
  strictEqual(orderServiceFeeCents(500), 33);
  strictEqual(orderServiceFeeCents(700), 36);
  strictEqual(orderServiceFeeCents(500) - 1 >= stripeCardFeeCents(500 + 32), false, 'a cent less doesn\'t cover it');
});

Deno.test('P3a: the fee always covers Stripe\'s fee on the whole payment, and is the smallest that does', () => {
  for (let items = 1; items <= 20000; items += 1) {
    const fee = orderServiceFeeCents(items);
    if (fee < stripeCardFeeCents(items + fee)) throw new Error(`${items}: ${fee} doesn't cover Stripe`);
    if (fee - 1 >= stripeCardFeeCents(items + fee - 1)) throw new Error(`${items}: ${fee - 1} would cover it too`);
  }
  strictEqual(orderServiceFeeCents(99_000_000), 1_507_640, 'large totals too');
});

Deno.test('P3a: the order fee refuses anything but whole positive cents', () => {
  for (const bad of [0, -1, 1.5, Number.NaN]) {
    let threw = false;
    try {
      orderServiceFeeCents(bad);
    } catch {
      threw = true;
    }
    strictEqual(threw, true, String(bad));
  }
});

Deno.test('P3a: an order\'s payment and its one refund are keyed by the order row', () => {
  strictEqual(idempotencyKeys.venueOrder('o1'), 'venue-order-o1');
  strictEqual(idempotencyKeys.venueOrderKey('o1'), 'venue-order-key-o1');
  strictEqual(idempotencyKeys.venueOrderRefund('o1'), 'venue-order-refund-o1');
});
