// Bug hunt 11–12 December, bug 13: Tina opened from a venue knows that
// venue's cancellation rules, from cancellation_terms(p_venue_id).
import { ok, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import { venueRules, venueRulesBlock } from './venue-rules.ts';

const TERMS = { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12, refund_cutoff_choices: [6, 12, 24], no_credit_refunds: true };

Deno.test("the block carries the venue's own cutoff, fee and free time", () => {
  const block = venueRulesBlock('E2E Arena', TERMS);
  ok(block.includes('venue page of E2E Arena'));
  ok(block.includes('Cancel within 1 hour of paying and get everything back, if you booked more than 12 hours before kickoff.'));
  ok(block.includes('After that, €0.50 per player is kept and the rest goes back to your card, until 12 hours before kickoff.'));
  ok(block.includes('Less than 12 hours before kickoff, there are no refunds.'));
});

Deno.test('a venue whose refunds become credit says so', () => {
  const block = venueRulesBlock('Old Venue', { ...TERMS, no_credit_refunds: false, refund_cutoff_hours: 6 });
  ok(block.includes('After that, €0.50 per player is kept and the rest becomes credit at this venue, until 6 hours before kickoff.'));
});

// 13 December (spec 13, "Moving bookings, refunds until kickoff ...",
// section 2): a venue on "until kickoff" (0 hours).
Deno.test('a venue on "until kickoff": €0.50 per player until kickoff, no cutoff time', () => {
  const block = venueRulesBlock('E2E Arena', { ...TERMS, refund_cutoff_hours: 0 });
  ok(block.includes('- Cancel within 1 hour of paying and get everything back.'));
  ok(block.includes('After that, €0.50 per player is kept and the rest goes back to your card, until kickoff.'));
  ok(block.includes('- Once the game has started, there are no refunds.'));
  ok(!block.includes('0 hours'));
});

// Re-check N5: she said the fee was €0.50 on a whole pitch paid for everyone (€5.00).
Deno.test('the fee is said per player, with what a booker who paid for everyone pays', () => {
  const block = venueRulesBlock('E2E Arena', TERMS);
  ok(block.includes('The €0.50 cancellation fee is per player'));
  ok(block.includes('a booker who paid for everyone pays €0.50 for each player covered'));
  ok(!/€0\.50 is kept/.test(block), 'never "€0.50 is kept" without the unit');
});

Deno.test('reads the terms from the server for that venue', async () => {
  const db = createDbFake();
  db.respond('cancellation_terms', TERMS);
  const block = await venueRules(db.db, (id) => Promise.resolve(id === 'v1' ? 'E2E Arena' : null), 'v1');
  ok(block?.includes('12 hours before kickoff'));
  strictEqual(db.callsTo('cancellation_terms')[0].args.p_venue_id, 'v1');
});

Deno.test('no block when the venue or its terms can’t be read', async () => {
  const db = createDbFake();
  db.respond('cancellation_terms', TERMS);
  strictEqual(await venueRules(db.db, () => Promise.resolve(null), 'v1'), null);
  const failing = createDbFake();
  failing.fail('cancellation_terms', 'boom');
  strictEqual(await venueRules(failing.db, () => Promise.resolve('E2E Arena'), 'v1'), null);
  const broken = createDbFake();
  broken.respond('cancellation_terms', { fee_cents: 0.5 });
  strictEqual(await venueRules(broken.db, () => Promise.resolve('E2E Arena'), 'v1'), null);
  strictEqual(await venueRules(db.db, () => Promise.reject(new Error('down')), 'v1'), null);
});
