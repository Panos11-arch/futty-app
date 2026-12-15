// S24: Futty AI describes the app as it is on master today: the new
// navigation (S2's tabs, the header's bell and menu, Home's quick actions),
// check-in, "Coming soon" venues, the demo venue, the notifications inbox,
// the Futty Games and Losers pay (B1d), and never an old screen. While
// app_rules.ads_live is off it never offers Premium Plus or mentions ads.
import { ok, strictEqual } from 'node:assert/strict';
import { type AppRules, euros, hours } from '../_shared/rules.ts';
import { CHANGED_RULES, SPEC_RULES } from '../_shared/rules.fixtures.ts';
import { buildSystemPrompt } from './prompt.ts';

const ADS_ON: AppRules = { ...SPEC_RULES, ads_live: true };

/** Any word for ads: "ad", "ads", "advert", "AdMob". Not "add", "load" or "heads". */
const ADS_WORDS = /\b(ads?|adverts?|advertising|admob)\b/i;

function includesAll(prompt: string, facts: string[]) {
  for (const fact of facts) ok(prompt.includes(fact), `needs: ${fact}`);
}

function includesNone(prompt: string, stale: string[]) {
  for (const s of stale) ok(!prompt.includes(s), `no "${s}"`);
}

Deno.test('navigation: the tabs, the header and Home as they are since S2', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, [
    'Home, Community, the round F button, Rankings and Profile',
    'the bell opens Notifications',
    'the menu opens Account',
    'Book a pitch, Find a match, Leagues and Join an event',
    'Account > Play',
    'Help > Ask Tina',
  ]);
  // There is no Book tab, Play tab or Team tab any more.
  includesNone(prompt, ['On the Book tab', 'the Book tab', 'the Play tab', 'the Team tab', 'from the Community tab']);
});

Deno.test('booking path: Book a pitch, a time, the preselected pitch, Continue, Pay', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, [
    'Home > Book a pitch',
    'tap a time',
    'the first free one is preselected',
    'Continue',
  ]);
});

Deno.test("check-in is the captain's tick or the venue's Mark arrived, never a QR code", () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, [
    'the captain ticks who played',
    '"Mark arrived"',
    'There is no QR code to scan for check-in.',
  ]);
  // The only mention of a QR code is the one saying there isn't one.
  ok(prompt.split(/\bQR\b/).length - 1 === 1, 'QR is named once, to say there is none');
  includesNone(prompt, ['scan the venue', "venue's code", 'check-in code', 'Check-in QR']);
});

Deno.test('venues that aren\'t live are "Coming soon" and can\'t be booked yet', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, ['"Coming soon"', "can't be opened or booked yet"]);
});

Deno.test('the demo venue: a demo where no payment is taken', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, [
    'DEMO VENUE',
    'no payment is taken',
    'Whole pitch only',
    'Not available at the demo venue.',
    "Games there don't count",
  ]);
});

Deno.test("the demo venue is described only while every player can see it ('everyone')", () => {
  const everyone = buildSystemPrompt({ ...SPEC_RULES, demo_venue_visibility: 'everyone' });
  ok(everyone.includes('DEMO VENUE'), "'everyone': the section is there");
  const review = buildSystemPrompt({ ...SPEC_RULES, demo_venue_visibility: 'review' });
  ok(!review.includes('DEMO VENUE'), "'review': no section");
  ok(!/demo/i.test(review), "'review': the demo venue isn't mentioned anywhere");
  // Nothing else changes.
  strictEqual(
    review,
    everyone.replace(/\nDEMO VENUE\n(?:- .*\n)+/, ''),
    'the same prompt without that one section',
  );
});

Deno.test('the notifications inbox', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, [
    'NOTIFICATIONS',
    'Today, Last 7 days, Last 30 days and Earlier',
    'Account > Settings > Notifications',
  ]);
});

Deno.test('the Futty Games as they are now, with lives from the rules', () => {
  for (const rules of [SPEC_RULES, CHANGED_RULES]) {
    const prompt = buildSystemPrompt(rules);
    includesAll(prompt, [
      'FUTTY GAMES',
      'Guess the player, Career path, Grid and Quiz',
      `${rules.games_lives_per_day} lives per game each day`,
      'Grid for two',
      'Play a friend',
      'Play the bot',
      'Futty Games reminders',
    ]);
  }
  ok(buildSystemPrompt(CHANGED_RULES).includes('5 lives per game each day'), 'follows the rule');
});

Deno.test('ads off: only Basic and Premium, no Premium Plus and no ads', () => {
  for (const rules of [SPEC_RULES, CHANGED_RULES]) {
    const prompt = buildSystemPrompt(rules);
    ok(!prompt.includes('Premium Plus'), 'no Premium Plus');
    ok(!prompt.includes(rules.premium_plus_price_label), 'no Premium Plus price');
    ok(!ADS_WORDS.test(prompt), `no ads: "${prompt.match(ADS_WORDS)?.[0]}"`);
    ok(!prompt.includes('unlimited lives'), 'no unlimited lives (a Premium Plus perk)');
    ok(!prompt.includes('Watch'), 'no Watch card (a reward video)');
    includesAll(prompt, ['Basic (free)', `Premium: ${rules.premium_price_label} a month`]);
  }
});

Deno.test('ads on: Premium Plus with its price, no ads and unlimited lives', () => {
  const prompt = buildSystemPrompt(ADS_ON);
  includesAll(prompt, [
    `Premium Plus: ${ADS_ON.premium_plus_price_label} a month`,
    'no ads',
    'unlimited lives in Futty Games',
  ]);
});

Deno.test('Premium says only what Premium includes, from the rules and lib/premium.ts personalPremiumPerks', () => {
  for (const rules of [SPEC_RULES, CHANGED_RULES]) {
    const prompt = buildSystemPrompt(rules);
    const line = prompt.split('\n').find((l) => l.startsWith('- Premium: '));
    ok(line, 'a Premium line');
    includesAll(line!, [
      `Premium: ${rules.premium_price_label} a month`,
      'play in leagues and tournaments',
      'La Rouleta',
      `book up to ${rules.window_premium_days} days ahead instead of ${rules.window_standard_days}`,
      rules.fee_premium_cents === 0 ? 'no service fee on your own spot' : `a ${euros(rules.fee_premium_cents)} service fee on your own spot`,
      'nominated for awards',
    ]);
    includesAll(prompt, ['EFEK is free', 'Basic (free): book pitches and join squads']);
    // Team Premium was dropped on 7 December.
    includesNone(prompt, ['Team Premium']);
  }
  // There is no verified badge anywhere in the app.
  ok(!buildSystemPrompt(SPEC_RULES).includes('verified badge'), 'no verified badge');
});

Deno.test('Tina: Futty\'s AI assistant, says she is an AI if asked, never claims to be a person', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, [
    'You are "Tina", Futty\'s AI assistant',
    'If asked, say you are an AI',
    'Never claim to be a person',
  ]);
  includesNone(prompt, ['You are "Futty AI"']);
});

Deno.test('Losers pay (B1d) is in the app: described from the rules, not "not available yet"', () => {
  for (const rules of [SPEC_RULES, CHANGED_RULES]) {
    const prompt = buildSystemPrompt(rules);
    includesAll(prompt, [
      'LOSERS PAY',
      '"Accept Losers pay"',
      `at most ${rules.gipedo_max_days} days ahead and at least ${hours(rules.gipedo_opponent_hours)} before kickoff`,
      `plus ${euros(rules.fee_pay_all_cents)} for every player on both sides`,
      `twice their share with the ${euros(rules.fee_each_pays_cents)} fee`,
      'a draw or a dispute takes half of every hold',
    ]);
    ok(!prompt.includes("Losers pay isn't available for new bookings yet"), 'it is available');
  }
});

Deno.test('invites: opposition invites close before kickoff, player invites stay open until kickoff', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, ['Opposition invites close 24 hours before kickoff.', 'Player invites stay open until kickoff']);
});

Deno.test('skill level replaces XP on profiles; XP is kept only for its dispute penalty', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, ['a skill level from 1.0 to 10.0', 'provisional', 'Friendly games never move a level']);
});

// Bug hunt 11–12 December, bug 7: Tina didn't know where La Rouleta is.
Deno.test('La Rouleta: where to book it, where to join one, and Premium only', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, [
    'LA ROULETA (Premium only)',
    'on the venue\'s Book tab tap "La Rouleta" (4 teams, 2 pitches, 2 hours)',
    'two pitches side by side of that format free for the two hours',
    'Home > Join an event lists public La Rouletas',
    'a Basic player is offered Go Premium',
  ]);
});

// Bug hunt 15 December, bug 14: asked from Help to cancel a booking, Tina
// said the fee was a flat €0.50. Spec 13 ("Venue cancellation policy"): it is
// per player, so a booker who paid for everyone on a 7-a-side pays it 14
// times (€7.00, as the booking screen shows). And a cash share has only its
// card fee at stake until the venue ticks the cash (example 14).
Deno.test('bug 14: the cancellation fee is per player, never a flat fee for a booking paid for everyone', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, [
    'the cancellation fee is €0.50 per player',
    'Paying for your own spot: €0.50 is kept and the rest goes back the way it was paid: to the card',
    'A booker who paid for everyone pays €0.50 for each player covered: €5.00 on a 5-a-side pitch (10 players), €7.00 on a 7-a-side (14 players)',
    'Never quote €0.50 alone as the fee for a booking paid for everyone.',
  ]);
  includesNone(prompt, ['(exactly at the cutoff still counts as before): €0.50 is kept']);
});

Deno.test('bug 14: the per-player examples follow app_rules', () => {
  const prompt = buildSystemPrompt({ ...SPEC_RULES, cancel_fee_cents: 100 });
  includesAll(prompt, ['the cancellation fee is €1.00 per player', '€10.00 on a 5-a-side pitch (10 players), €14.00 on a 7-a-side (14 players)']);
});

Deno.test('bug 14: a cash share before the venue ticks the cash: only the card fee is at stake', () => {
  const prompt = buildSystemPrompt(SPEC_RULES);
  includesAll(prompt, [
    'Pitch part to be paid in cash, not yet marked as paid by the venue: only the €0.45 service fee paid by card is at stake: it goes back to the card in the free time, and after that it is kept and nothing comes back.',
    'Cash already marked as paid by the venue: the €0.50 is kept from the service fee paid by card first, then from the cash, and the venue hands the rest of the cash back.',
  ]);
});
