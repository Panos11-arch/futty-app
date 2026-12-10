// R6: Payments' words and loading (spec 13 "Seeing your money (Payments)").
// Labels per kind and status, the spoken amounts, paging and filter reload,
// and no arithmetic on amounts beyond formatting the server's.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import {
  ACTIVITY_PAGE_SIZE,
  activityAccessibilityLabel,
  activityAmount,
  activityCircle,
  activityPill,
  activitySubtitle,
  activityTitle,
  activityWhen,
  bookingWhen,
  chargedAfterMatch,
  creditExpiryLine,
  fetchActivity,
  fetchBookingPayments,
  fetchPaymentsOverview,
  heldLabel,
  heldOnCardLabel,
  lineAmount,
  linePill,
  lineTitle,
  onHoldLabel,
  notFoundMessage,
  owedBannerVenue,
  receiptText,
  shortGameSentence,
  spokenEuros,
  spokenHeld,
  useActivity,
  venueCountLabel,
  type ActivityItem,
  type BookingPaymentLine,
  type BookingPayments,
} from '@/lib/payments-activity';
import { i18n } from '@/lib/i18n';
import type { Owed } from '@/lib/use-owed';
import { CHANGED_RULES, primeRules } from '@/lib/rules.fixtures';

const mockRpc = jest.fn();
// Spec 13's rules: the collection is 2 hours after the match.
beforeAll(() => primeRules());

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

beforeEach(() => mockRpc.mockReset());

/** 2026-11-30 17:40 in Cyprus (UTC+2). */
const NOW = new Date('2026-11-30T15:40:00Z');

function item(over: Partial<ActivityItem>): ActivityItem {
  return {
    id: 'share:1',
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

function line(over: Partial<BookingPaymentLine>): BookingPaymentLine {
  return {
    kind: 'share',
    amount_cents: 680,
    method: 'card',
    status: 'paid',
    at: '2026-11-30T14:00:00Z',
    joined_players: null,
    capacity: null,
    reason: null,
    counts_in_total: true,
    sign: 1,
    ...over,
  };
}

describe('spokenEuros', () => {
  it.each([
    [680, '6 euros 80'],
    [5400, '54 euros'],
    [100, '1 euro'],
    [80, '80 cents'],
    [1, '1 cent'],
    [-680, 'minus 6 euros 80'],
    [0, '0 cents'],
  ])('%i -> %s', (cents, words) => expect(spokenEuros(cents)).toBe(words));

  it('takes integer cents only', () => expect(() => spokenEuros(6.8)).toThrow());
});

describe('overview words', () => {
  it('venue count', () => {
    expect(venueCountLabel(1)).toBe('1 venue');
    expect(venueCountLabel(2)).toBe('2 venues');
  });

  it('a venue whose credit all expires on the soonest day: Expires and the date', () => {
    expect(
      creditExpiryLine({ available_cents: 1860, soonest_expiring_cents: 1860, soonest_expires_at: '2027-03-14T08:00:00Z' }),
    ).toBe('Expires 14 Mar 2027');
  });

  it('only part of it: the server’s amount that expires first', () => {
    expect(
      creditExpiryLine({ available_cents: 1860, soonest_expiring_cents: 500, soonest_expires_at: '2027-03-14T08:00:00Z' }),
    ).toBe('€5.00 expires 14 Mar 2027');
  });

  it('the expiry day is Cyprus’s: 23:30 UTC on 13 March is 14 March in Cyprus', () => {
    expect(
      creditExpiryLine({ available_cents: 100, soonest_expiring_cents: 100, soonest_expires_at: '2027-03-13T23:30:00Z' }),
    ).toBe('Expires 14 Mar 2027');
  });
});

describe('activity rows', () => {
  it('when: Today and the time for today, else the day, in Cyprus time', () => {
    expect(activityWhen('2026-11-30T15:40:00Z', NOW)).toBe('Today 17:40');
    expect(activityWhen('2026-11-29T10:00:00Z', NOW)).toBe('Sun 29 Nov');
    // 23:30 UTC on 29 November is already the 30th in Cyprus.
    expect(activityWhen('2026-11-29T23:30:00Z', NOW)).toBe('Today 01:30');
    expect(activitySubtitle(item({}), NOW)).toBe('E2E Arena · Today 17:40');
  });

  it('a debt to Futty names Futty', () => {
    expect(activitySubtitle(item({ kind: 'debt', venue_name: null, owed_to: 'futty', at: '2026-11-28T10:00:00Z' }), NOW)).toBe(
      'Futty · Sat 28 Nov',
    );
  });

  it.each<[Partial<ActivityItem>, string, string, string]>([
    [{ kind: 'share_card' }, 'Your share', 'Card', 'neutral'],
    [{ kind: 'share_card', status: 'held', counts: false }, 'Your share', 'Held on card', 'neutral'],
    [{ kind: 'cash_card' }, 'Cash paid by card', 'Card', 'neutral'],
    [{ kind: 'credit_spent', method: 'credit' }, 'Paid with credit', 'Credit', 'info'],
    [{ kind: 'credit_returned', amount_cents: 680 }, 'Credit returned', 'Credit', 'info'],
    [{ kind: 'credit_issued', source: 'player_cancelled', amount_cents: 480 }, 'Cancelled: became credit', 'Credit', 'info'],
    [{ kind: 'credit_issued', source: 'booking_cancelled', amount_cents: 480 }, 'Cancelled: became credit', 'Credit', 'info'],
    [{ kind: 'credit_issued', source: 'venue_cancelled', amount_cents: 680 }, 'Venue cancelled: became credit', 'Credit', 'info'],
    [{ kind: 'credit_issued', source: 'format_switch', amount_cents: 100 }, 'Switched to 6 v 6: became credit', 'Credit', 'info'],
    [{ kind: 'credit_expired', booking_id: null }, 'Credit expired', 'Credit', 'info'],
    [{ kind: 'top_up', joined_players: 1, capacity: 10, amount_cents: -5400 }, 'Top-up for a short game', '1 of 10 played', 'warning'],
    [
      { kind: 'top_up', status: 'pending', counts: false, joined_players: 1, capacity: 10 },
      'Top-up for a short game',
      'Charged 2 hours after the match',
      'warning',
    ],
    [{ kind: 'refund', amount_cents: 200 }, 'Refund', 'Card', 'neutral'],
    [{ kind: 'unpaid_spots' }, 'Unpaid spots covered', 'Card', 'neutral'],
    [{ kind: 'losers_pay' }, 'Losers pay', 'Card', 'neutral'],
    [{ kind: 'other_half' }, 'Paid the whole pitch', 'Card', 'neutral'],
    [{ kind: 'cancellation_fee' }, 'Charge for cancelling the whole team', 'Card', 'neutral'],
    [{ kind: 'debt', reason: 'unpaid_share', status: 'owed', counts: false }, 'Your share was never paid', 'Owed', 'warning'],
    [{ kind: 'debt', reason: 'top_up_failed', status: 'paid' }, 'The short-game top-up was declined', 'Paid', 'neutral'],
    [
      { kind: 'debt', reason: 'cash_unpaid', status: 'paid_at_venue', method: 'cash', counts: true },
      'Cash not paid at the venue',
      'Paid at the venue',
      'neutral',
    ],
  ])('%j: title and pill', (over, title, pill, tone) => {
    const it = item(over);
    expect(activityTitle(it)).toBe(title);
    expect(activityPill(it)).toEqual({ label: pill, tone });
  });

  it.each<[Partial<ActivityItem>, string, string]>([
    [{ kind: 'credit_returned' }, 'positive', 'plus'],
    [{ kind: 'credit_issued', source: 'player_cancelled' }, 'positive', 'back'],
    [{ kind: 'credit_issued', source: 'venue_cancelled' }, 'positive', 'back'],
    [{ kind: 'credit_issued', source: 'format_switch' }, 'positive', 'plus'],
    [{ kind: 'credit_spent' }, 'neutral', 'minus'],
    [{ kind: 'credit_expired' }, 'neutral', 'minus'],
    [{ kind: 'share_card' }, 'neutral', 'card'],
    [{ kind: 'unpaid_spots' }, 'neutral', 'card'],
    [{ kind: 'top_up' }, 'danger', 'card'],
    [{ kind: 'debt', status: 'owed', counts: false }, 'warning', 'alert'],
    [{ kind: 'debt', status: 'paid', method: 'card' }, 'neutral', 'card'],
    [{ kind: 'debt', status: 'paid_at_venue', method: 'cash' }, 'neutral', 'minus'],
  ])('%j: circle', (over, tone, icon) => expect(activityCircle(item(over))).toEqual({ tone, icon }));

  it('amounts: the server’s sign once money moved, no sign while held, pending or owed', () => {
    expect(activityAmount({ amount_cents: -680, counts: true })).toBe('-€6.80');
    expect(activityAmount({ amount_cents: 480, counts: true })).toBe('+€4.80');
    expect(activityAmount({ amount_cents: -5400, counts: false })).toBe('€54.00');
  });

  it('a debt paid at the venue: signed, counted, and read with its pill', () => {
    const paid = item({ kind: 'debt', reason: 'unpaid_share', status: 'paid_at_venue', method: 'cash', amount_cents: -680 });
    expect(activityAmount(paid)).toBe('-€6.80');
    expect(activityAccessibilityLabel(paid, NOW)).toBe(
      'Your share was never paid, E2E Arena · Today 17:40, Paid at the venue, minus 6 euros 80',
    );
  });

  it('a screen reader hears the title, place, pill and the amount in words', () => {
    expect(activityAccessibilityLabel(item({}), NOW)).toBe('Your share, E2E Arena · Today 17:40, Card, minus 6 euros 80');
    expect(activityAccessibilityLabel(item({ kind: 'credit_returned', amount_cents: 480 }), NOW)).toBe(
      'Credit returned, E2E Arena · Today 17:40, Credit, plus 4 euros 80',
    );
    expect(
      activityAccessibilityLabel(item({ kind: 'top_up', status: 'pending', counts: false, amount_cents: -5400 }), NOW),
    ).toBe('Top-up for a short game, E2E Arena · Today 17:40, Charged 2 hours after the match, 54 euros');
  });
});

describe('owedBannerVenue (as Home’s owed banner picks it)', () => {
  const debt = (venue: string | null, to: 'venue' | 'futty' = 'venue') => ({
    debt_id: 'd', owed_to: to, venue_id: venue ? 'v' : null, venue_name: venue, booking_id: 'b',
    amount_cents: 680, reason: 'unpaid_share' as const, created_at: '',
  });
  const owed = (over: Partial<Owed>): Owed => ({ blocked: false, debt_cents: 0, debts: [], payments: [], ...over });

  it('every debt to one venue: that venue', () => {
    expect(owedBannerVenue(owed({ blocked: true, debt_cents: 1360, debts: [debt('E2E Arena'), debt('E2E Arena')] }))).toBe('E2E Arena');
  });
  it('to Futty: Futty', () => {
    expect(owedBannerVenue(owed({ blocked: true, debt_cents: 600, debts: [debt(null, 'futty')] }))).toBe('Futty');
  });
  it('to two venues: none', () => {
    expect(owedBannerVenue(owed({ blocked: true, debt_cents: 1360, debts: [debt('A'), debt('B')] }))).toBeUndefined();
  });
  it('no debt: the venue of the payment the sentence is about', () => {
    expect(
      owedBannerVenue(
        owed({ payments: [{ kind: 'payment_due', booking_id: 'b', share_id: 's', venue_name: 'Nuevo Campo', booking_day: '', start_time: '', amount_cents: 680 }] }),
      ),
    ).toBe('Nuevo Campo');
  });
});

describe('a booking’s payments', () => {
  const payments: BookingPayments = {
    booking_id: 'b1',
    venue_id: 'v1',
    venue_name: 'E2E Arena',
    booking_day: '2026-11-30',
    start_time: '16:00:00',
    format: '5-a-side',
    lines: [line({}), line({ kind: 'top_up', amount_cents: 5400, joined_players: 1, capacity: 10, method: 'card' })],
    total_paid_cents: 6080,
    held_cents: 0,
    short_game: true,
  };

  it('the day and time, Cyprus time', () => expect(bookingWhen(payments)).toBe('Mon 30 Nov · 16:00'));

  it.each<[Partial<BookingPaymentLine>, string, string | null, string]>([
    [{}, 'Your share', 'Card · Mon 30 Nov', '€6.80'],
    [{ method: 'credit' }, 'Your share', 'Credit · Mon 30 Nov', '€6.80'],
    [{ method: 'cash', amount_cents: 600 }, 'Cash at the venue', 'Cash at the venue · Mon 30 Nov', '€6.00'],
    [{ status: 'held', counts_in_total: false }, 'Your share', 'Held on card', '€6.80'],
    [{ kind: 'cash_card', amount_cents: 600 }, 'Cash paid by card', 'Card · Mon 30 Nov', '€6.00'],
    [{ kind: 'unpaid_spots', amount_cents: 1200 }, 'Unpaid spots covered', 'Card · Mon 30 Nov', '€12.00'],
    [{ kind: 'top_up', amount_cents: 5400, joined_players: 1, capacity: 10 }, 'Top-up: 1 of 10 played', null, '€54.00'],
    [
      { kind: 'top_up', amount_cents: 5400, joined_players: 1, capacity: 10, status: 'pending', counts_in_total: false },
      'Top-up: 1 of 10 played',
      'Charged 2 hours after the match',
      '€54.00',
    ],
    [{ kind: 'refund', amount_cents: 200, sign: -1 }, 'Refund', 'Card · Mon 30 Nov', '-€2.00'],
    [{ kind: 'credit_issued', method: 'credit', amount_cents: 380, sign: -1 }, 'Back as credit', 'Credit · Mon 30 Nov', '-€3.80'],
    [{ kind: 'credit_returned', method: 'credit', amount_cents: 680, sign: -1 }, 'Credit returned', 'Credit · Mon 30 Nov', '-€6.80'],
    [{ kind: 'debt', reason: 'unpaid_share', status: 'owed', method: null }, 'Your share was never paid', 'Owed', '€6.80'],
    [
      { kind: 'debt', reason: 'unpaid_share', status: 'paid_at_venue', method: 'cash' },
      'Your share was never paid',
      'Paid at the venue',
      '€6.80',
    ],
  ])('%j', (over, title, pill, amount) => {
    const l = line(over);
    expect(lineTitle(l)).toBe(title);
    expect(linePill(l)?.label ?? null).toBe(pill);
    expect(lineAmount(l)).toBe(amount);
  });

  it('spec 13’s short-game sentence, word for word', () => {
    expect(shortGameSentence()).toBe(
      'If fewer players join than the booking is for, the players who joined split the full pitch price, charged as a top-up after the match.',
    );
  });

  it('the receipt: the server’s values, each line with its amount, then Total paid', () => {
    expect(receiptText(payments)).toBe(
      [
        'Futty receipt',
        'E2E Arena',
        'Mon 30 Nov · 16:00',
        '5-a-side',
        '',
        'Your share (Card): €6.80',
        'Top-up: 1 of 10 played: €54.00',
        'Total paid: €60.80',
      ].join('\n'),
    );
  });

  it('the receipt marks what is held or still to be charged, and what came back', () => {
    const text = receiptText({
      ...payments,
      lines: [
        line({ status: 'held', counts_in_total: false }),
        line({ kind: 'top_up', amount_cents: 150, joined_players: 8, capacity: 10, status: 'pending', counts_in_total: false }),
        line({ kind: 'credit_issued', method: 'credit', amount_cents: 380, sign: -1 }),
      ],
      total_paid_cents: 0,
    });
    expect(text).toContain('Your share (Held on card): €6.80');
    expect(text).toContain('Top-up: 8 of 10 played (Charged 2 hours after the match): €1.50');
    expect(text).toContain('Back as credit: -€3.80');
    expect(text).toContain('Total paid: €0.00');
  });

  it('the receipt names how a debt was paid', () => {
    const text = receiptText({
      ...payments,
      lines: [line({}), line({ kind: 'debt', reason: 'unpaid_share', status: 'paid_at_venue', method: 'cash' })],
      total_paid_cents: 1360,
    });
    expect(text).toContain('Your share was never paid (Paid at the venue): €6.80');
    expect(text).toContain('Total paid: €13.60');
  });

  it('held: "€6.80 held" for the booking page, "€6.80 held on your card" under the total, read aloud', () => {
    expect(heldLabel(680)).toBe('€6.80 held');
    expect(heldOnCardLabel(680)).toBe('€6.80 held on your card');
    expect(spokenHeld(680)).toBe('6 euros 80 held');
  });

  it('the receipt says what is held on the card', () => {
    const text = receiptText({ ...payments, lines: [line({ status: 'held', counts_in_total: false })], total_paid_cents: 0, held_cents: 680 });
    expect(text).toContain('Total paid: €0.00');
    expect(text.endsWith('Total paid: €0.00\n€6.80 held on your card')).toBe(true);
  });

  it('nothing held: no held line on the receipt', () => {
    expect(receiptText(payments)).not.toContain('held on your card');
  });

  it('the total is the server’s, never added up here', () => {
    expect(receiptText({ ...payments, total_paid_cents: 1 })).toContain('Total paid: €0.01');
  });
});

describe('loading', () => {
  it('overview, activity and a booking’s payments call the server with only the filter and cursor', async () => {
    mockRpc.mockResolvedValue({ data: { total_credit_cents: 0, venue_count: 0, venues: [] }, error: null });
    await fetchPaymentsOverview();
    expect(mockRpc).toHaveBeenCalledWith('my_payments_overview');

    mockRpc.mockResolvedValue({ data: [], error: null });
    await fetchActivity('credit', { at: '2026-11-30T10:00:00Z', id: 'share:9' });
    expect(mockRpc).toHaveBeenCalledWith('my_payment_activity', {
      p_filter: 'credit',
      p_before_at: '2026-11-30T10:00:00Z',
      p_before_id: 'share:9',
      p_limit: ACTIVITY_PAGE_SIZE,
    });

    mockRpc.mockResolvedValue({ data: {}, error: null });
    await fetchBookingPayments('b1');
    expect(mockRpc).toHaveBeenCalledWith('my_booking_payments', { p_booking_id: 'b1' });
  });

  it('not_found: the not-found words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await expect(fetchBookingPayments('b1')).rejects.toThrow(notFoundMessage());
  });
});

describe('useActivity', () => {
  const page = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) => item({ id: `share:${from + i}`, at: new Date(Date.UTC(2026, 10, 30) - (from + i) * 60_000).toISOString() }));

  it('pages on reaching the end, from the last item, until a short page', async () => {
    mockRpc.mockResolvedValueOnce({ data: page(30), error: null }).mockResolvedValueOnce({ data: page(5, 30), error: null });
    const { result } = await renderHook(() => useActivity('all'));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(result.current.state.items).toHaveLength(30);
    expect(result.current.state.more).toBe(true);
    await act(async () => result.current.loadMore());
    expect(mockRpc).toHaveBeenLastCalledWith('my_payment_activity', {
      p_filter: 'all',
      p_before_at: page(30)[29].at,
      p_before_id: 'share:29',
      p_limit: 30,
    });
    expect(result.current.state.items).toHaveLength(35);
    expect(result.current.state.more).toBe(false);
    // Nothing more to ask for.
    await act(async () => result.current.loadMore());
    expect(mockRpc).toHaveBeenCalledTimes(2);
  });

  it('a new filter reloads from the server, from the start', async () => {
    mockRpc.mockResolvedValue({ data: page(2), error: null });
    const { result, rerender } = await renderHook(({ f }: { f: 'all' | 'credit' }) => useActivity(f), {
      initialProps: { f: 'all' as 'all' | 'credit' },
    });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    await rerender({ f: 'credit' });
    await waitFor(() => expect(mockRpc).toHaveBeenLastCalledWith('my_payment_activity', expect.objectContaining({ p_filter: 'credit', p_before_at: null })));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
  });

  it('an error, then Try again', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'network' } }).mockResolvedValueOnce({ data: page(1), error: null });
    const { result } = await renderHook(() => useActivity('all'));
    await waitFor(() => expect(result.current.state.status).toBe('error'));
    await act(async () => result.current.reload());
    expect(result.current.state.status).toBe('ready');
  });

  it('a refresh that fails keeps the rows; a next page that fails keeps them too', async () => {
    mockRpc.mockResolvedValueOnce({ data: page(30), error: null });
    const { result } = await renderHook(() => useActivity('all'));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
    await act(async () => result.current.reload({ keep: true }));
    expect(result.current.state.items).toHaveLength(30);
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
    await act(async () => result.current.loadMore());
    expect(result.current.state.moreFailed).toBe(true);
    expect(result.current.state.items).toHaveLength(30);
  });
});

describe('chargedAfterMatch: the hours are app_rules’', () => {
  afterEach(() => primeRules());

  it('spec 13’s 2 hours, a changed rule, and no number before the rules load', () => {
    expect(chargedAfterMatch()).toBe('Charged 2 hours after the match');
    primeRules(CHANGED_RULES);
    expect(chargedAfterMatch()).toBe('Charged 3 hours after the match');
    primeRules(null);
    expect(chargedAfterMatch()).toBe('Charged after the match');
  });
});

// C1 (spec 13, "Refunds and disputes on bought credit").
describe('credit on hold and taken back (C1)', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('a venue with credit on hold: the pill with the server’s amount; none: no pill', () => {
    expect(onHoldLabel({ on_hold_cents: 4000 })).toBe('€40.00 on hold');
    expect(onHoldLabel({ on_hold_cents: 0 })).toBeNull();
    expect(onHoldLabel({})).toBeNull();
  });

  it('only credit on hold: no expiry to show', () => {
    expect(creditExpiryLine({ available_cents: 0, soonest_expiring_cents: 0, soonest_expires_at: null })).toBe('All on hold');
  });

  it('credit taken back: refunded or removed, a Credit pill, a minus circle', () => {
    const refunded = { kind: 'credit_refunded', status: 'refunded', amount_cents: -2000, counts: true } as ActivityItem;
    const removed = { ...refunded, status: 'removed' } as ActivityItem;
    expect(activityTitle(refunded)).toBe('Credit refunded');
    expect(activityTitle(removed)).toBe('Credit removed');
    expect(activityPill(refunded)).toEqual({ label: 'Credit', tone: 'info' });
    expect(activityCircle(refunded)).toEqual({ tone: 'neutral', icon: 'minus' });
    expect(activityAmount(refunded)).toBe('-€20.00');
  });

  it('Greek', async () => {
    await i18n.changeLanguage('el');
    // N4b-0: amounts the Greek way, with a thousands dot (Panos, 7 December).
    expect(onHoldLabel({ on_hold_cents: 4000 })).toBe('40,00\u00A0€ σε αναμονή');
    expect(onHoldLabel({ on_hold_cents: 123450 })).toBe('1.234,50\u00A0€ σε αναμονή');
    expect(activityTitle({ kind: 'credit_refunded', status: 'removed' } as ActivityItem)).toBe('Αφαίρεση πίστωσης');
  });

  it('Greek: the whole credit_refunded line (N4b-0)', async () => {
    await i18n.changeLanguage('el');
    const refunded = item({ kind: 'credit_refunded', status: 'refunded', amount_cents: -2000, counts: true });
    expect(activityTitle(refunded)).toBe('Επιστροφή πίστωσης');
    expect(activitySubtitle(refunded, NOW)).toBe('E2E Arena · Σήμερα 17:40');
    expect(activityPill(refunded)).toEqual({ label: 'Πίστωση', tone: 'info' });
    expect(activityAmount(refunded)).toBe('-20,00\u00A0€');
    expect(activityAmount({ amount_cents: -123450, counts: true })).toBe('-1.234,50\u00A0€');
  });

  it('English keeps Today and the Credit pill word for word', () => {
    const refunded = item({ kind: 'credit_refunded', status: 'refunded', amount_cents: -2000, counts: true });
    expect(activitySubtitle(refunded, NOW)).toBe('E2E Arena · Today 17:40');
    expect(activityPill(refunded)).toEqual({ label: 'Credit', tone: 'info' });
  });
});
