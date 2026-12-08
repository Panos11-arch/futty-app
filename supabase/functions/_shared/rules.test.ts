// _shared/rules.ts: spec 13's rules read from public.app_rules, never a default.
import { deepStrictEqual, rejects, strictEqual, throws } from 'node:assert/strict';
import { createDbFake } from './db-fake.ts';
import { days, euros, hours, loadRules, minutes, months, parseRules } from './rules.ts';
import { SPEC_RULES } from './rules.fixtures.ts';


Deno.test('loads the rules from the database, as they are', async () => {
  const fake = createDbFake();
  fake.respond('app_rules_now', { ...SPEC_RULES, id: true, updated_at: '2026-11-15T10:00:00Z' });
  deepStrictEqual(await loadRules(fake.db), SPEC_RULES, 'only the rules, nothing extra');
  strictEqual(fake.callsTo('app_rules_now').length, 1);
});

Deno.test('a changed rule comes through unchanged', async () => {
  const fake = createDbFake();
  fake.respond('app_rules_now', { ...SPEC_RULES, fee_each_pays_cents: 90, refund_cutoff_hours: 4 });
  const rules = await loadRules(fake.db);
  strictEqual(rules.fee_each_pays_cents, 90);
  strictEqual(rules.refund_cutoff_hours, 4);
});

Deno.test('no guessing: missing or broken rules fail', async () => {
  const fake = createDbFake();
  fake.fail('app_rules_now', 'permission denied for function app_rules_now');
  await rejects(() => loadRules(fake.db), /permission denied/);
  throws(() => parseRules(null), /app_rules_missing/);
  throws(() => parseRules({ ...SPEC_RULES, fee_each_pays_cents: undefined }), /fee_each_pays_cents/);
  throws(() => parseRules({ ...SPEC_RULES, refund_cutoff_hours: 6.5 }), /refund_cutoff_hours/);
  // P1a: the cutoffs a venue may choose, a list of whole hours.
  throws(() => parseRules({ ...SPEC_RULES, refund_cutoff_choices: [] }), /refund_cutoff_choices/);
  throws(() => parseRules({ ...SPEC_RULES, refund_cutoff_choices: [6, 'x'] }), /refund_cutoff_choices/);
  throws(() => parseRules({ ...SPEC_RULES, refund_cutoff_default_hours: 12.5 }), /refund_cutoff_default_hours/);
  throws(() => parseRules({ ...SPEC_RULES, weather_thunderstorms: 'yes' }), /weather_thunderstorms/);
  throws(() => parseRules({ ...SPEC_RULES, premium_price_label: '' }), /premium_price_label/);
  // P1: Premium Plus's label is a rule too.
  throws(() => parseRules({ ...SPEC_RULES, premium_plus_price_label: '' }), /premium_plus_price_label/);
  strictEqual(parseRules(SPEC_RULES).premium_plus_price_label, '€7.99');
});

Deno.test('F1: the fees are €0.45 however you pay; the venue pays €0.05 per player, never guessed', () => {
  const rules = parseRules(SPEC_RULES);
  deepStrictEqual([rules.fee_each_pays_cents, rules.fee_pay_all_cents, rules.gipedo_fee_cents, rules.fee_premium_cents],
                  [45, 45, 45, 0]);
  strictEqual(rules.venue_fee_per_player_cents, 5);
  throws(() => parseRules({ ...SPEC_RULES, venue_fee_per_player_cents: undefined }), /venue_fee_per_player_cents/);
  throws(() => parseRules({ ...SPEC_RULES, venue_fee_per_player_cents: 5.5 }), /venue_fee_per_player_cents/);
});

Deno.test('S24: the ads switch and the games lives are rules too, never guessed', () => {
  strictEqual(parseRules(SPEC_RULES).ads_live, false);
  strictEqual(parseRules({ ...SPEC_RULES, ads_live: true }).ads_live, true);
  strictEqual(parseRules(SPEC_RULES).games_lives_per_day, 3);
  throws(() => parseRules({ ...SPEC_RULES, ads_live: undefined }), /ads_live/);
  throws(() => parseRules({ ...SPEC_RULES, ads_live: 'false' }), /ads_live/);
  throws(() => parseRules({ ...SPEC_RULES, games_lives_per_day: undefined }), /games_lives_per_day/);
  throws(() => parseRules({ ...SPEC_RULES, games_lives_per_day: 2.5 }), /games_lives_per_day/);
});

Deno.test("the demo venue's visibility is a rule: 'everyone' or 'review', nothing else", () => {
  strictEqual(parseRules(SPEC_RULES).demo_venue_visibility, 'everyone');
  strictEqual(parseRules({ ...SPEC_RULES, demo_venue_visibility: 'review' }).demo_venue_visibility, 'review');
  throws(() => parseRules({ ...SPEC_RULES, demo_venue_visibility: undefined }), /demo_venue_visibility/);
  throws(() => parseRules({ ...SPEC_RULES, demo_venue_visibility: '' }), /demo_venue_visibility/);
  throws(() => parseRules({ ...SPEC_RULES, demo_venue_visibility: 'Everyone' }), /demo_venue_visibility/);
  throws(() => parseRules({ ...SPEC_RULES, demo_venue_visibility: true }), /demo_venue_visibility/);
});

Deno.test('words for the rules', () => {
  strictEqual(euros(80), '€0.80');
  strictEqual(euros(100), '€1.00');
  strictEqual(euros(-550), '-€5.50');
  throws(() => euros(0.5), /integer cents/);
  strictEqual(hours(6), '6 hours');
  strictEqual(hours(1), '1 hour');
  strictEqual(minutes(15), '15 minutes');
  strictEqual(minutes(1), '1 minute');
  strictEqual(minutes(60), '1 hour');
  strictEqual(minutes(120), '2 hours');
  strictEqual(days(7), '7 days');
  strictEqual(days(1), '1 day');
  strictEqual(months(12), '12 months');
  strictEqual(months(1), '1 month');
});
