// Android re-check, 12 December (N5): on a whole-pitch booking paid for
// everyone (E2E Arena, Sun 13 Dec 18:00, €64.50), Tina said the
// cancellation fee was €0.50; the booking and checkout say €5.00 kept and
// €59.50 back. Opened from that booking, she gets the booking's own moments.
import { ok, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import { bookingRules, bookingRulesBlock } from './booking-rules.ts';

// booking_cancellation_moments for the re-check's booking (b10): free until
// 18:30 today, €5.00 kept and €59.50 back until 06:00 tomorrow (Cyprus).
const MOMENTS = {
  free_until: '2026-12-12T16:30:00Z',
  fee_until: '2026-12-13T04:00:00Z',
  fee_cents: 500,
  card_back_cents: 5950,
  credit_back_cents: 0,
  refund_cutoff_hours: 12,
  no_credit_refunds: true,
};

Deno.test("the re-check's example: €5.00 kept and €59.50 back, never €0.50", () => {
  const block = bookingRulesBlock(MOMENTS);
  ok(block.includes('the cancellation fee for this booking is €5.00, and €59.50 goes back to their card'), block);
  ok(!block.includes('€0.50'), 'not the per-player fee');
  ok(block.includes('Until Sat 12 Dec, 18:30 (Cyprus time): free cancellation, everything back.'), block);
  ok(block.includes('After Sun 13 Dec, 06:00: no refund.'), block);
  ok(block.includes("this booking's own"));
});

Deno.test('no free time and credit back: both said, no free line', () => {
  const block = bookingRulesBlock({ ...MOMENTS, free_until: null, card_back_cents: 300, credit_back_cents: 200, fee_cents: 50 });
  ok(!block.includes('free cancellation'));
  ok(block.includes('€0.50, and €3.00 goes back to their card and €2.00 goes back to their venue credit'), block);
});

Deno.test("reads the booking's moments as the player", async () => {
  const db = createDbFake();
  db.respond('booking_cancellation_moments', MOMENTS);
  const block = await bookingRules(db.db, 'b10');
  ok(block?.includes('€5.00'));
  strictEqual(db.callsTo('booking_cancellation_moments')[0].args.p_booking_id, 'b10');
});

Deno.test('no block when the server gives no moments (not theirs, broken, down)', async () => {
  const failing = createDbFake();
  failing.fail('booking_cancellation_moments', 'not_in_booking');
  strictEqual(await bookingRules(failing.db, 'b1'), null);
  const broken = createDbFake();
  broken.respond('booking_cancellation_moments', { fee_cents: 0.5 });
  strictEqual(await bookingRules(broken.db, 'b1'), null);
});
