// S24: My bookings pulls to refresh, and Book a pitch opens Book when
// there's nothing booked.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';

import MyBookingsScreen from '@/app/my-bookings';

const mockReload = jest.fn();
let mockBookings: Record<string, unknown> = { status: 'ready', bookings: [] };

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null }) }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/use-my-bookings', () => ({ useMyBookings: () => ({ ...mockBookings, reload: mockReload }) }));
jest.mock('@/lib/use-venues', () => ({ useVenues: () => ({ status: 'ready', venues: [], cities: [], reload: jest.fn() }) }));
// Re-check N2: my_owed's unpaid bookings at the top.
const mockOwedReload = jest.fn();
let mockOwed: Record<string, unknown> = { status: 'ready', data: { blocked: false, debt_cents: 0, debts: [], payments: [] } };
jest.mock('@/lib/use-owed', () => ({
  ...jest.requireActual('@/lib/use-owed'),
  useOwed: () => ({ state: mockOwed, reload: mockOwedReload, refresh: jest.fn() }),
  useReloadOnReturn: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockBookings = { status: 'ready', bookings: [] };
  mockOwed = { status: 'ready', data: { blocked: false, debt_cents: 0, debts: [], payments: [] } };
});

describe('My bookings: waiting for payment (re-check N2)', () => {
  it('an unpaid booking sits at the top; Pay opens Pay my share for it', async () => {
    mockOwed = {
      status: 'ready',
      data: {
        blocked: false,
        debt_cents: 0,
        debts: [],
        payments: [
          {
            kind: 'payment_due',
            booking_id: 'b1',
            share_id: 's1',
            venue_name: 'E2E Arena',
            booking_day: '2099-12-13',
            start_time: '18:00:00',
            amount_cents: 6450,
            pay_by: '2099-12-12T14:05:00Z',
            is_booker: true,
          },
        ],
      },
    };
    await render(<MyBookingsScreen />);
    expect(screen.getByTestId('unpaid-b1')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Pay €64.50' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b1' } });
  });
});

describe('My bookings (S24)', () => {
  it('nothing booked: Book a pitch opens Book', async () => {
    await render(<MyBookingsScreen />);
    await fireEvent.press(screen.getByTestId('my-bookings-book'));
    expect(router.push).toHaveBeenCalledWith('/book');
  });

  it('pull to refresh reads the bookings again', async () => {
    await render(<MyBookingsScreen />);
    const refresh = screen.getByTestId('my-bookings-scroll').props.refreshControl as ReactElement<{ onRefresh: () => void }>;
    await act(async () => refresh.props.onRefresh());
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('loading shows the skeleton, not the empty line', async () => {
    mockBookings = { status: 'loading' };
    await render(<MyBookingsScreen />);
    expect(screen.queryByText('No upcoming bookings.')).toBeNull();
    expect(screen.queryByTestId('my-bookings-book')).toBeNull();
  });
});
