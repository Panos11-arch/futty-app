import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { UnpaidPayments } from '@/components/booking/unpaid-payments';
import { i18n } from '@/lib/i18n';
import { setCachedRules } from '@/lib/rules';
import { primeRules, SPEC_RULES } from '@/lib/rules.fixtures';
import type { OwedPayment } from '@/lib/use-owed';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

// Android re-check, 12 December (N2): the held E2E Arena booking, €64.50,
// with the server's deadline 16:05 Cyprus time (14:05 UTC).
const held: OwedPayment = {
  kind: 'payment_due',
  booking_id: 'b1',
  share_id: 's1',
  venue_name: 'E2E Arena',
  booking_day: '2026-12-13',
  start_time: '18:00:00',
  amount_cents: 6450,
  pay_by: '2026-12-12T14:05:00Z',
  is_booker: true,
};

afterEach(async () => {
  setCachedRules(null);
  await i18n.changeLanguage('en');
});

describe('UnpaidPayments (Your bookings)', () => {
  it('shows the unpaid booking with its deadline and countdown; Pay opens Pay my share', async () => {
    await i18n.changeLanguage('el');
    const onPay = jest.fn();
    await render(<UnpaidPayments payments={[held]} onPay={onPay} now={new Date('2026-12-12T13:51:00Z')} />);
    const row = within(screen.getByTestId('unpaid-b1'));
    expect(row.getByText('E2E Arena')).toBeTruthy();
    expect(row.getByText('Πλήρωσε έως 16:05 · απομένουν 14:00')).toBeTruthy();
    await fireEvent.press(row.getByRole('button', { name: /Πληρωμή 64,50/ }));
    expect(onPay).toHaveBeenCalledWith('b1');
  });

  it('once lapsed: the expiry line and no Pay', async () => {
    primeRules(SPEC_RULES);
    await render(<UnpaidPayments payments={[held]} onPay={jest.fn()} now={new Date('2026-12-12T14:05:01Z')} />);
    expect(screen.getByText("Your booking expired because it wasn't paid within 15 minutes")).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('nothing waiting (or only other kinds): nothing shown', async () => {
    await render(<UnpaidPayments payments={[{ ...held, kind: 'card_failed' }]} onPay={jest.fn()} />);
    expect(screen.queryByTestId('unpaid-payments')).toBeNull();
  });
});
