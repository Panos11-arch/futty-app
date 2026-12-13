import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { OwedBanner } from '@/components/home/owed-banner';
import { CHECK_EVERY_MS, CHECKS, markShareInFlight, resetSharesInFlight } from '@/lib/payment-in-flight';
import { type Owed, type OwedDebt, type OwedPayment, paymentSentence } from '@/lib/use-owed';

// The focus effect is captured so a test can come back to Home.
let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    useFocusEffect: (effect: () => void) =>
      useEffect(() => {
        mockFocus = effect;
        effect();
      }, [effect]),
  };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const nothingOwed: Owed = { blocked: false, debt_cents: 0, debts: [], payments: [] };
let mockState: { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: Owed } = {
  status: 'loading',
};
const mockReload = jest.fn();
const mockRefresh = jest.fn();
// Only the hook is faked: the banner's words come from the real helpers.
jest.mock('@/lib/use-owed', () => ({
  ...jest.requireActual('@/lib/use-owed'),
  useOwed: () => ({ state: mockState, reload: mockReload, refresh: mockRefresh }),
}));

const debt = (over: Partial<OwedDebt> = {}): OwedDebt => ({
  debt_id: 'd1',
  owed_to: 'venue',
  venue_id: 'v1',
  venue_name: 'Nuevo Campo',
  booking_id: 'b1',
  amount_cents: 600,
  reason: 'cash_unpaid',
  created_at: '2026-11-14T20:00:00.000Z',
  ...over,
});
const payment = (over: Partial<OwedPayment> = {}): OwedPayment => ({
  kind: 'payment_due',
  booking_id: 'b1',
  share_id: null,
  venue_name: 'English School',
  booking_day: '2026-11-20',
  start_time: '19:00:00',
  amount_cents: 680,
  ...over,
});

describe('Home owed banner', () => {
  beforeEach(() => {
    mockReload.mockClear();
    jest.mocked(router.push).mockClear();
  });

  it('loading: nothing, never a skeleton (Home is never blocked by it)', async () => {
    mockState = { status: 'loading' };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.queryByTestId('owed-banner')).toBeNull();
    expect(screen.toJSON()).toBeNull();
  });

  it('an error: nothing (Home stays usable)', async () => {
    mockState = { status: 'error', message: 'offline' };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('nothing owed: hidden', async () => {
    mockState = { status: 'ready', data: nothingOwed };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.queryByTestId('owed-banner')).toBeNull();
  });

  it("a debt: the server's amount to the cent and its venue", async () => {
    mockState = { status: 'ready', data: { ...nothingOwed, blocked: true, debt_cents: 600, debts: [debt()] } };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.getByTestId('owed-banner')).toBeTruthy();
    expect(screen.getByText('You owe €6.00. Pay it before booking.')).toBeTruthy();
    expect(screen.getByText('Nuevo Campo')).toBeTruthy();
  });

  it('debts to two places name neither', async () => {
    mockState = {
      status: 'ready',
      data: {
        ...nothingOwed,
        blocked: true,
        debt_cents: 1300,
        debts: [debt(), debt({ debt_id: 'd2', owed_to: 'futty', venue_id: null, venue_name: null, amount_cents: 700 })],
      },
    };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.getByText('You owe €13.00. Pay it before booking.')).toBeTruthy();
    expect(screen.queryByText('Nuevo Campo')).toBeNull();
  });

  it('an unpaid spot: its sentence and venue', async () => {
    mockState = { status: 'ready', data: { ...nothingOwed, payments: [payment()] } };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.getByText(paymentSentence('payment_due'))).toBeTruthy();
    expect(screen.getByText('English School')).toBeTruthy();
  });

  it('is a compact card read out as an alert, the button once', async () => {
    mockState = { status: 'ready', data: { ...nothingOwed, payments: [payment()] } };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByTestId('icon-exclamationmark.circle.fill', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('Pay what I owe opens the pay screen', async () => {
    mockState = { status: 'ready', data: { ...nothingOwed, payments: [payment()] } };
    await render(<OwedBanner refreshSignal={0} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Pay what I owe' }));
    expect(router.push).toHaveBeenCalledWith('/account/payments/owed');
  });

  it('checks again on return to Home and on pull to refresh, not on first load', async () => {
    mockState = { status: 'ready', data: nothingOwed };
    await render(<OwedBanner refreshSignal={0} />);
    expect(mockReload).not.toHaveBeenCalled();
    await act(async () => mockFocus!());
    expect(mockReload).toHaveBeenCalledTimes(1);
    await screen.rerender(<OwedBanner refreshSignal={1} />);
    expect(mockReload).toHaveBeenCalledTimes(2);
  });
});

// Phone test, 11 December: Home said the share wasn't paid, with "Pay what I
// owe", while Stripe's webhook for it was still on its way.
describe('Home owed banner: a payment in flight', () => {
  beforeEach(() => {
    resetSharesInFlight();
    mockRefresh.mockClear();
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  const dueShare = payment({ share_id: 's9', venue_name: 'Ayia Napa Arena', amount_cents: 1200 });

  it('only that share owed: one processing line, its venue, no Pay button', async () => {
    markShareInFlight('s9');
    mockState = { status: 'ready', data: { ...nothingOwed, payments: [dueShare] } };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.getByText('Confirming your payment…')).toBeTruthy();
    expect(screen.getByText('Ayia Napa Arena')).toBeTruthy();
    expect(screen.queryByText(paymentSentence('payment_due'))).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pay what I owe' })).toBeNull();
  });

  it('asks the server again without blanking the card, then says not confirmed yet', async () => {
    markShareInFlight('s9');
    mockState = { status: 'ready', data: { ...nothingOwed, payments: [dueShare] } };
    await render(<OwedBanner refreshSignal={0} />);
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS * (CHECKS + 1)));
    expect(mockRefresh).toHaveBeenCalledTimes(CHECKS);
    expect(screen.getByText('Payment not confirmed yet. Check again in a minute.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pay what I owe' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).toHaveBeenCalledTimes(CHECKS + 1);
  });

  it('something else owed too: the usual banner for it, with Pay', async () => {
    markShareInFlight('s9');
    mockState = { status: 'ready', data: { ...nothingOwed, blocked: true, debt_cents: 600, debts: [debt()], payments: [dueShare] } };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.getByText('You owe €6.00. Pay it before booking.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pay what I owe' })).toBeTruthy();
  });

  it('once the server no longer lists it: nothing, and no more asking', async () => {
    markShareInFlight('s9');
    mockState = { status: 'ready', data: nothingOwed };
    await render(<OwedBanner refreshSignal={0} />);
    expect(screen.queryByTestId('owed-banner')).toBeNull();
    await act(async () => jest.advanceTimersByTime(CHECK_EVERY_MS * 3));
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});

// Android re-check, 12 December (N2): the unpaid booking on Home showed no
// deadline, and expired without a word.
describe('Home owed banner: the 15 minutes', () => {
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
  const { setCachedRules } = jest.requireActual<typeof import('@/lib/rules')>('@/lib/rules');
  const { primeRules, SPEC_RULES } = jest.requireActual<typeof import('@/lib/rules.fixtures')>('@/lib/rules.fixtures');
  const held = payment({ venue_name: 'E2E Arena', amount_cents: 6450, share_id: 's1', pay_by: '2026-12-12T14:05:00Z', is_booker: true });

  afterEach(async () => {
    setCachedRules(null);
    resetSharesInFlight();
    await i18n.changeLanguage('en');
  });

  it("the server's deadline and the time left, with Pay", async () => {
    await i18n.changeLanguage('el');
    mockState = { status: 'ready', data: { ...nothingOwed, payments: [held] } };
    await render(<OwedBanner refreshSignal={0} now={new Date('2026-12-12T13:55:00Z')} />);
    expect(screen.getByText('Πλήρωσε έως 16:05 · απομένουν 10:00')).toBeTruthy();
    expect(screen.getByTestId('owed-banner-pay')).toBeTruthy();
  });

  it('lapsed: "Your booking expired…", no Pay', async () => {
    primeRules(SPEC_RULES);
    await i18n.changeLanguage('el');
    mockState = { status: 'ready', data: { ...nothingOwed, payments: [held] } };
    await render(<OwedBanner refreshSignal={0} now={new Date('2026-12-12T14:06:00Z')} />);
    expect(screen.getByText('Η κράτηση έληξε γιατί δεν πληρώθηκε μέσα σε 15 λεπτά')).toBeTruthy();
    expect(screen.queryByTestId('owed-banner-pay')).toBeNull();
    expect(screen.queryByTestId('owed-banner-deadline')).toBeNull();
  });

  it('a debt takes the banner: no deadline shown', async () => {
    mockState = { status: 'ready', data: { blocked: true, debt_cents: 600, debts: [debt()], payments: [held] } };
    await render(<OwedBanner refreshSignal={0} now={new Date('2026-12-12T13:55:00Z')} />);
    expect(screen.queryByTestId('owed-banner-deadline')).toBeNull();
  });
});
