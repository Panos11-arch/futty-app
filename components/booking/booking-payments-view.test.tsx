// R6: Your payments for one booking (Futty Redesign 2, 18 Your payments),
// the booking page's "Your payments" row, the Payments screens (the
// transactions redirect, Receipt). Amounts are the server's, shown as they
// come; spec 13's worked example: €6.80 + €54.00 = €60.80.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Share } from 'react-native';

import { BookingPaymentsView, YourPaymentsRow, type BookingPaymentsViewProps } from '@/components/booking/booking-payments-view';
import { flatStyle } from '@/components/ui/test-utils';
import { darkPalette } from '@/constants/futty-theme';
import type { BookingPaymentLine, BookingPayments } from '@/lib/payments-activity';

import TransactionsScreen from '@/app/account/payments/transactions';
import YourPaymentsScreen from '@/app/account/payments/booking/[id]';
import { primeRules } from '@/lib/rules.fixtures';

const mockRpc = jest.fn();
const mockPush = jest.fn();
const mockRedirect = jest.fn();
let mockParams: Record<string, string> = { id: 'b1' };
/** The screen's latest useFocusEffect callback: call it to focus the screen. */
let mockFocus: (() => void) | null = null;
// Spec 13's rules: the collection is 2 hours after the match.
beforeAll(() => primeRules());

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), canGoBack: () => true, back: jest.fn(), replace: jest.fn() },
  Stack: { Screen: () => null },
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (cb: () => void) => {
    mockFocus = cb;
  },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

beforeEach(() => {
  mockFocus = null;
  mockRpc.mockReset();
  mockPush.mockReset();
  mockParams = { id: 'b1' };
});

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

/** Spec 13: a €6.80 share + a €54.00 top-up = €60.80. */
const payments: BookingPayments = {
  booking_id: 'b1',
  venue_id: 'v1',
  venue_name: 'E2E Arena',
  booking_day: '2026-11-30',
  start_time: '16:00:00.123',
  format: '5-a-side',
  lines: [line({}), line({ kind: 'top_up', amount_cents: 5400, joined_players: 1, capacity: 10 })],
  total_paid_cents: 6080,
  held_cents: 0,
  short_game: true,
};

function props(over: Partial<BookingPaymentsViewProps> = {}): BookingPaymentsViewProps {
  return {
    state: { status: 'ready', data: payments },
    onRetry: jest.fn(),
    onReceipt: jest.fn(),
    onOpenBooking: jest.fn(),
    onBack: jest.fn(),
    ...over,
  };
}

async function show(ui: ReactElement, settings: Record<string, unknown> = {}) {
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(<TestThemeProvider settings={settings}>{ui}</TestThemeProvider>);
}

describe('BookingPaymentsView', () => {
  it('spec 13: €6.80 share + €54.00 top-up = Total paid €60.80, the server’s total', async () => {
    await show(<BookingPaymentsView {...props()} />);
    expect(screen.getByText('E2E Arena')).toBeTruthy();
    expect(screen.getByTestId('booking-payments-when')).toHaveTextContent('Mon 30 Nov · 16:00');
    expect(screen.getByTestId('booking-payments-format')).toHaveTextContent('5-a-side');
    expect(within(screen.getByTestId('booking-payments-line-0')).getByText('Your share')).toBeTruthy();
    expect(screen.getByTestId('booking-payments-line-0-pill')).toHaveTextContent('Card · Mon 30 Nov');
    expect(screen.getByTestId('booking-payments-line-0-amount')).toHaveTextContent('€6.80');
    expect(within(screen.getByTestId('booking-payments-line-1')).getByText('Top-up: 1 of 10 played')).toBeTruthy();
    expect(screen.getByTestId('booking-payments-line-1-amount')).toHaveTextContent('€54.00');
    expect(within(screen.getByTestId('booking-payments-total')).getByText('€60.80')).toBeTruthy();
    expect(screen.getByTestId('booking-payments-total').props.accessibilityLabel).toBe('Total paid, 60 euros 80');
  });

  it('the total is the server’s, never added up from the lines', async () => {
    await show(<BookingPaymentsView {...props({ state: { status: 'ready', data: { ...payments, total_paid_cents: 1 } } })} />);
    expect(within(screen.getByTestId('booking-payments-total')).getByText('€0.01')).toBeTruthy();
  });

  it('a short game: spec 13’s sentence, word for word; otherwise none', async () => {
    const { rerender } = await show(<BookingPaymentsView {...props()} />);
    expect(
      screen.getByText(
        'If fewer players join than the booking is for, the players who joined split the full pitch price, charged as a top-up after the match.',
      ),
    ).toBeTruthy();
    await rerender(<BookingPaymentsView {...props({ state: { status: 'ready', data: { ...payments, short_game: false } } })} />);
    expect(screen.queryByTestId('booking-payments-short-game')).toBeNull();
  });

  it('what came back reads minus; a line reads its pill and amount in words', async () => {
    const data = {
      ...payments,
      lines: [line({}), line({ kind: 'credit_issued', method: 'credit', amount_cents: 380, sign: -1 })],
      total_paid_cents: 300,
      short_game: false,
    };
    await show(<BookingPaymentsView {...props({ state: { status: 'ready', data } })} />);
    expect(screen.getByTestId('booking-payments-line-1-amount')).toHaveTextContent('-€3.80');
    expect(screen.getByTestId('booking-payments-line-1').props.accessibilityLabel).toBe(
      'Back as credit, Credit · Mon 30 Nov, minus 3 euros 80',
    );
    expect(screen.getByTestId('booking-payments-line-0').props.accessibilityLabel).toBe('Your share, Card · Mon 30 Nov, 6 euros 80');
  });

  it('a debt paid at the venue: its pill, counted in the server’s total, read aloud', async () => {
    const data = {
      ...payments,
      lines: [line({}), line({ kind: 'debt', reason: 'unpaid_share', status: 'paid_at_venue', method: 'cash' })],
      total_paid_cents: 1360,
      short_game: false,
    };
    await show(<BookingPaymentsView {...props({ state: { status: 'ready', data } })} />);
    expect(screen.getByTestId('booking-payments-line-1-pill')).toHaveTextContent('Paid at the venue');
    expect(screen.getByTestId('booking-payments-line-1').props.accessibilityLabel).toBe(
      'Your share was never paid, Paid at the venue, 6 euros 80',
    );
    expect(within(screen.getByTestId('booking-payments-total')).getByText('€13.60')).toBeTruthy();
  });

  it('paid and held: "€1.50 held on your card" under Total paid', async () => {
    const data = { ...payments, held_cents: 150 };
    await show(<BookingPaymentsView {...props({ state: { status: 'ready', data } })} />);
    expect(screen.getByTestId('booking-payments-held')).toHaveTextContent('€1.50 held on your card');
    expect(within(screen.getByTestId('booking-payments-total')).getByText('Total paid')).toBeTruthy();
    expect(within(screen.getByTestId('booking-payments-total')).getByText('€60.80')).toBeTruthy();
  });

  // Bug hunt 1a, bug 4: after "pay for everyone" the €64.50 is only held in
  // its free hour. The screen leads with the held amount, not "Total paid
  // €0.00", as the booking page's row ("€64.50 held") and its roster do.
  it('only held: "Held on your card €64.50", nothing taken yet, never "Total paid €0.00"', async () => {
    const data = { ...payments, lines: [line({ amount_cents: 6450, status: 'held', counts_in_total: false })], total_paid_cents: 0, held_cents: 6450 };
    await show(<BookingPaymentsView {...props({ state: { status: 'ready', data } })} />);
    const total = screen.getByTestId('booking-payments-total');
    expect(within(total).getByText('Held on your card')).toBeTruthy();
    expect(within(total).getByText('€64.50')).toBeTruthy();
    expect(within(total).queryByText('€0.00')).toBeNull();
    expect(screen.queryByText('Total paid')).toBeNull();
    expect(total.props.accessibilityLabel).toBe('Held on your card, 64 euros 50');
    expect(screen.getByTestId('booking-payments-held')).toHaveTextContent('Nothing has been taken yet.');
  });

  it('nothing held: no held line', async () => {
    await show(<BookingPaymentsView {...props()} />);
    expect(screen.queryByTestId('booking-payments-held')).toBeNull();
  });

  it('Receipt and Open booking', async () => {
    const p = props();
    await show(<BookingPaymentsView {...p} />);
    await fireEvent.press(screen.getByTestId('booking-payments-receipt'));
    expect(p.onReceipt).toHaveBeenCalledWith(payments);
    await fireEvent.press(screen.getByTestId('booking-payments-open'));
    expect(p.onOpenBooking).toHaveBeenCalledWith('b1');
  });

  it('loading: a skeleton', async () => {
    await show(<BookingPaymentsView {...props({ state: { status: 'loading' } })} />);
    expect(screen.getByTestId('booking-payments-skeleton')).toBeTruthy();
  });

  it('not found: the error line, Try again and Back', async () => {
    const p = props({ state: { status: 'error', message: 'This booking could not be found.' } });
    await show(<BookingPaymentsView {...p} />);
    expect(screen.getByText('This booking could not be found.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(p.onRetry).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('booking-payments-back'));
    expect(p.onBack).toHaveBeenCalled();
  });

  it('dark: the night hero and the dark card', async () => {
    await show(<BookingPaymentsView {...props()} />, { appearance: 'dark' });
    expect(flatStyle(screen.getByTestId('booking-payments-hero')).backgroundColor).toBe(darkPalette.night);
    expect(flatStyle(screen.getByTestId('booking-payments-lines')).backgroundColor).toBe(darkPalette.surface);
  });

  it('200%: the text grows and the sentence is never cut', async () => {
    await show(<BookingPaymentsView {...props()} />, { textScale: 2 });
    const big = Number(flatStyle(within(screen.getByTestId('booking-payments-total')).getByText('Total paid')).fontSize);
    const sentence = screen.getByText(/If fewer players join/);
    expect(sentence.props.numberOfLines).toBeUndefined();
    await show(<BookingPaymentsView {...props()} />, { textScale: 1 });
    const small = Number(flatStyle(within(screen.getAllByTestId('booking-payments-total').at(-1)!).getByText('Total paid')).fontSize);
    expect(big).toBeGreaterThan(small);
  });
});

describe('YourPaymentsRow (the booking page)', () => {
  it('the viewer has lines: Your payments with the server’s total, opening the payments page', async () => {
    mockRpc.mockResolvedValue({ data: payments, error: null });
    await show(<YourPaymentsRow bookingId="b1" />);
    const row = await screen.findByTestId('booking-detail-your-payments');
    expect(mockRpc).toHaveBeenCalledWith('my_booking_payments', { p_booking_id: 'b1' });
    expect(within(row).getByText('€60.80')).toBeTruthy();
    expect(row.props.accessibilityLabel).toBe('Your payments, 60 euros 80');
    await fireEvent.press(row);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/account/payments/booking/[id]', params: { id: 'b1' } });
  });

  it('only held: "€6.80 held" instead of €0.00, read "6 euros 80 held"', async () => {
    mockRpc.mockResolvedValue({
      data: { ...payments, lines: [line({ status: 'held', counts_in_total: false })], total_paid_cents: 0, held_cents: 680 },
      error: null,
    });
    await show(<YourPaymentsRow bookingId="b1" />);
    const row = await screen.findByTestId('booking-detail-your-payments');
    expect(within(row).getByText('€6.80 held')).toBeTruthy();
    expect(within(row).queryByText('€0.00')).toBeNull();
    expect(row.props.accessibilityLabel).toBe('Your payments, 6 euros 80 held');
  });

  it('paid and something else held: the total paid', async () => {
    mockRpc.mockResolvedValue({ data: { ...payments, held_cents: 150 }, error: null });
    await show(<YourPaymentsRow bookingId="b1" />);
    const row = await screen.findByTestId('booking-detail-your-payments');
    expect(within(row).getByText('€60.80')).toBeTruthy();
  });

  it('reloads when the screen comes back into focus (a hold taken, a payment made)', async () => {
    mockRpc.mockResolvedValueOnce({
      data: { ...payments, lines: [line({ status: 'held', counts_in_total: false })], total_paid_cents: 0, held_cents: 680 },
      error: null,
    });
    await show(<YourPaymentsRow bookingId="b1" />);
    await screen.findByText('€6.80 held');
    await act(async () => mockFocus?.());
    expect(mockRpc).toHaveBeenCalledTimes(1);
    mockRpc.mockResolvedValueOnce({ data: { ...payments, lines: [line({})], total_paid_cents: 680, held_cents: 0 }, error: null });
    await act(async () => mockFocus?.());
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('€6.80')).toBeTruthy();
    expect(screen.queryByText('€6.80 held')).toBeNull();
  });

  it('no line on it (not_found): no row', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await show(<YourPaymentsRow bookingId="b1" />);
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId('booking-detail-your-payments')).toBeNull();
  });
});

// UI-WRAP (phone test, 11 December): the Greek row "Οι πληρωμές σου ·
// 6,00 € σε δέσμευση" squeezed the label into a one-syllable column beside
// the amount. Side by side only while both fit on one line; else the amount
// goes under the label, and each wraps between words.
describe('YourPaymentsRow: no word split mid-word (UI-WRAP)', () => {
  const { estimatedWidth, layoutEvent, neverCut, PHONE_CONTENT, textOf, widestWord } =
    jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { controlSize } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');

  /** €6.00 held, nothing taken yet: the phone test's row. */
  const heldOnly = { ...payments, lines: [line({ status: 'held', counts_in_total: false })], total_paid_cents: 0, held_cents: 600 };

  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });

  /**
   * Lays the row out as a phone would (its width, then the hidden copy at its
   * estimated one-line widths) and lists every word of the label or amount
   * that its slot can't hold, and anything cut, from the rendered styles.
   */
  async function rowProblems(label: string, amount: string, rowWidth = PHONE_CONTENT) {
    await fireEvent(screen.getByTestId('booking-detail-your-payments'), 'layout', layoutEvent(rowWidth));
    for (const copy of screen.queryAllByTestId('your-payments-measure', { includeHiddenElements: true })) {
      await fireEvent(copy, 'layout', layoutEvent(estimatedWidth(copy)));
    }
    const row = flatStyle(screen.getByTestId('booking-detail-your-payments'));
    const gap = Number(row.gap ?? 0);
    const inner = rowWidth - Number(row.paddingLeft ?? row.padding ?? 0) - Number(row.paddingRight ?? row.padding ?? 0);
    // The circle in front and the chevron at the end, a gap after and before them.
    const middle = inner - 2 * controlSize.circle.md - 2 * gap;
    const labelText = screen.getByText(label);
    const amountText = screen.getByText(amount);
    const group = screen.queryByTestId('booking-detail-your-payments-text');
    const stacked = group != null && flatStyle(group).flexDirection === 'column';
    const amountOneLine = estimatedWidth(amountText);
    // Side by side the amount keeps its one-line width and the label gets the rest.
    const slots = stacked
      ? { label: middle, amount: middle }
      : { label: middle - amountOneLine - Number(group ? flatStyle(group).gap ?? 0 : gap), amount: amountOneLine };
    return [
      [labelText, slots.label],
      [amountText, slots.amount],
    ].flatMap(([text, slot]) => {
      const element = text as typeof labelText;
      const widest = widestWord(element);
      return [
        ...((slot as number) >= widest ? [] : [`"${textOf(element)}" needs ${widest} pt, gets ${Math.floor(slot as number)}: split mid-word`]),
        ...(neverCut(element) ? [] : [`"${textOf(element)}" is cut`]),
      ];
    });
  }

  it.each([
    ['light', 1],
    ['dark', 1],
    ['light', 2],
    ['dark', 2],
  ] as const)('Greek, %s, %sx text: "Οι πληρωμές σου" and "6,00 € σε δέσμευση" each wrap between words', async (appearance, textScale) => {
    await i18n.changeLanguage('el');
    mockRpc.mockResolvedValue({ data: heldOnly, error: null });
    await show(<YourPaymentsRow bookingId="b1" />, { appearance, textScale });
    await screen.findByTestId('booking-detail-your-payments');
    expect(await rowProblems('Οι πληρωμές σου', '6,00 € σε δέσμευση')).toEqual([]);
    expect(screen.getByTestId('booking-detail-your-payments').props.accessibilityLabel).toBe('Οι πληρωμές σου, 6 ευρώ σε δέσμευση');
  });

  it('Greek: too wide for one line each, so the amount goes under the label', async () => {
    await i18n.changeLanguage('el');
    mockRpc.mockResolvedValue({ data: heldOnly, error: null });
    await show(<YourPaymentsRow bookingId="b1" />);
    await screen.findByTestId('booking-detail-your-payments');
    await rowProblems('Οι πληρωμές σου', '6,00 € σε δέσμευση');
    expect(flatStyle(screen.getByTestId('booking-detail-your-payments-text')).flexDirection).toBe('column');
  });

  it('English with room: side by side, as before', async () => {
    mockRpc.mockResolvedValue({ data: payments, error: null });
    await show(<YourPaymentsRow bookingId="b1" />);
    await screen.findByTestId('booking-detail-your-payments');
    expect(await rowProblems('Your payments', '€60.80')).toEqual([]);
    expect(flatStyle(screen.getByTestId('booking-detail-your-payments-text')).flexDirection).toBe('row');
  });

  it('shows nothing until it has measured, so nothing moves once it shows', async () => {
    mockRpc.mockResolvedValue({ data: payments, error: null });
    await show(<YourPaymentsRow bookingId="b1" />);
    const row = await screen.findByTestId('booking-detail-your-payments');
    expect(flatStyle(row).opacity).toBe(0);
    await rowProblems('Your payments', '€60.80');
    expect(flatStyle(screen.getByTestId('booking-detail-your-payments')).opacity).toBeUndefined();
  });
});

describe('the Payments screens', () => {
  it('All transactions opens Payments', async () => {
    await render(<TransactionsScreen />);
    expect(mockRedirect).toHaveBeenCalledWith('/account/payments');
  });

  it('Your payments: Receipt shares the plain-text receipt', async () => {
    mockRpc.mockResolvedValue({ data: { ...payments, short_game: false }, error: null });
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await show(<YourPaymentsScreen />);
    await fireEvent.press(await screen.findByTestId('booking-payments-receipt'));
    expect(share).toHaveBeenCalledWith({
      message: [
        'Futty receipt',
        'E2E Arena',
        'Mon 30 Nov · 16:00',
        '5-a-side',
        '',
        'Your share (Card): €6.80',
        'Top-up: 1 of 10 played: €54.00',
        'Total paid: €60.80',
      ].join('\n'),
    });
  });

  it('Your payments reloads when the screen comes back into focus', async () => {
    mockRpc.mockResolvedValue({ data: { ...payments, total_paid_cents: 0, held_cents: 680, short_game: false }, error: null });
    await show(<YourPaymentsScreen />);
    await screen.findByTestId('booking-payments-held');
    await act(async () => mockFocus?.());
    mockRpc.mockResolvedValue({ data: { ...payments, total_paid_cents: 680, held_cents: 0, short_game: false }, error: null });
    await act(async () => mockFocus?.());
    expect(mockRpc).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByTestId('booking-payments-held')).toBeNull());
  });

  it('Your payments for someone else’s booking: not found', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await show(<YourPaymentsScreen />);
    expect(await screen.findByText('This booking could not be found.')).toBeTruthy();
    expect(screen.queryByTestId('booking-payments-open')).toBeNull();
    expect(screen.getByTestId('booking-payments-back')).toBeTruthy();
  });
});
