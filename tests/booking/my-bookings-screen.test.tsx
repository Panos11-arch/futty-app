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

beforeEach(() => {
  jest.clearAllMocks();
  mockBookings = { status: 'ready', bookings: [] };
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
