import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { PayShareView, type PayShareViewProps } from '@/components/booking/pay-share-view';
import { i18n } from '@/lib/i18n';
import { detailFixture } from '@/lib/booking-search.fixtures';
import type { PayShareData } from '@/lib/booking-search';
import { setCachedRules } from '@/lib/rules';
import { primeRules, SPEC_RULES } from '@/lib/rules.fixtures';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const now = new Date('2026-11-16T08:00:00Z');
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();
const terms = { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 };

function props(data: Partial<PayShareData> = {}, overrides: Partial<PayShareViewProps> = {}): PayShareViewProps {
  return {
    data: { status: 'ready', data: { detail: detailFixture(), blocked: false, cancellation: terms, ...data } },
    onRetry: jest.fn(),
    onPay: jest.fn(),
    paying: false,
    error: null,
    now,
    ...overrides,
  };
}

const CASH_CHIP = 'Pay the pitch in cash at the venue';

const isDisabled =(name: string | RegExp) => screen.getByRole('button', { name }).props.accessibilityState?.disabled === true;

describe('PayShareView', () => {
  // Re-check N2: the server's deadline (08:15 UTC = 10:15 Cyprus) and the time left.
  it('shows the deadline and countdown while the share is unpaid; none without one', async () => {
    await render(<PayShareView {...props({}, { payBy: at(15) })} />);
    expect(screen.getByText('Pay by 10:15 · 15:00 left')).toBeTruthy();
    await screen.unmount();
    await render(<PayShareView {...props()} />);
    expect(screen.queryByTestId('pay-share-deadline')).toBeNull();
  });

  describe('the 15 minutes run out (re-check N2)', () => {
    afterEach(async () => {
      setCachedRules(null);
      await i18n.changeLanguage('en');
    });

    it('past the deadline: the expiry line, no Pay, no moments', async () => {
      primeRules(SPEC_RULES);
      await i18n.changeLanguage('el');
      await render(<PayShareView {...props({}, { payBy: at(-1) })} />);
      expect(screen.getByText('Η κράτηση έληξε γιατί δεν πληρώθηκε μέσα σε 15 λεπτά')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Πληρωμή/ })).toBeNull();
      expect(screen.queryByTestId('pay-share-deadline')).toBeNull();
    });

    it('the server says it expired: the expiry line in place of "nothing to pay"', async () => {
      primeRules(SPEC_RULES);
      const cancelled = detailFixture({ me: { status: 'cancelled' } });
      await render(<PayShareView {...props({ detail: cancelled }, { expired: true })} />);
      expect(screen.getByText("Your booking expired because it wasn't paid within 15 minutes")).toBeTruthy();
      expect(screen.queryByText(/Nothing to pay/i)).toBeNull();
      await screen.unmount();
      await render(<PayShareView {...props({ detail: cancelled }, { expired: true, expiryKind: 'spot' })} />);
      expect(screen.getByText("Your spot expired because it wasn't paid within 15 minutes")).toBeTruthy();
    });
  });

  // Re-check 23 (b10-pay-share-page): one format pill, not «5×5» twice.
  it('shows the format once', async () => {
    await render(<PayShareView {...props()} />);
    const facts = screen.getByTestId('pay-share-facts');
    expect(within(facts).getAllByText(/5/)).toHaveLength(1);
  });

  it('shows the player’s own share exactly as the server sent it (680 → €6.80)', async () => {
    const p = props();
    await render(<PayShareView {...p} />);
    expect(screen.getByText('Nuevo Campo')).toBeTruthy();
    expect(screen.getByText('€6.00')).toBeTruthy();
    expect(screen.getByText('€0.80')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pay €6.80' }));
    expect(p.onPay).toHaveBeenCalledWith({ method: 'card', acceptNonRefundable: false, useCredit: false });
  });

  it('a share already chosen as cash: the server’s card and cash amounts', async () => {
    await render(
      <PayShareView {...props({ detail: detailFixture({ me: { payment_method: 'cash', amount_cents: 80, cash_cents: 600 } }) })} />,
    );
    expect(screen.getByText('€0.80 fee by card now, €6.00 cash at the venue.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pay €0.80' })).toBeTruthy();
  });

  it('no cash choice when the server says cash isn’t allowed, even in an each-pays booking', async () => {
    const p = props({ detail: detailFixture({ booking: { payment_mode: 'each_pays_own_spot' }, cash_allowed: false }) });
    await render(<PayShareView {...p} />);
    expect(screen.queryByRole('button', { name: CASH_CHIP })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Pay €6.80' }));
    expect(p.onPay).toHaveBeenCalledWith({ method: 'card', acceptNonRefundable: false, useCredit: false });
  });

  describe('cash, when the server allows it', () => {
    // Odd amounts, so the test fails if the app works anything out itself.
    const cashDetail = () => detailFixture({ cash_allowed: true, me: { cash: { cash_cents: 567, card_cents: 79 } } });

    it('offers cash and shows the server’s cash amounts (567 → €5.67 cash, 79 → €0.79 by card)', async () => {
      const p = props({ detail: cashDetail() });
      await render(<PayShareView {...p} />);
      expect(screen.getByRole('button', { name: 'Pay €6.80' })).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: CASH_CHIP }));
      expect(screen.getByText('€0.79 fee by card now, €5.67 cash at the venue.')).toBeTruthy();
      expect(screen.getAllByText('By card now').length).toBeGreaterThan(0);
      await fireEvent.press(screen.getByRole('button', { name: 'Pay €0.79' }));
      expect(p.onPay).toHaveBeenCalledWith({ method: 'cash', acceptNonRefundable: false, useCredit: false });
    });

    it('turning cash off goes back to the card amount', async () => {
      const p = props({ detail: cashDetail() });
      await render(<PayShareView {...p} />);
      await fireEvent.press(screen.getByRole('button', { name: CASH_CHIP }));
      await fireEvent.press(screen.getByRole('button', { name: CASH_CHIP }));
      expect(screen.queryByText(/in cash at the venue\.$/)).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Pay €6.80' }));
      expect(p.onPay).toHaveBeenCalledWith({ method: 'card', acceptNonRefundable: false, useCredit: false });
    });

    it('nothing to pay by card: the card is only saved', async () => {
      const p = props({ detail: detailFixture({ cash_allowed: true, me: { cash: { cash_cents: 600, card_cents: 0 } } }) });
      await render(<PayShareView {...p} />);
      await fireEvent.press(screen.getByRole('button', { name: CASH_CHIP }));
      expect(screen.getByText('You pay €6.00 in cash at the venue.')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Save my card' }));
      expect(p.onPay).toHaveBeenCalledWith({ method: 'cash', acceptNonRefundable: false, useCredit: false });
    });

    it('no cash choice for a player who owes money', async () => {
      await render(<PayShareView {...props({ detail: cashDetail(), blocked: true })} />);
      expect(screen.queryByRole('button', { name: CASH_CHIP })).toBeNull();
    });

    it('no cash choice without the server’s cash amounts', async () => {
      await render(<PayShareView {...props({ detail: detailFixture({ cash_allowed: true, me: { cash: null } }) })} />);
      expect(screen.queryByRole('button', { name: CASH_CHIP })).toBeNull();
    });

    it('a share already chosen as cash shows no choice', async () => {
      const detail = detailFixture({
        cash_allowed: true,
        me: { payment_method: 'cash', amount_cents: 80, cash_cents: 600, cash: { cash_cents: 600, card_cents: 80 } },
      });
      await render(<PayShareView {...props({ detail })} />);
      expect(screen.queryByRole('button', { name: CASH_CHIP })).toBeNull();
      expect(screen.getByRole('button', { name: 'Pay €0.80' })).toBeTruthy();
    });
  });

  it('a player who owes money (my_owed blocked) sees the debt line and can’t pay', async () => {
    const p = props({ blocked: true });
    await render(<PayShareView {...p} />);
    expect(screen.getByText('You owe money to a venue. Pay it before booking.')).toBeTruthy();
    expect(isDisabled('Pay €6.80')).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Pay €6.80' }));
    expect(p.onPay).not.toHaveBeenCalled();
  });

  it('the debt line links to "Pay what I owe"', async () => {
    const onPayOwed = jest.fn();
    await render(<PayShareView {...props({ blocked: true }, { onPayOwed })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Pay what I owe' }));
    expect(onPayOwed).toHaveBeenCalledTimes(1);
  });

  it('no debt line when the player owes nothing', async () => {
    await render(<PayShareView {...props({}, { onPayOwed: jest.fn() })} />);
    expect(screen.queryByRole('button', { name: 'Pay what I owe' })).toBeNull();
    expect(screen.queryByText('You owe money to a venue. Pay it before booking.')).toBeNull();
    expect(isDisabled('Pay €6.80')).toBe(false);
  });

  it('the notice appears at 5h59m before kickoff (past the server’s refunds_stop_at) and must be accepted', async () => {
    const p = props({ detail: detailFixture({ booking: { kickoff_at: at(359), refunds_stop_at: at(-1) } }) });
    await render(<PayShareView {...p} />);
    expect(screen.getByText('Non-refundable')).toBeTruthy();
    expect(isDisabled('Pay €6.80')).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Accept non-refundable' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pay €6.80' }));
    expect(p.onPay).toHaveBeenCalledWith({ method: 'card', acceptNonRefundable: true, useCredit: false });
  });

  it('no notice at 6h01m before kickoff (before the server’s refunds_stop_at)', async () => {
    await render(<PayShareView {...props({ detail: detailFixture({ booking: { kickoff_at: at(361), refunds_stop_at: at(1) } }) })} />);
    expect(screen.queryByText('Non-refundable')).toBeNull();
    expect(isDisabled('Pay €6.80')).toBe(false);
  });

  it.each([
    ['authorized', 'Your payment is held.'],
    ['paid', 'Paid.'],
    ['covered', 'The booker paid for your spot.'],
  ])('nothing to pay when the share is %s', async (status, text) => {
    await render(<PayShareView {...props({ detail: detailFixture({ me: { status } }) })} />);
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull();
  });

  it('a player with no spot in the booking', async () => {
    await render(<PayShareView {...props({ detail: detailFixture({ me: null }) })} />);
    expect(screen.getByText('You don’t have a spot in this booking.')).toBeTruthy();
  });

  it('shows the cancellation line, and Rules opens the three lines (S23a)', async () => {
    await render(<PayShareView {...props()} />);
    expect(screen.getByText(/^Free to cancel for /)).toBeTruthy();
    expect(screen.queryByText(/whichever comes first\.$/)).toBeNull();
    await fireEvent.press(screen.getByRole('link', { name: 'Rules' }));
    expect(screen.getByText(/whichever comes first\.$/)).toBeTruthy();
    expect(screen.getByText(/is kept for each player paid for/)).toBeTruthy();
    expect(screen.getByText('Less than 6 hours before kickoff, there are no refunds.')).toBeTruthy();
  });

  it('shows a failed load with a retry', async () => {
    const p = props({}, { data: { status: 'error', message: 'Network down' } });
    await render(<PayShareView {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(p.onRetry).toHaveBeenCalled();
  });
});

// Pay fails without a word (30 November): the line sits right above Pay.
describe('PayShareView: the Pay error line', () => {
  it('shows the error as one line in the Pay area, outside the scrolling content', async () => {
    await render(<PayShareView {...props({}, { error: 'Card declined.' })} />);
    const footer = screen.getByTestId('pay-share-footer');
    expect(within(footer).getByTestId('pay-share-error')).toBeTruthy();
    expect(within(footer).getByText('Card declined.')).toBeTruthy();
    expect(within(footer).getByTestId('sticky-action-bar')).toBeTruthy();
    let inScroll = false;
    for (let n = (footer as unknown as { parent: { type: unknown; parent: unknown } | null }).parent; n; n = n.parent as typeof n) {
      if (n.type === 'RCTScrollView') inScroll = true;
    }
    expect(inScroll).toBe(false);
  });

  it('no error: no line', async () => {
    await render(<PayShareView {...props()} />);
    expect(screen.queryByTestId('pay-share-error')).toBeNull();
  });
});

// P1b: a booking under the 7 December policy shows the server's three moments.
describe('PayShareView: "If you pay now" (7 December policy)', () => {
  // Paying now at 10:00 for a 19:00 game, 6-hour cutoff: free until 11:00,
  // then €0.50 kept and €6.30 back until 13:00.
  const moments = {
    free_until: at(60),
    fee_until: '2026-11-16T11:00:00Z',
    fee_cents: 50,
    card_back_cents: 630,
    credit_back_cents: 0,
    refund_cutoff_hours: 6,
    no_credit_refunds: true,
  };

  it('an unpaid share: the moments under "If you pay now", not the rules lines', async () => {
    await render(<PayShareView {...props({ moments })} />);
    const box = screen.getByTestId('cancellation');
    expect(within(box).getByText('If you pay now')).toBeTruthy();
    expect(within(box).getByText('Free cancel until 11:00')).toBeTruthy();
    expect(within(box).getByText('€0.50 fee until 13:00')).toBeTruthy();
    expect(within(box).getByText('€6.30 back to your card')).toBeTruthy();
    expect(within(box).getByText('No refund after 13:00')).toBeTruthy();
    expect(screen.queryByTestId('cancellation-rules')).toBeNull();
  });

  // Bug hunt 15 December, bug 3 (spec 13 example 14): only the €0.45 card
  // fee is paid now: kept after the free time, nothing back.
  it('paying the pitch in cash: the card fee kept, nothing back', async () => {
    const detail = detailFixture({ me: { cash: { cash_cents: 600, card_cents: 45 } }, cash_allowed: true });
    await render(<PayShareView {...props({ detail, moments })} />);
    await fireEvent.press(screen.getByRole('button', { name: CASH_CHIP }));
    expect(screen.getByText(/^€0\.45 fee until /)).toBeTruthy();
    expect(screen.getByText("Cash: the €0.45 you paid by card is kept. You haven't paid the cash yet, so nothing else is charged.")).toBeTruthy();
    expect(screen.queryByText(/handed back/)).toBeNull();
  });

  it('a booking made before it keeps its rules lines', async () => {
    await render(<PayShareView {...props({ moments: null })} />);
    expect(screen.getByTestId('cancellation-rules')).toBeTruthy();
    expect(screen.queryByText('If you pay now')).toBeNull();
  });
});

// Phone test, 11 December: Stripe's sheet said Done but the webhook hadn't
// landed, so the share was still pending and Pay showed again.
describe('PayShareView: a payment in flight', () => {
  const confirming = (phase: 'confirming' | 'not_confirmed', onRetry = jest.fn()) => ({ phase, onRetry });

  it('one processing line and no Pay button', async () => {
    await render(
      <PayShareView {...props({}, { confirming: confirming('confirming'), payBy: at(15) })} />,
    );
    expect(screen.getByText('Confirming your payment…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull();
    expect(screen.queryByTestId('pay-share-deadline')).toBeNull();
  });

  it('not confirmed yet: the order screen’s line, Try again, still no Pay', async () => {
    const onRetry = jest.fn();
    await render(<PayShareView {...props({}, { confirming: confirming('not_confirmed', onRetry) })} />);
    expect(screen.getByText('Payment not confirmed yet. Check again in a minute.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pay/ })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('a share the server already shows as held: its normal words, no processing line', async () => {
    await render(
      <PayShareView {...props({ detail: detailFixture({ me: { status: 'authorized' } }) }, { confirming: confirming('confirming') })} />,
    );
    expect(screen.queryByText('Confirming your payment…')).toBeNull();
  });
});
