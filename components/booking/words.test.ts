// S23a, the words pass for booking and money (spec 15, 0.7 "Words and UX
// rules"): every player- and venue-facing line in the booking, payment, venue
// and Premium files follows the Words rules.
//  - Any line on screen: one line of at most 10 words.
//  - A button: 1-3 words, starting with a verb.
//  - A heading: 1-3 words.
// It reads the source with the shared parser (tests/words-source.ts), so a
// new string in these files is checked without anyone adding it here. A
// ${...} counts as one word; an amount or a name is one word on screen too.
// The verbs, buttons and headings below stay S23a's own, so this checks what
// it checked before the parser was shared.
import fs from 'node:fs';
import path from 'node:path';

import { ROOT, expand, type Found, stringsIn, wordCount } from '@/tests/words-source';

import en from '@/lib/i18n/en.json';

/** The files S23a owns (docs: the S23a prompt). Tests, mocks and test helpers
 *  never reach a screen. */
const FILES = [
  'app/book.tsx',
  'app/booking',
  'app/booking-payment.tsx',
  'app/booking-after-pay.tsx',
  'app/my-bookings.tsx',
  'app/losers-pay-leave.tsx',
  'app/find-opponent.tsx',
  'app/opponent-offer.tsx',
  'app/opposition-invite.tsx',
  'app/saved-search.tsx',
  'app/next-game.tsx',
  'app/venue',
  'app/my-venues.tsx',
  'app/account/payments',
  'app/account/saved-searches.tsx',
  'app/premium-plan.tsx',
  'app/account/premium.tsx',
  'components/booking',
  'components/venue',
  'components/offers',
  'components/premium',
  'lib/booking-errors.ts',
];

const SOURCES = [
  ...FILES,
  ...fs
    .readdirSync(path.join(ROOT, 'app'))
    .filter((f) => /^venue-.*\.tsx$/.test(f))
    .map((f) => `app/${f}`),
].flatMap(expand);

const ALL = SOURCES.flatMap(stringsIn);

/** Longer than 10 words on purpose. The "Rules" link on the payment sheet
 *  opens spec 13's cancellation rules in full (spec 15 0.7, place 2): these are
 *  the rules themselves, as Terms would hold them, not screen copy. */
const RULES_SHEET: string[] = [
  'Cancel for a full refund until x after paying or x before kickoff, whichever comes first.',
  'After that, until x before kickoff, x is kept for each player paid for and the rest becomes credit at this venue. Paying the pitch in cash, only the service fee is at stake.',
  // P1a (decided 7 December): the same rule for a booking under the no-credit policy.
  'After that, until x before kickoff, x is kept for each player paid for and the rest goes back to your card (credit you paid with goes back to your credit). Paying the pitch in cash, at most x is kept and the venue hands back the rest.',
];

/** Buttons whose words are the agreed screens' own (README, "Futty App Screens"). */
const SCREEN_BUTTONS: Record<string, string> = {
  'Find me an opponent': '05-find-a-match.jpg',
  Directions: '03-venue-book-tab.jpg',
  Website: '03-venue-book-tab.jpg',
  // R6: the outline pill that shares the receipt (Futty Redesign 2, 18 Your payments).
  Receipt: 'Futty Redesign 2, 18 Your payments',
};

/** Headings whose words are the agreed screens' own. */
const SCREEN_HEADINGS: Record<string, string> = {
  '6 v 6 on 5-a-side pitches': '23-venue-dashboard-today.jpg',
};

/** A disabled button that states why it can't be pressed: a block (spec 15
 *  0.7, place 3), not an action. */
const BLOCK_STATES = new Set(['Not taking bookings yet']);

/** The first word of every button in these files: what it does. */
const VERBS = new Set(
  (
    'Accept Add Ask Back Block Book Browse Buy Call Cancel Change Check Choose Clear Close Confirm Continue Create Decline ' +
    'Delete Edit Export Find Finish Flag Get Go Hold Invite Join Keep Leave Make Manage Mark Move Offer Open Pay Post ' +
    'Publish Pull Redeem Remove Request Reset Restore Run Save Search See Send Set Share Show Start Stay Stop Switch ' +
    'Try Undo Unpublish Update Upgrade Use View Withdraw Play Skip Suggest Settle Reopen Tick Collect Clear'
  ).split(' '),
);

const BUTTON_PROPS = new Set(['actionLabel', 'confirmLabel']);
const isButton = (f: Found) =>
  BUTTON_PROPS.has(f.prop) ||
  (f.prop === 'label' && /^(Button|.*\.action|.*\.actions|.*\.primaryAction|.*\.secondaryAction)$/.test(f.element)) ||
  (f.prop === 'text' && f.element === 'Button');

const HEADING_ELEMENTS = /^(SectionHeader|Sheet|Banner|EmptyState|Stack\.Screen\.options)$/;
const isHeading = (f: Found) => f.prop === 'title' && HEADING_ELEMENTS.test(f.element);

describe('S23a words', () => {
  it('reads every S23a file', () => {
    expect(SOURCES).toEqual(
      expect.arrayContaining([
        'app/book.tsx',
        'app/venue-dashboard.tsx',
        'components/booking/checkout-view.tsx',
        'components/venue/booking-sheet.tsx',
        'components/premium/plans-view.tsx',
        'lib/booking-errors.ts',
      ]),
    );
    // N4b-4a moved Book, Find a match and the posts' words into lib/i18n's
    // words files (tests/words-app.test.ts checks their rules there), and
    // N4b-4b the booking screen's (338 left, 10 December), and N4b-4c
    // paying's (71 left, 10 December: the venue and Premium files).
    expect(ALL.length).toBeGreaterThan(50);
  });

  it('counts words as spec 15 does', () => {
    expect(wordCount('Pay x')).toBe(2);
    expect(wordCount("6 v 6 isn't offered here. Book 5 v 5.")).toBe(10);
    expect(wordCount('Pitch 2 · 5-a-side')).toBe(3);
  });

  it('every line on screen is at most 10 words', () => {
    const long = ALL.filter((f) => wordCount(f.text) > 10 && !RULES_SHEET.includes(f.text)).map(
      (f) => `${f.where}: ${f.text}`,
    );
    expect(long).toEqual([]);
  });

  it('every button is 1-3 words and starts with a verb', () => {
    const bad = ALL.filter(isButton)
      .filter((f) => !(f.text in SCREEN_BUTTONS) && !BLOCK_STATES.has(f.text))
      .filter((f) => wordCount(f.text) > 3 || !VERBS.has(f.text.split(/[\s,:]/)[0]))
      .map((f) => `${f.where}: ${f.text}`);
    expect(bad).toEqual([]);
  });

  it('every heading is 1-3 words', () => {
    const bad = ALL.filter(isHeading)
      .filter((f) => !(f.text in SCREEN_HEADINGS))
      .filter((f) => wordCount(f.text) > 3)
      .map((f) => `${f.where}: ${f.text}`);
    expect(bad).toEqual([]);
  });

  it('the rules sheet lines are still in the app, word for word', () => {
    // N4b-4c: they moved into lib/i18n's words files (payments.checkout.rules*);
    // a {value} there is an "x" here.
    const rules = en.payments.checkout;
    const texts = new Set(
      [...ALL.map((f) => f.text), rules.rulesFree, rules.rulesCredit, rules.rulesCard].map((text) =>
        text.replace(/\{\w+\}/g, 'x'),
      ),
    );
    for (const line of RULES_SHEET) expect(texts).toContain(line);
  });
});
