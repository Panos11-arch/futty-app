// R6: Payments (Futty Redesign 2, 16 Payments). Every row type, the expiry
// wordings, empty, error, the chips' state and accessibility, 200% text and
// the dark theme. Amounts are the server's, shown as they come.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { PaymentsView, type PaymentsViewProps } from '@/components/booking/payments-view';
import { flatStyle } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import type { ActivityItem, ActivityState, PaymentsOverview } from '@/lib/payments-activity';
import type { Owed } from '@/lib/use-owed';
import { primeRules } from '@/lib/rules.fixtures';

// Spec 13's rules: the collection is 2 hours after the match.
beforeAll(() => primeRules());

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

/** 30 November 2026, 17:40 in Cyprus. */
const NOW = new Date('2026-11-30T15:40:00Z');

const overview: PaymentsOverview = {
  total_credit_cents: 2340,
  venue_count: 2,
  venues: [
    {
      venue_id: 'v1',
      venue_name: 'E2E Arena',
      available_cents: 1860,
      soonest_expires_at: '2027-03-14T08:00:00Z',
      soonest_expiring_cents: 500,
      credits: [],
    },
    {
      venue_id: 'v2',
      venue_name: 'Nuevo Campo',
      available_cents: 480,
      soonest_expires_at: '2027-05-02T08:00:00Z',
      soonest_expiring_cents: 480,
      credits: [],
    },
  ],
};

function item(id: string, over: Partial<ActivityItem>): ActivityItem {
  return {
    id,
    kind: 'share_card',
    at: '2026-11-30T15:40:00Z',
    venue_id: 'v1',
    venue_name: 'E2E Arena',
    booking_id: 'b1',
    booking_day: '2026-11-30',
    start_time: '16:00:00',
    format: '5-a-side',
    amount_cents: -680,
    method: 'card',
    status: 'paid',
    counts: true,
    ...over,
  };
}

/** One of every kind the server lists. */
const items: ActivityItem[] = [
  item('a1', {}),
  item('a2', { status: 'held', counts: false }),
  item('a3', { kind: 'cash_card', amount_cents: -600 }),
  item('a4', { kind: 'credit_spent', method: 'credit', amount_cents: -380 }),
  item('a5', { kind: 'credit_returned', method: 'credit', amount_cents: 380 }),
  item('a6', { kind: 'credit_issued', method: 'credit', source: 'player_cancelled', amount_cents: 480, at: '2026-11-29T10:00:00Z' }),
  item('a7', { kind: 'credit_issued', method: 'credit', source: 'venue_cancelled', amount_cents: 680 }),
  item('a8', { kind: 'credit_issued', method: 'credit', source: 'format_switch', amount_cents: 100 }),
  item('a9', { kind: 'credit_expired', method: 'credit', amount_cents: -200, booking_id: null }),
  item('a10', { kind: 'top_up', amount_cents: -5400, joined_players: 1, capacity: 10 }),
  item('a11', { kind: 'top_up', amount_cents: -150, joined_players: 8, capacity: 10, status: 'pending', counts: false }),
  item('a12', { kind: 'refund', amount_cents: 200 }),
  item('a13', { kind: 'unpaid_spots', amount_cents: -1200 }),
  item('a14', { kind: 'losers_pay', amount_cents: -3000 }),
  item('a15', { kind: 'debt', method: null, reason: 'unpaid_share', status: 'owed', counts: false }),
  item('a16', { kind: 'other_half', amount_cents: -3000 }),
  item('a17', { kind: 'cancellation_fee', amount_cents: -680 }),
  // R7b: credit the player bought at the venue (no booking).
  item('a19', {
    kind: 'credit_added', method: 'credit', source: 'purchased', status: 'added', amount_cents: 5000, booking_id: null,
    booking_day: null, start_time: null, format: null,
  }),
];

const ready = (list: ActivityItem[], over: Partial<ActivityState> = {}): ActivityState => ({
  status: 'ready',
  items: list,
  more: false,
  loadingMore: false,
  moreFailed: false,
  ...over,
});

const owedDebt: Owed = {
  blocked: true,
  debt_cents: 680,
  debts: [
    {
      debt_id: 'd1',
      owed_to: 'venue',
      venue_id: 'v1',
      venue_name: 'E2E Arena',
      booking_id: 'b1',
      amount_cents: 680,
      reason: 'unpaid_share',
      created_at: '2026-11-28T10:00:00Z',
    },
  ],
  payments: [],
};

function props(over: Partial<PaymentsViewProps> = {}): PaymentsViewProps {
  return {
    overview: { status: 'ready', data: overview },
    owed: null,
    activity: ready(items),
    filter: 'all',
    onFilter: jest.fn(),
    onLoadMore: jest.fn(),
    onRetryOverview: jest.fn(),
    onRetryActivity: jest.fn(),
    onRefresh: jest.fn(),
    refreshing: false,
    onOpenBooking: jest.fn(),
    onCards: jest.fn(),
    onPayOwed: jest.fn(),
    onBook: jest.fn(),
    addCredit: false,
    onAddCredit: jest.fn(),
    now: NOW,
    ...over,
  };
}

async function show(ui: ReactElement, settings: Record<string, unknown> = {}) {
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(<TestThemeProvider settings={settings}>{ui}</TestThemeProvider>);
}

describe('PaymentsView: the hero', () => {
  it('your credit, the venue count and Cards; no Add credit while the server has it off', async () => {
    const p = props();
    await show(<PaymentsView {...p} />);
    expect(screen.getByText('Your credit')).toBeTruthy();
    expect(screen.getByTestId('payments-total')).toHaveTextContent('€23.40');
    expect(screen.getByTestId('payments-total').props.accessibilityLabel).toBe('Your credit, 23 euros 40');
    expect(screen.getByTestId('payments-venue-count')).toHaveTextContent('2 venues');
    await fireEvent.press(screen.getByTestId('payments-cards'));
    expect(p.onCards).toHaveBeenCalled();
    expect(screen.queryByText(/Add credit/)).toBeNull();
    expect(screen.queryByTestId('payments-add-credit')).toBeNull();
    expect(screen.queryByTestId('payments-credit-v1-add')).toBeNull();
    expect(screen.queryByText(/this month/i)).toBeNull();
  });

  it('R7b: Add credit in the hero (a venue picker) and on each venue row (that venue), when on', async () => {
    const p = props({ addCredit: true });
    await show(<PaymentsView {...p} />);
    const hero = screen.getByTestId('payments-add-credit');
    expect(hero.props.accessibilityLabel).toBe('Add credit');
    await fireEvent.press(hero);
    expect(p.onAddCredit).toHaveBeenLastCalledWith(null);
    await fireEvent.press(screen.getByTestId('payments-credit-v2-add'));
    expect(p.onAddCredit).toHaveBeenLastCalledWith('v2');
    expect(screen.getByTestId('payments-credit-v2-add').props.accessibilityLabel).toBe('Add credit at Nuevo Campo');
    // The row still reads as one line for VoiceOver, its button apart.
    expect(screen.getByTestId('payments-credit-v2-info').props.accessibilityLabel).toBe(
      'Nuevo Campo, 4 euros 80, Expires 2 May 2027',
    );
  });

  it('R7b: no credit yet, Add credit on: the hero button only', async () => {
    await show(<PaymentsView {...props({ addCredit: true, overview: { status: 'ready', data: { total_credit_cents: 0, venue_count: 0, venues: [] } } })} />);
    expect(screen.getByTestId('payments-add-credit')).toBeTruthy();
    expect(screen.queryByTestId('payments-credit')).toBeNull();
  });

  it('no credit: €0.00 and no venue pill', async () => {
    await show(<PaymentsView {...props({ overview: { status: 'ready', data: { total_credit_cents: 0, venue_count: 0, venues: [] } } })} />);
    expect(screen.getByTestId('payments-total')).toHaveTextContent('€0.00');
    expect(screen.queryByTestId('payments-venue-count')).toBeNull();
    expect(screen.queryByTestId('payments-credit')).toBeNull();
  });

  it('loading: a skeleton; error: one line and Try again', async () => {
    const p = props({ overview: { status: 'loading' } });
    const { rerender } = await show(<PaymentsView {...p} />);
    expect(screen.getByTestId('payments-hero-skeleton')).toBeTruthy();
    const e = props({ overview: { status: 'error', message: 'boom' } });
    await rerender(<PaymentsView {...e} />);
    expect(screen.getByText('Couldn’t load your payments.')).toBeTruthy();
    expect(screen.queryByText('boom')).toBeNull();
    await fireEvent.press(screen.getByText('Try again'));
    expect(e.onRetryOverview).toHaveBeenCalled();
  });
});

describe('PaymentsView: owed and credit by venue', () => {
  it('the owed banner: Home’s sentence, the venue and Pay', async () => {
    const p = props({ owed: owedDebt });
    await show(<PaymentsView {...p} />);
    const banner = screen.getByTestId('payments-owed');
    expect(within(banner).getByText('E2E Arena')).toBeTruthy();
    expect(within(banner).getByText(/€6.80/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('payments-owed-pay'));
    expect(p.onPayOwed).toHaveBeenCalled();
  });

  it('nothing owed: no banner', async () => {
    await show(<PaymentsView {...props({ owed: { blocked: false, debt_cents: 0, debts: [], payments: [] } })} />);
    expect(screen.queryByTestId('payments-owed')).toBeNull();
  });

  it('each venue: initials, the expiry wording, the amount and a spoken label', async () => {
    await show(<PaymentsView {...props()} />);
    expect(screen.getByTestId('payments-credit-v1-expiry')).toHaveTextContent('€5.00 expires 14 Mar 2027');
    expect(screen.getByTestId('payments-credit-v2-expiry')).toHaveTextContent('Expires 2 May 2027');
    expect(within(screen.getByTestId('payments-credit-v1')).getByText('€18.60')).toBeTruthy();
    expect(screen.getByTestId('payments-credit-v2-info').props.accessibilityLabel).toBe('Nuevo Campo, 4 euros 80, Expires 2 May 2027');
  });
});

describe('PaymentsView: activity', () => {
  it.each<[string, string, string, string]>([
    ['a1', 'Your share', 'Card', '-€6.80'],
    ['a2', 'Your share', 'Held on card', '€6.80'],
    ['a3', 'Cash paid by card', 'Card', '-€6.00'],
    ['a4', 'Paid with credit', 'Credit', '-€3.80'],
    ['a5', 'Credit returned', 'Credit', '+€3.80'],
    ['a6', 'Cancelled: became credit', 'Credit', '+€4.80'],
    ['a7', 'Venue cancelled: became credit', 'Credit', '+€6.80'],
    ['a8', 'Switched to 6 v 6: became credit', 'Credit', '+€1.00'],
    ['a9', 'Credit expired', 'Credit', '-€2.00'],
    ['a10', 'Top-up for a short game', '1 of 10 played', '-€54.00'],
    ['a11', 'Top-up for a short game', 'Charged 2 hours after the match', '€1.50'],
    ['a12', 'Refund', 'Card', '+€2.00'],
    ['a13', 'Unpaid spots covered', 'Card', '-€12.00'],
    ['a14', 'Losers pay', 'Card', '-€30.00'],
    ['a15', 'Your share was never paid', 'Owed', '€6.80'],
    ['a16', 'Paid the whole pitch', 'Card', '-€30.00'],
    ['a17', 'Charge for cancelling the whole team', 'Card', '-€6.80'],
    ['a19', 'Credit added', 'Credit', '+€50.00'],
  ])('%s: %s, %s, %s', async (id, title, pill, amount) => {
    // One row at a time: FlatList draws only a first window.
    await show(<PaymentsView {...props({ activity: ready(items.filter((i) => i.id === id)) })} />);
    const row = screen.getByTestId(`activity-${id}`);
    expect(within(row).getByText(title)).toBeTruthy();
    expect(screen.getByTestId(`activity-${id}-pill`)).toHaveTextContent(pill);
    expect(screen.getByTestId(`activity-${id}-amount`)).toHaveTextContent(amount);
  });

  it('R7b: Credit added: the venue, a plus in a green circle, not a button, and VoiceOver reads it', async () => {
    const added = items.find((i) => i.id === 'a19')!;
    await show(<PaymentsView {...props({ activity: ready([added]) })} />);
    const row = screen.getByTestId('activity-a19');
    expect(within(row).getByText(/E2E Arena/)).toBeTruthy();
    expect(row.props.accessibilityRole).toBeUndefined();
    expect(row.props.accessibilityLabel).toMatch(/^Credit added, E2E Arena.*, Credit, plus 50 euros$/);
    expect(screen.getByTestId('activity-a19-amount')).toHaveTextContent('+€50.00');
  });

  it('a debt paid at the venue: the pill, the signed amount, and VoiceOver reads both', async () => {
    const paid = item('a18', { kind: 'debt', method: 'cash', reason: 'unpaid_share', status: 'paid_at_venue', amount_cents: -680 });
    await show(<PaymentsView {...props({ activity: ready([paid]) })} />);
    expect(screen.getByTestId('activity-a18-pill')).toHaveTextContent('Paid at the venue');
    expect(screen.getByTestId('activity-a18-amount')).toHaveTextContent('-€6.80');
    expect(screen.getByTestId('activity-a18').props.accessibilityLabel).toBe(
      'Your share was never paid, E2E Arena · Today 17:40, Paid at the venue, minus 6 euros 80',
    );
  });

  it('the grey line: venue and Today with the time, else the day', async () => {
    await show(<PaymentsView {...props()} />);
    expect(within(screen.getByTestId('activity-a1')).getByText('E2E Arena · Today 17:40')).toBeTruthy();
    expect(within(screen.getByTestId('activity-a6')).getByText('E2E Arena · Sun 29 Nov')).toBeTruthy();
  });

  it('a row with a booking opens its payments; one without is not a button', async () => {
    const p = props({ activity: ready([items[0], items[8]]) });
    await show(<PaymentsView {...p} />);
    const row = screen.getByTestId('activity-a1');
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityLabel).toBe('Your share, E2E Arena · Today 17:40, Card, minus 6 euros 80');
    await fireEvent.press(row);
    expect(p.onOpenBooking).toHaveBeenCalledWith('b1');
    const expired = screen.getByTestId('activity-a9');
    expect(expired.props.accessibilityRole).toBeUndefined();
    expect(expired.props.accessibilityLabel).toContain('Credit expired');
  });

  it('chips: All, Credit, Card, Owed; one selected; a press asks for that filter', async () => {
    const p = props({ filter: 'credit' });
    await show(<PaymentsView {...p} />);
    const labels = ['all', 'credit', 'card', 'owed'].map((k) => screen.getByTestId(`payments-filter-${k}`));
    expect(labels.map((c) => within(c).getByText(/./).props.children)).toEqual(['All', 'Credit', 'Card', 'Owed']);
    expect(labels.map((c) => c.props.accessibilityState.selected)).toEqual([false, true, false, false]);
    expect(labels.every((c) => c.props.accessibilityRole === 'button')).toBe(true);
    await fireEvent.press(screen.getByTestId('payments-filter-owed'));
    expect(p.onFilter).toHaveBeenCalledWith('owed');
  });

  it('pages: the end of the list asks for more; a failed page keeps the rows with Try again', async () => {
    const p = props({ activity: ready(items, { more: true, moreFailed: true }) });
    await show(<PaymentsView {...p} />);
    const list = screen.getByTestId('payments-list');
    await list.props.onEndReached();
    expect(p.onLoadMore).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('activity-a1')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(p.onLoadMore).toHaveBeenCalledTimes(2);
  });

  it('loading the next page: a skeleton at the end', async () => {
    await show(<PaymentsView {...props({ activity: ready(items, { more: true, loadingMore: true }) })} />);
    expect(screen.getByTestId('payments-more-skeleton')).toBeTruthy();
  });

  it('pull to refresh', async () => {
    const p = props();
    await show(<PaymentsView {...p} />);
    await screen.getByTestId('payments-list').props.onRefresh();
    expect(p.onRefresh).toHaveBeenCalled();
  });

  it('loading: a skeleton', async () => {
    await show(<PaymentsView {...props({ activity: { ...ready([]), status: 'loading' } })} />);
    expect(screen.getByTestId('payments-activity-skeleton')).toBeTruthy();
  });

  it('error: one line and Try again', async () => {
    const p = props({ activity: { ...ready([]), status: 'error' } });
    await show(<PaymentsView {...p} />);
    expect(screen.getByText('Couldn’t load your payments.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(p.onRetryActivity).toHaveBeenCalled();
  });

  it.each([
    ['credit', 'No credit yet.'],
    ['card', 'No card payments yet.'],
    ['owed', 'Nothing owed.'],
  ] as const)('empty under %s: "%s", no Book a pitch', async (filter, words) => {
    await show(<PaymentsView {...props({ filter, activity: ready([]) })} />);
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.queryByText('No booking payments yet.')).toBeNull();
    expect(screen.queryByTestId('payments-book')).toBeNull();
  });

  it('empty: All transactions’ words and Book a pitch', async () => {
    const p = props({ activity: ready([]) });
    await show(<PaymentsView {...p} />);
    expect(screen.getByText('No booking payments yet.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('payments-book'));
    expect(p.onBook).toHaveBeenCalled();
  });
});

describe('PaymentsView: dark theme and 200% text', () => {
  it('dark: the hero is night and the rows are the dark surface', async () => {
    const { lightPalette, darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    await show(<PaymentsView {...props()} />, { appearance: 'dark' });
    expect(flatStyle(screen.getByTestId('payments-hero')).backgroundColor).toBe(darkPalette.night);
    expect(flatStyle(screen.getByTestId('activity-a1')).backgroundColor).toBe(darkPalette.surface);
    expect(darkPalette.surface).not.toBe(lightPalette.surface);
  });

  it('200%: the text grows, nothing is cut, and the rows wrap rather than clip', async () => {
    await show(<PaymentsView {...props()} />, { textScale: 2 });
    const big = flatStyle(screen.getByTestId('payments-total'));
    await show(<PaymentsView {...props()} />, { textScale: 1 });
    const small = flatStyle(screen.getAllByTestId('payments-total').at(-1)!);
    expect(Number(big.fontSize)).toBeGreaterThan(Number(small.fontSize));
    for (const id of ['a1', 'a2', 'a10']) {
      const pill = within(screen.getAllByTestId(`activity-${id}-pill`).at(-1)!).getByText(/./);
      expect(pill.props.numberOfLines).toBeUndefined();
    }
  });
});

describe('PaymentsView: Add credit at 200% text and in dark (R7b)', () => {
  it('200%: the buttons keep their words whole and a long venue name wraps', async () => {
    const long = {
      ...overview,
      venues: [{ ...overview.venues[0], venue_name: 'The Very Long Named Municipal Football Ground of Strovolos' }],
    };
    await show(<PaymentsView {...props({ addCredit: true, overview: { status: 'ready', data: long } })} />, { textScale: 2 });
    expect(within(screen.getByTestId('payments-add-credit')).getByText('Add credit').props.numberOfLines).toBeUndefined();
    const name = screen.getByText('The Very Long Named Municipal Football Ground of Strovolos');
    expect(name.props.numberOfLines).toBeUndefined();
    expect(flatStyle(screen.getByTestId('payments-credit-v1')).flexWrap).toBe('wrap');
  });

  it('dark: the hero button sits on the night panel', async () => {
    const { darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    await show(<PaymentsView {...props({ addCredit: true })} />, { appearance: 'dark' });
    expect(flatStyle(screen.getByTestId('payments-add-credit')).backgroundColor).toBe(darkPalette.onNightPill);
    expect(flatStyle(screen.getByTestId('payments-credit-v1')).backgroundColor).toBe(darkPalette.surface);
  });
});

// C1 (spec 13, "Refunds and disputes on bought credit"): credit frozen by a
// card dispute shows an "on hold" pill with the server's amount and isn't in
// the spendable amount or the total; credit taken back is its own line.
describe('PaymentsView: credit on hold and taken back (C1)', () => {
  const held: PaymentsOverview = {
    total_credit_cents: 480,
    venue_count: 2,
    venues: [
      {
        venue_id: 'v1',
        venue_name: 'E2E Arena',
        available_cents: 0,
        on_hold_cents: 4000,
        soonest_expires_at: null,
        soonest_expiring_cents: 0,
        credits: [{ credit_id: 'c1', remaining_cents: 4000, expires_at: '2027-12-01T08:00:00Z', on_hold: true }],
      },
      { ...overview.venues[1], on_hold_cents: 0 },
    ],
  };
  const taken = [
    item('r1', { kind: 'credit_refunded', method: 'credit', status: 'refunded', amount_cents: -2000, booking_id: null }),
    item('r2', { kind: 'credit_refunded', method: 'credit', status: 'removed', amount_cents: -4000, booking_id: null }),
  ];

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('the on-hold pill with its amount; the total and the venue amount are only what can be spent', async () => {
    await show(<PaymentsView {...props({ overview: { status: 'ready', data: held } })} />);
    expect(screen.getByTestId('payments-total')).toHaveTextContent('€4.80');
    expect(screen.getByTestId('payments-credit-v1-on-hold')).toHaveTextContent('€40.00 on hold');
    expect(screen.getByTestId('payments-credit-v1-info')).toHaveTextContent(/€0\.00/);
    expect(screen.getByTestId('payments-credit-v1-expiry')).toHaveTextContent('All on hold');
    expect(screen.queryByTestId('payments-credit-v2-on-hold')).toBeNull();
    expect(screen.getByTestId('payments-credit-v1-info').props.accessibilityLabel).toBe(
      'E2E Arena, 0 cents, All on hold, €40.00 on hold',
    );
  });

  it('taken-back credit: its own line, refunded or removed, under Credit', async () => {
    await show(<PaymentsView {...props({ activity: ready(taken) })} />);
    expect(within(screen.getByTestId('activity-r1')).getByText('Credit refunded')).toBeTruthy();
    expect(within(screen.getByTestId('activity-r1')).getByText('-€20.00')).toBeTruthy();
    expect(within(screen.getByTestId('activity-r2')).getByText('Credit removed')).toBeTruthy();
    expect(screen.getByTestId('activity-r2-pill')).toHaveTextContent('Credit');
  });

  it('Greek: the pill and the lines in Greek, the amounts as the server gives them', async () => {
    await i18n.changeLanguage('el');
    await show(<PaymentsView {...props({ overview: { status: 'ready', data: held }, activity: ready(taken) })} />);
    // N4b-0: the Greek amount, "40,00 €".
    expect(screen.getByTestId('payments-credit-v1-on-hold')).toHaveTextContent('40,00\u00A0€ σε αναμονή');
    expect(within(screen.getByTestId('activity-r1')).getByText('-20,00\u00A0€')).toBeTruthy();
    expect(screen.getByTestId('activity-r2-pill')).toHaveTextContent('Πίστωση');
    expect(screen.getByTestId('payments-credit-v1-expiry')).toHaveTextContent('Όλη σε αναμονή');
    expect(within(screen.getByTestId('activity-r1')).getByText('Επιστροφή πίστωσης')).toBeTruthy();
    expect(within(screen.getByTestId('activity-r2')).getByText('Αφαίρεση πίστωσης')).toBeTruthy();
  });

  it('200%: the pill keeps its amount whole and wraps', async () => {
    await show(<PaymentsView {...props({ overview: { status: 'ready', data: held } })} />, { textScale: 2 });
    const words = within(screen.getByTestId('payments-credit-v1-on-hold')).getByText('€40.00 on hold');
    expect(words.props.numberOfLines).toBeUndefined();
  });

  it('dark: the pill is on the warning tone of the dark palette', async () => {
    const { darkPalette } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    await show(<PaymentsView {...props({ overview: { status: 'ready', data: held } })} />, { appearance: 'dark' });
    expect(flatStyle(screen.getByTestId('payments-credit-v1-on-hold')).backgroundColor).toBe(darkPalette.warningLight);
  });
});
