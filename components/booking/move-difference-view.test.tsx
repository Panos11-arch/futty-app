import { fireEvent, render, screen } from '@testing-library/react-native';

import { MoveDifferenceView, type MoveDifferenceViewProps } from '@/components/booking/move-difference-view';
import { i18n } from '@/lib/i18n';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

// Worked example E/F: moved at 15:50 Cyprus time (13:50 UTC in December),
// the difference due by 16:05.
const now = new Date('2026-12-16T13:50:00Z');

function props(overrides: Partial<MoveDifferenceViewProps> = {}): MoveDifferenceViewProps {
  return {
    difference: { move_id: 'm1', status: 'awaiting_booker', amount_cents: 4180, pay_by: '2026-12-16T14:05:00Z', expired: false },
    venueName: 'Test Arena',
    booking: { booking_day: '2026-12-16', start_time: '18:00:00', end_time: '19:00:00' },
    onPay: jest.fn(),
    paying: false,
    error: null,
    now,
    ...overrides,
  };
}

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('MoveDifferenceView', () => {
  it("E/F: the server's €41.80, its deadline and countdown, and Pay", async () => {
    const onPay = jest.fn();
    await render(<MoveDifferenceView {...props({ onPay })} />);
    expect(screen.getByText('Pay the difference')).toBeTruthy();
    expect(screen.getByText('Pay by 16:05 · 15:00 left')).toBeTruthy();
    expect(screen.getByText('Your booking changes to its new format once this is paid.')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Pay €41.80' }));
    expect(onPay).toHaveBeenCalledTimes(1);
  });

  it('F: past the deadline, or expired by the server: nothing changed, no Pay', async () => {
    await render(<MoveDifferenceView {...props({ now: new Date('2026-12-16T14:06:00Z') })} />);
    expect(screen.getByTestId('move-difference-expired')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pay €/ })).toBeNull();
    await screen.unmount();
    await render(<MoveDifferenceView {...props({ difference: { ...props().difference, status: 'expired', expired: true } })} />);
    expect(screen.getByText("The difference wasn't paid in time, so your booking stays as it was.")).toBeTruthy();
  });

  it('the card is being charged: the deadline, the charging line, no Pay', async () => {
    await render(<MoveDifferenceView {...props({ difference: { ...props().difference, status: 'charging' } })} />);
    expect(screen.getByTestId('move-difference-deadline')).toBeTruthy();
    expect(screen.getByText('Your card is being charged. Check again in a minute.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Pay €/ })).toBeNull();
  });

  it('in Greek, with an error line', async () => {
    await i18n.changeLanguage('el');
    await render(<MoveDifferenceView {...props({ error: 'Η κάρτα σου απορρίφθηκε. Δοκίμασε άλλη κάρτα.' })} />);
    expect(screen.getByText('Πλήρωσε τη διαφορά')).toBeTruthy();
    expect(screen.getByText('Πλήρωσε έως 16:05 · απομένουν 15:00')).toBeTruthy();
    expect(screen.getByTestId('move-difference-error')).toBeTruthy();
  });
});
