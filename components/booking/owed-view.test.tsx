import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { OwedView, type OwedViewProps } from '@/components/booking/owed-view';
import type { Owed, VenueCredit } from '@/lib/use-owed';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const owed: Owed = {
  blocked: true,
  debt_cents: 1360,
  debts: [
    {
      debt_id: 'd1',
      owed_to: 'venue',
      venue_id: 'v1',
      venue_name: 'Nuevo Campo',
      booking_id: 'b1',
      amount_cents: 680,
      reason: 'unpaid_share',
      created_at: '2026-11-10T20:00:00Z',
    },
    {
      debt_id: 'd2',
      owed_to: 'futty',
      venue_id: null,
      venue_name: null,
      booking_id: 'b2',
      amount_cents: 680,
      reason: 'cancellation_fee',
      created_at: '2026-11-11T20:00:00Z',
    },
  ],
  payments: [
    {
      kind: 'card_failed',
      booking_id: 'b3',
      share_id: null,
      venue_name: 'Lefkothea',
      booking_day: '2026-11-14',
      start_time: '19:00:00',
      amount_cents: 6000,
    },
    {
      kind: 'cash_unpaid',
      booking_id: 'b4',
      share_id: 's4',
      venue_name: 'Nuevo Campo',
      booking_day: '2026-11-11',
      start_time: '20:00:00',
      amount_cents: 600,
    },
  ],
};

const credit: VenueCredit[] = [
  {
    venue_id: 'v1',
    venue_name: 'Nuevo Campo',
    available_cents: 1100,
    credits: [
      { credit_id: 'c1', remaining_cents: 500, expires_at: '2027-03-01T10:00:00Z' },
      { credit_id: 'c2', remaining_cents: 600, expires_at: '2027-11-11T22:30:00Z' },
    ],
  },
  {
    venue_id: 'v2',
    venue_name: 'Lefkothea',
    available_cents: 250,
    credits: [{ credit_id: 'c3', remaining_cents: 250, expires_at: '2027-06-20T09:00:00Z' }],
  },
];

function props(overrides: Partial<OwedViewProps> = {}): OwedViewProps {
  return {
    owed: { status: 'ready', data: owed },
    credit: { status: 'ready', data: credit },
    onRetryOwed: jest.fn(),
    onRetryCredit: jest.fn(),
    onPay: jest.fn(),
    payingKey: null,
    message: null,
    ...overrides,
  };
}

describe('Pay what I owe', () => {
  it('shows the server’s total and each debt’s amount unchanged (680 -> €6.80)', async () => {
    await render(<OwedView {...props()} />);
    expect(screen.getByText('You owe €13.60')).toBeTruthy();
    const venueDebt = within(screen.getByTestId('debt-d1'));
    expect(venueDebt.getByText('Nuevo Campo')).toBeTruthy();
    expect(venueDebt.getByText('Your share was never paid')).toBeTruthy();
    expect(venueDebt.getByText('€6.80')).toBeTruthy();
    expect(venueDebt.getByRole('button', { name: 'Pay €6.80' })).toBeTruthy();
    expect(within(screen.getByTestId('debt-d2')).getByText('Futty')).toBeTruthy();
  });

  it('adds no fee: no service fee line, and the button pays exactly the debt', async () => {
    await render(<OwedView {...props()} />);
    expect(screen.queryByText(/Service fee/)).toBeNull();
    expect(screen.queryByText('€7.60')).toBeNull();
    expect(screen.getByText('Pay it to book, join games or pay cash.')).toBeTruthy();
  });

  it('pays the debt that was tapped', async () => {
    const p = props();
    await render(<OwedView {...p} />);
    await fireEvent.press(within(screen.getByTestId('debt-d1')).getByRole('button', { name: 'Pay €6.80' }));
    expect(p.onPay).toHaveBeenCalledWith({ type: 'debt', debt: owed.debts[0] });
  });

  it('lists each payment that didn’t go through with its own action', async () => {
    const p = props();
    await render(<OwedView {...p} />);
    expect(screen.getByText('Payments to finish')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Update card' }));
    expect(p.onPay).toHaveBeenLastCalledWith({ type: 'payment', payment: owed.payments[0] });
    await fireEvent.press(screen.getByRole('button', { name: 'Pay €6.00 by card' }));
    expect(p.onPay).toHaveBeenLastCalledWith({ type: 'payment', payment: owed.payments[1] });
  });

  it('a failed guarantee shows its hold small and labelled, never as money owed (6000 -> Hold: €60.00)', async () => {
    await render(<OwedView {...props()} />);
    const row = within(screen.getByTestId('payment-card_failed:b3:'));
    expect(row.getByText('Hold: €60.00')).toBeTruthy();
    expect(row.queryByText('€60.00')).toBeNull();
    expect(row.getByText(/Your booking stays on\./)).toBeTruthy();
  });

  it('unticked cash without the booking’s mode shows the server’s amount and neutral words', async () => {
    await render(<OwedView {...props()} />);
    const row = within(screen.getByTestId('payment-cash_unpaid:b4:s4'));
    expect(row.getByText('€6.00')).toBeTruthy();
    expect(row.getByText('Cash for your spot wasn’t ticked as paid. You can pay it by card now.')).toBeTruthy();
  });

  it.each([
    ['each_pays_responsible', 'Pay €6.00 by card now, or Andreas will be charged for your spot.'],
    ['each_pays_own_spot', 'Pay €6.00 by card now, or remain in debt to Nuevo Campo.'],
  ] as const)('unticked cash in %s uses spec 13’s sentence', async (mode, sentence) => {
    const cash = { ...owed.payments[1], payment_mode: mode, booker_name: 'Andreas', is_booker: false };
    await render(<OwedView {...props({ owed: { status: 'ready', data: { ...owed, payments: [cash] } } })} />);
    expect(within(screen.getByTestId('payment-cash_unpaid:b4:s4')).getByText(sentence)).toBeTruthy();
  });

  it('disables every pay button while one is paying', async () => {
    const p = props({ payingKey: 'debt:d1' });
    await render(<OwedView {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Update card' }));
    expect(p.onPay).not.toHaveBeenCalled();
  });

  it('says so when nothing is owed', async () => {
    await render(<OwedView {...props({ owed: { status: 'ready', data: { blocked: false, debt_cents: 0, debts: [], payments: [] } } })} />);
    expect(screen.getByText('You don’t owe anything.')).toBeTruthy();
    expect(screen.queryByText('Payments to finish')).toBeNull();
  });

  it('shows the message after paying', async () => {
    await render(<OwedView {...props({ message: { tone: 'info', text: 'Payment sent. It clears once Stripe confirms it.' } })} />);
    expect(screen.getByText('Payment sent. It clears once Stripe confirms it.')).toBeTruthy();
  });

  it('shows a skeleton while loading and a retry on error', async () => {
    const p = props({ owed: { status: 'loading' } });
    const view = await render(<OwedView {...p} />);
    expect(screen.getByTestId('owed-skeleton')).toBeTruthy();
    await view.rerender(<OwedView {...p} owed={{ status: 'error', message: 'Could not load.' }} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(p.onRetryOwed).toHaveBeenCalled();
  });
});

describe('credit', () => {
  it('shows each venue with its credit and each expiry, as the server sent them', async () => {
    await render(<OwedView {...props()} />);
    const nuevo = within(screen.getByTestId('credit-v1'));
    expect(nuevo.getByText('Nuevo Campo')).toBeTruthy();
    expect(nuevo.getByText('€11.00')).toBeTruthy();
    expect(nuevo.getByText('Expires 1 Mar 2027')).toBeTruthy();
    expect(nuevo.getByText('€5.00')).toBeTruthy();
    expect(nuevo.getByText('Expires 12 Nov 2027')).toBeTruthy();
    expect(nuevo.getByText('€6.00')).toBeTruthy();
    const lefkothea = within(screen.getByTestId('credit-v2'));
    expect(lefkothea.getByText('Lefkothea')).toBeTruthy();
    expect(lefkothea.getAllByText('€2.50')).toHaveLength(2);
    expect(lefkothea.getByText('Expires 20 Jun 2027')).toBeTruthy();
  });

  it('says so when there is no credit', async () => {
    await render(<OwedView {...props({ credit: { status: 'ready', data: [] } })} />);
    expect(screen.getByText('No credit right now.')).toBeTruthy();
  });
});

// Phone test, 11 December: the €12.00 share Stripe had just taken was still
// listed with Pay under "Payments to finish" until the webhook landed.
describe('Pay what I owe: a payment in flight', () => {
  const due = {
    kind: 'payment_due' as const,
    booking_id: 'b9',
    share_id: 's9',
    venue_name: 'Ayia Napa Arena',
    booking_day: '2026-12-13',
    start_time: '19:00:00',
    amount_cents: 1200,
  };
  const withDue: Owed = { blocked: false, debt_cents: 0, debts: [], payments: [due] };
  const key = 'payment_due:b9:s9';

  it('offers Pay while nothing is in flight', async () => {
    await render(<OwedView {...props({ owed: { status: 'ready', data: withDue } })} />);
    expect(within(screen.getByTestId(`payment-${key}`)).getByRole('button', { name: 'Pay €12.00' })).toBeTruthy();
  });

  it('the share’s row: one processing line and no Pay button', async () => {
    await render(
      <OwedView
        {...props({
          owed: { status: 'ready', data: withDue },
          inFlight: { shareIds: new Set(['s9']), phase: 'confirming', onRetry: jest.fn() },
        })}
      />,
    );
    const row = within(screen.getByTestId(`payment-${key}`));
    expect(row.getByText('Confirming your payment…')).toBeTruthy();
    expect(row.queryByText('Your share isn’t paid yet.')).toBeNull();
    expect(row.queryByRole('button', { name: 'Pay €12.00' })).toBeNull();
  });

  it('not confirmed yet: Try again on the row, still no Pay', async () => {
    const onRetry = jest.fn();
    await render(
      <OwedView
        {...props({ owed: { status: 'ready', data: withDue }, inFlight: { shareIds: new Set(['s9']), phase: 'not_confirmed', onRetry } })}
      />,
    );
    const row = within(screen.getByTestId(`payment-${key}`));
    expect(row.getByText('Payment not confirmed yet. Check again in a minute.')).toBeTruthy();
    expect(row.queryByRole('button', { name: 'Pay €12.00' })).toBeNull();
    await fireEvent.press(row.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('other rows keep their own action', async () => {
    await render(<OwedView {...props({ inFlight: { shareIds: new Set(['s9']), phase: 'confirming', onRetry: jest.fn() } })} />);
    expect(screen.getByRole('button', { name: 'Update card' })).toBeTruthy();
  });
});

// Android re-check, 12 December (n01-unpaid-after-abandon): «Δεν χρωστάς
// τίποτα» stood right above an unpaid €64.50 booking, with no deadline.
describe('Pay what I owe: payments to finish (re-check N2, N3)', () => {
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
  const { setCachedRules } = jest.requireActual<typeof import('@/lib/rules')>('@/lib/rules');
  const { primeRules, SPEC_RULES } = jest.requireActual<typeof import('@/lib/rules.fixtures')>('@/lib/rules.fixtures');
  // Held at 15:50 Cyprus time: the server's deadline is 16:05 (14:05 UTC).
  const held = {
    kind: 'payment_due' as const,
    booking_id: 'b10',
    share_id: 's10',
    venue_name: 'E2E Arena',
    booking_day: '2026-12-13',
    start_time: '18:00:00',
    amount_cents: 6450,
    pay_by: '2026-12-12T14:05:00Z',
    is_booker: true,
  };
  const key = 'payment_due:b10:s10';
  const data: Owed = { blocked: false, debt_cents: 0, debts: [], payments: [held] };

  afterEach(async () => {
    setCachedRules(null);
    await i18n.changeLanguage('en');
  });

  it('the top line counts the payment to finish, never "You owe nothing"', async () => {
    await i18n.changeLanguage('el');
    await render(<OwedView {...props({ owed: { status: 'ready', data }, now: new Date('2026-12-12T13:55:00Z') })} />);
    expect(screen.getByText('Έχεις 1 πληρωμή να ολοκληρώσεις')).toBeTruthy();
    expect(screen.queryByText('Δεν χρωστάς τίποτα.')).toBeNull();
  });

  it('a payment being confirmed is not counted', async () => {
    await render(
      <OwedView
        {...props({ owed: { status: 'ready', data }, inFlight: { shareIds: new Set(['s10']), phase: 'confirming', onRetry: jest.fn() } })}
      />,
    );
    expect(screen.getByText('You don’t owe anything.')).toBeTruthy();
  });

  it('the row shows the deadline and the time left, with Pay', async () => {
    await i18n.changeLanguage('el');
    await render(<OwedView {...props({ owed: { status: 'ready', data }, now: new Date('2026-12-12T13:55:00Z') })} />);
    const row = within(screen.getByTestId(`payment-${key}`));
    expect(row.getByText('Πλήρωσε έως 16:05 · απομένουν 10:00')).toBeTruthy();
    expect(row.getByRole('button', { name: /Πληρωμή 64,50/ })).toBeTruthy();
  });

  it('once the deadline passes: the expiry line and no Pay', async () => {
    primeRules(SPEC_RULES);
    await render(<OwedView {...props({ owed: { status: 'ready', data }, now: new Date('2026-12-12T14:05:00Z') })} />);
    const row = within(screen.getByTestId(`payment-${key}`));
    expect(row.getByText("Your booking expired because it wasn't paid within 15 minutes")).toBeTruthy();
    expect(row.queryByRole('button', { name: /Pay/ })).toBeNull();
  });
});
