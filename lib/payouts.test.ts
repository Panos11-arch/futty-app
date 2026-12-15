// P4d: the Payouts screen's words. Every amount is the server's.
import { i18n } from '@/lib/i18n';
import { bookingMoney, overview } from '@/lib/payouts.fixtures';
import {
  accountWords,
  balanceWords,
  beforePayoutsWords,
  bookingMoneyLines,
  cyprusWhen,
  describePayoutError,
  openStripe,
  owedRowWords,
  payoutRowWords,
  payoutStatus,
  purchaseMoneyLines,
  STRIPE_RETURN_URL,
  type StripeDeps,
} from '@/lib/payouts';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));

describe('accountWords: the Stripe account in plain words, with the one thing to do', () => {
  it.each([
    ['not_started', 'Set up payouts', { label: 'Set up payouts', kind: 'onboard' }],
    ['in_progress', 'Finish setting up payouts', { label: 'Finish setup', kind: 'onboard' }],
    ['needs_information', 'Stripe needs more information', { label: 'Update details', kind: 'onboard' }],
    ['disconnected', 'Payouts are disconnected', null],
    ['ready', 'Payouts are on', { label: 'Open Stripe dashboard', kind: 'dashboard' }],
  ] as const)('%s', (status, title, action) => {
    const words = accountWords({ status, venue_live: true, requirements_due: 2 }, '2026-11-01T00:00:00Z');
    expect(words.title).toBe(title);
    expect(words.action).toEqual(action);
  });

  it('needs information: how many details, from Stripe', () => {
    expect(accountWords({ status: 'needs_information', venue_live: true, requirements_due: 1 }, null).body)
      .toBe('Stripe needs one more detail before it can send you money.');
    expect(accountWords({ status: 'needs_information', venue_live: true, requirements_due: 3 }, null).body)
      .toBe('Stripe needs 3 more details before it can send you money.');
  });

  it('ready but not live, or payouts not started there: payouts start once the venue is live', () => {
    expect(accountWords({ status: 'ready', venue_live: false, requirements_due: 0 }, '2026-11-01T00:00:00Z').title)
      .toBe('Payouts start when your venue is live');
    expect(accountWords({ status: 'ready', venue_live: true, requirements_due: 0 }, null).title)
      .toBe('Payouts start when your venue is live');
  });

  it('payouts on: sent once card payments have cleared in Stripe, never "within minutes"', () => {
    const body = accountWords({ status: 'ready', venue_live: true, requirements_due: 0 }, '2026-11-01T00:00:00Z').body;
    expect(body).toContain('once the players\' card payments have cleared in Stripe');
    expect(body).not.toMatch(/minute/);
  });
});

describe('balanceWords: money not sent yet', () => {
  it('nothing waiting: nothing to say', () => {
    expect(balanceWords(overview())).toEqual([]);
  });

  it('on its way, waiting for card payments to clear, in the next payout, and owed to Futty', () => {
    const words = balanceWords(overview({ sending_cents: 11895, waiting_for_balance_cents: 5895, ready_cents: 6000, owed_to_futty_cents: 105 }));
    expect(words).toEqual([
      '€118.95 is on its way to your Stripe account.',
      "€58.95 of it is waiting for players' card payments to clear in Stripe. It's sent as soon as they have.",
      "€60.00 goes in your next payout, once players' card payments have cleared in Stripe.",
      "You owe Futty €1.05 (for example Stripe's fee on a booking you cancelled). It comes off your next payout.",
    ]);
    expect(words.join(' ')).not.toMatch(/minute/);
  });

  it('waiting for payouts to start', () => {
    expect(balanceWords(overview({ can_receive: false, ready_cents: 6000 }))).toEqual(['€60.00 is waiting for payouts to start at your venue.']);
  });
});

describe('payouts and bookings', () => {
  it('a payout row', () => {
    const [two, one] = overview().payouts;
    expect(payoutRowWords(two)).toEqual({
      title: 'Nuevo Campo on Tuesday 17 Nov at 20:00',
      subtitle: 'Tue 17 Nov, 23:05 · and 1 earlier booking',
      amount: '€58.95',
    });
    expect(payoutRowWords(one).subtitle).toBe('Mon 16 Nov, 22:00');
    expect(payoutRowWords({ ...two, bookings: 3 }).subtitle).toContain('and 2 earlier bookings');
  });

  it('R7b: a credit purchase, line by line, as the server sent it (Stripe’s fee is the venue’s)', () => {
    const lines = purchaseMoneyLines({
      credit_purchase_id: 'cp1', name: 'Andreas', paid_at: null, amount_cents: 5000, stripe_fee_cents: 110,
      venue_cents: 4890, this_payout_cents: 4890,
    });
    expect(lines).toEqual([
      { label: 'Credit the player bought', amount: '€50.00' },
      { label: "Stripe's fee", amount: '-€1.10' },
      { label: 'Your money from the app', amount: '€48.90' },
    ]);
    // A purchase payout lists no "earlier bookings".
    const [two] = overview().payouts;
    expect(payoutRowWords({ ...two, booking_id: null, credit_purchase_id: 'cp1', bookings: 0, purchases: 1 }).subtitle)
      .toBe('Tue 17 Nov, 23:05');
  });

  it('statuses', () => {
    expect(payoutStatus('pending')).toEqual({ pill: 'pending', words: 'Being sent' });
    expect(payoutStatus('pending', true)).toEqual({ pill: 'pending', words: 'Waiting for card payments to clear' });
    expect(payoutStatus('sent', true)).toEqual({ pill: 'paid', words: 'Sent to Stripe' });
    expect(payoutStatus('sent')).toEqual({ pill: 'paid', words: 'Sent to Stripe' });
    expect(payoutStatus('reversed')).toEqual({ pill: 'refunded', words: 'Reversed' });
  });

  it('a booking from before Futty payouts: written from its venue, day and start time', () => {
    const row = {
      booking_id: 'b0', label: 'Nuevo Campo on Friday 4 Dec at 20:00', venue_cents: 6000,
      booking_day: '2026-12-04', start_time: '20:00:00', venue_name: 'Nuevo Campo',
    };
    expect(beforePayoutsWords(row)).toEqual({
      title: 'Nuevo Campo · Fri 4 Dec · 20:00',
      subtitle: 'Before Futty payouts: not sent through Futty',
      amount: '€60.00',
    });
  });

  it("a booking from before Futty payouts, from an older server: its label as it is", () => {
    expect(beforePayoutsWords({ booking_id: 'b0', label: 'Nuevo Campo on Friday 6 Nov at 19:00', venue_cents: 6000 })).toEqual({
      title: 'Nuevo Campo on Friday 6 Nov at 19:00',
      subtitle: 'Before Futty payouts: not sent through Futty',
      amount: '€60.00',
    });
    const label = 'Nuevo Campo on Friday 6 Nov at 19:00';
    expect(beforePayoutsWords({ booking_id: 'b0', label, venue_cents: 6000, booking_day: '2026-11-06', start_time: '19:00:00' }).title).toBe(label);
    expect(beforePayoutsWords({ booking_id: 'b0', label, venue_cents: 6000, booking_day: '2026-11-06', venue_name: 'Nuevo Campo' }).title).toBe(label);
    expect(beforePayoutsWords({ booking_id: 'b0', label, venue_cents: 6000, start_time: '19:00:00', venue_name: 'Nuevo Campo' }).title).toBe(label);
  });

  it('Cyprus time', () => {
    expect(cyprusWhen('2026-11-16T10:00:00Z')).toBe('Mon 16 Nov, 12:00');
  });

  it("what a booking paid: the server's amounts as they are", () => {
    expect(bookingMoneyLines(bookingMoney())).toEqual([
      { label: 'Paid by players in the app', amount: '€64.50' },
      { label: "Futty's service fee, after Stripe's fee", amount: '€1.00' },
      { label: "Stripe's fee", amount: '€3.50' },
      { label: 'Futty fee · 10 players × €0.05', amount: '-€0.50' },
      { label: 'Your money from the app', amount: '€59.50' },
      { label: 'Sent to you so far', amount: '€59.50' },
    ]);
  });

  it("F1: Futty's €0.05 per player is its own line; none before it's recorded or on a cancelled booking", () => {
    const labels = (money: Parameters<typeof bookingMoneyLines>[0]) => bookingMoneyLines(money).map((l) => l.label);
    expect(bookingMoneyLines(bookingMoney({ app_fee_cents: 35, app_fee_players: 7, app_fee_per_player_cents: 5 })))
      .toContainEqual({ label: 'Futty fee · 7 players × €0.05', amount: '-€0.35' });
    expect(bookingMoneyLines(bookingMoney({ app_fee_cents: 5, app_fee_players: 1, app_fee_per_player_cents: 5 })))
      .toContainEqual({ label: 'Futty fee · 1 player × €0.05', amount: '-€0.05' });
    expect(labels(bookingMoney({ app_fee_cents: 0, app_fee_players: null, app_fee_per_player_cents: null })))
      .not.toContainEqual(expect.stringContaining('Futty fee'));
    // An older server without the fields: no line.
    expect(labels(bookingMoney({ app_fee_cents: undefined, app_fee_players: undefined, app_fee_per_player_cents: undefined })))
      .not.toContainEqual(expect.stringContaining('Futty fee'));
  });

  it("a cancelled booking: the venue owes Stripe's fee, shown below zero", () => {
    const lines = bookingMoneyLines(bookingMoney({
      taken_cents: 2040, refunded_cents: 2040, futty_cents: -105, stripe_fee_cents: 105, owed_to_futty_cents: 105,
      venue_cents: -105, transferred_cents: -105,
      // A cancelled booking pays no Futty fee (F1).
      app_fee_cents: 0, app_fee_players: null, app_fee_per_player_cents: null,
    }));
    expect(lines).toEqual([
      { label: 'Paid by players in the app', amount: '€20.40' },
      { label: 'Given back to players', amount: '€20.40' },
      { label: "Stripe's fee", amount: '€1.05' },
      { label: 'You owe Futty for this booking', amount: '€1.05' },
      { label: 'Your money from the app', amount: '-€1.05' },
      { label: 'Sent to you so far', amount: '-€1.05' },
    ]);
  });

  it('cash at the venue and credit, either way', () => {
    const labels = (money: Parameters<typeof bookingMoneyLines>[0]) => bookingMoneyLines(money).map((l) => `${l.label}: ${l.amount}`);
    expect(labels(bookingMoney({ paid_at_venue_cents: 1200, credit_held_cents: 580 }))).toEqual(expect.arrayContaining([
      'Paid to you at the venue (never sent): €12.00',
      'Credit given to players (you hold it): €5.80',
    ]));
    expect(labels(bookingMoney({ credit_held_cents: -580 }))).toContain('Paid with credit players held: €5.80');
  });
});

describe('openStripe', () => {
  function deps(overrides: Partial<StripeDeps> = {}): StripeDeps {
    return {
      invoke: jest.fn(async () => ({ data: { url: 'https://connect.stripe.com/setup/x' }, error: null })),
      openAuthSession: jest.fn(async () => ({ type: 'success' })),
      errorCode: jest.fn(async () => 'not_venue_staff'),
      ...overrides,
    };
  }

  it("opens Stripe's link, coming back to the Payouts screen", async () => {
    const d = deps();
    await expect(openStripe('v1', 'onboard', d)).resolves.toBeNull();
    expect(d.invoke).toHaveBeenCalledWith({ venueId: 'v1', action: 'onboard' });
    expect(d.openAuthSession).toHaveBeenCalledWith('https://connect.stripe.com/setup/x', STRIPE_RETURN_URL);
    expect(STRIPE_RETURN_URL).toBe('futtyapp://venue-payouts');
  });

  it("the function's refusal, in words; nothing opened", async () => {
    const d = deps({ invoke: jest.fn(async () => ({ data: null, error: new Error('x') })) });
    await expect(openStripe('v1', 'dashboard', d)).resolves.toBe("Only the venue's owner can see its payouts.");
    expect(d.openAuthSession).not.toHaveBeenCalled();
    const empty = deps({ invoke: jest.fn(async () => ({ data: {}, error: null })) });
    await expect(openStripe('v1', 'onboard', empty)).resolves.toBe("Payouts couldn't be loaded. Try again.");
  });

  it.each([
    ['venue_not_found', 'This venue could not be found.'],
    ['not_onboarded', 'Set up payouts first.'],
    ['payout_not_found', 'That payout could not be found.'],
    ['stripe_unavailable', "Stripe didn't answer. Try again in a minute."],
    ['anything', "Payouts couldn't be loaded. Try again."],
  ])('%s', (code, words) => expect(describePayoutError(code)).toBe(words));
});

// C1 (spec 13, "Refunds and disputes on bought credit"): each amount the
// venue owes back, with its reason, as it comes off the next payout.
describe('owedRowWords (C1)', () => {
  const row = {
    id: 'vp1',
    credit_purchase_id: 'cp1',
    label: 'Credit bought by Andreas K.',
    created_at: '2026-12-07T10:00:00Z',
  };

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each([
    ['credit_purchase_refunded', 5000, 'Credit refunded', '-€50.00'],
    ['credit_purchase_stripe_fee', 100, 'Stripe fee, refunded credit', '-€1.00'],
    ['credit_dispute_lost', 4000, 'Credit lost in a dispute', '-€40.00'],
    ['credit_dispute_fee', 2000, 'Stripe dispute fee', '-€20.00'],
  ] as const)('%s: its reason and the server’s amount', (reason, cents, title, amount) => {
    const words = owedRowWords({ ...row, reason, amount_cents: cents });
    expect(words.title).toBe(title);
    expect(words.amount).toBe(amount);
    expect(words.subtitle).toBe(`Credit bought by Andreas K. · ${cyprusWhen('2026-12-07T10:00:00Z')}`);
  });

  it('Greek: the reasons in Greek', async () => {
    await i18n.changeLanguage('el');
    expect(owedRowWords({ ...row, reason: 'credit_dispute_fee', amount_cents: 2000 }).title).toBe('Χρέωση αμφισβήτησης Stripe');
    expect(owedRowWords({ ...row, reason: 'credit_purchase_refunded', amount_cents: 2000 }).title).toBe('Επιστροφή πίστωσης');
    // N4b-0: the amount and the date the Greek way.
    const words = owedRowWords({ ...row, reason: 'credit_dispute_lost', amount_cents: 123450 });
    expect(words.amount).toBe('-1.234,50\u00A0€');
    expect(words.subtitle).toBe('Credit bought by Andreas K. · Δευ 7 Δεκ, 12:00');
  });
});
