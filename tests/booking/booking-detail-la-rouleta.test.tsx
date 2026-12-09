// P4b: the booking page's "Games and table" row for a confirmed La Rouleta
// (app/booking/[id].tsx), opening /la-rouleta-games with the booking.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';

import BookingDetailScreen from '@/app/booking/[id]';

let mockViewProps: Record<string, unknown> | null = null;
const mockRpc = jest.fn();
const detail = {
  booking: { id: 'b1', status: 'confirmed', booking_day: '2026-12-05', start_time: '12:00', end_time: '13:00' },
  venue: { id: 'v1', name: 'Arena' },
  gipedo: true,
  v2: null,
};

jest.mock('@stripe/stripe-react-native', () => ({
  useStripe: () => ({ handleNextAction: jest.fn(), initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'b1' }),
  useFocusEffect: jest.fn(),
}));
jest.mock('@/components/booking/booking-detail-view', () => ({
  BookingDetailView: (p: Record<string, unknown>) => ((mockViewProps = p), null),
}));
jest.mock('@/components/booking/squad-need', () => ({ SquadNeed: () => null }));
jest.mock('@/components/venue/weather-strip', () => ({ WeatherStrip: () => null }));
jest.mock('@/components/ui', () => ({ ...jest.requireActual('@/components/ui'), Sheet: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/booking-search', () => ({
  useLoad: () => ({ state: { status: 'ready', data: detail }, reload: jest.fn() }),
}));
jest.mock('@/lib/booking-detail', () => ({
  ...jest.requireActual('@/lib/booking-detail'),
  shareText: () => 'Football at Arena, Sat 12:00.',
  syncDetailInCalendar: () => Promise.resolve(),
  fetchCancellationOutcome: () => Promise.resolve(null),
  describeOutcome: () => undefined,
}));
jest.mock('@/lib/calendar', () => ({ isBookingInCalendar: () => false, removeBookingFromCalendar: jest.fn() }));
jest.mock('@/lib/use-invite-many', () => ({ useInviteMany: () => ({}) }));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
// P4b: whether the booking is a confirmed La Rouleta.
let mockRouleta = false;
jest.mock('@/lib/match/use-match-la-rouleta', () => ({ useBookingLaRouletaConfirmed: () => mockRouleta }));
jest.mock('@/lib/use-weather', () => ({ useGameWeather: () => ({ weather: null, loading: false }) }));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

beforeEach(() => {
  mockRouleta = false;
  (router.push as jest.Mock).mockReset();
  mockRpc.mockReset();
  mockViewProps = null;
});

async function open() {
  await render(<BookingDetailScreen />);
  await waitFor(() => expect(mockViewProps).not.toBeNull());
}

describe('Booking: a La Rouleta', () => {
  it('confirmed: a "Games and table" row that opens its page', async () => {
    mockRouleta = true;
    await open();
    await render(mockViewProps!.laRouleta as ReactElement);
    const row = screen.getByTestId('booking-la-rouleta-row');
    expect(row).toHaveTextContent('Games and table');
    expect(row.props.accessibilityRole).toBe('button');
    await fireEvent.press(row);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/la-rouleta-games', params: { bookingId: 'b1' } });
  });

  it('any other booking, or not confirmed yet: no row', async () => {
    await open();
    expect(mockViewProps!.laRouleta).toBeNull();
  });
});
