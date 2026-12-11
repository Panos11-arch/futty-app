// S20A (c): a booking's Share (app/booking/[id].tsx) sends the same text as
// before plus the sharer's futty.app/i game link; if there's no link, the old
// text alone. The view is a marker here: its own tests cover the button.
import { act, render, waitFor } from '@testing-library/react-native';
import { Share } from 'react-native';

import BookingDetailScreen from '@/app/booking/[id]';

import { openedProfiles } from '../profile-sheet-mock';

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
// The screen reads the signed-in player (a La Rouleta's captain, 11 December).
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-weather', () => ({ useGameWeather: () => ({ weather: null, loading: false }) }));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

beforeEach(() => {
  mockRpc.mockReset();
  mockViewProps = null;
});

async function share() {
  await render(<BookingDetailScreen />);
  await waitFor(() => expect(mockViewProps).not.toBeNull());
  await act(async () => (mockViewProps!.onShare as () => void)());
}

describe('Booking: Share', () => {
  it('the old text plus the game link', async () => {
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    mockRpc.mockResolvedValue({ data: 'Ab3dE6gH9k', error: null });
    await share();
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith({ message: 'Football at Arena, Sat 12:00.\nhttps://futty.app/i/Ab3dE6gH9k' }),
    );
    expect(mockRpc).toHaveBeenCalledWith('my_invite_link', { p_booking_id: 'b1' });
    spy.mockRestore();
  });

  it('the link fails: the old text, unchanged', async () => {
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'network' } });
    await share();
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ message: 'Football at Arena, Sat 12:00.' }));
    spy.mockRestore();
  });
});

describe('Booking: tap through (S22 b)', () => {
  it('a player in the booking opens the profile sheet', async () => {
    await render(<BookingDetailScreen />);
    await waitFor(() => expect(mockViewProps).not.toBeNull());
    await act(async () => (mockViewProps!.onOpenPlayer as (id: string) => void)('p3'));
    expect(openedProfiles.at(-1)).toEqual({ profileId: 'p3' });
  });
});

// No QR check-in anywhere (decided by Panos, 30 November).
it('the booking page passes no check-in panel to the view', async () => {
  mockRpc.mockResolvedValue({ data: null, error: null });
  await render(<BookingDetailScreen />);
  await waitFor(() => expect(mockViewProps).not.toBeNull());
  expect(mockViewProps).not.toHaveProperty('checkIn');
});
