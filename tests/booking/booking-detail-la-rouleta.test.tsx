// P4b: the booking page's "Games and table" row for a confirmed La Rouleta
// (app/booking/[id].tsx), opening /la-rouleta-games with the booking.
// Panos, 11 December: a La Rouleta's teams block (decisions 4 to 6) in place
// of "who's playing", its team invites, Find players for a captain, and no
// whole-team cancel once confirmed.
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
// Panos, 11 December: the booking's La Rouleta (null: any other booking).
let mockRouletaDetail: Record<string, unknown> | null = null;
const mockRouletaReload = jest.fn(async () => undefined);
jest.mock('@/lib/la-rouleta-booking', () => ({
  ...jest.requireActual('@/lib/la-rouleta-booking'),
  useBookingLaRouleta: () => ({ detail: mockRouletaDetail, reload: mockRouletaReload }),
}));
const mockCreatePost = jest.fn(async () => null);
const mockCancelPost = jest.fn(async () => null);
jest.mock('@/lib/la-rouleta-join', () => ({
  ...jest.requireActual('@/lib/la-rouleta-join'),
  createLaRouletaTeamPost: (...a: unknown[]) => (mockCreatePost as jest.Mock)(...a),
  cancelLaRouletaTeamPost: (...a: unknown[]) => (mockCancelPost as jest.Mock)(...a),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'cap-a' } }) }));
jest.mock('@/lib/use-weather', () => ({ useGameWeather: () => ({ weather: null, loading: false }) }));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

beforeEach(() => {
  mockRouleta = false;
  mockRouletaDetail = null;
  mockRouletaReload.mockClear();
  mockCreatePost.mockClear();
  mockCancelPost.mockClear();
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

  it('any other booking: no La Rouleta block, the page as before', async () => {
    await open();
    expect(mockViewProps!.rouleta).toBeUndefined();
  });

  const rouletaDetail = (confirmed: boolean) => ({
    booking_id: 'b1',
    status: confirmed ? 'confirmed' : 'open',
    confirmed,
    is_booker: true,
    format_players: 5,
    teams: [
      {
        slot: 1,
        team_id: 'ta',
        name: 'Kato Lions',
        captain_id: 'cap-a',
        captain_name: 'Andreas K',
        missing: 2,
        open_post: null,
        counted: true,
        players: [{ profile_id: 'cap-a', name: 'Andreas K', status: 'authorized' }],
      },
    ],
  });

  it('a La Rouleta: its teams block; team invites open its own page; Find players posts for his team', async () => {
    mockRouletaDetail = rouletaDetail(false);
    await open();
    const rouleta = mockViewProps!.rouleta as { teams: ReactElement; teamCancelClosed: boolean; isCaptain: boolean };
    expect(rouleta.teamCancelClosed).toBe(false);
    expect(rouleta.isCaptain).toBe(true);
    await render(rouleta.teams);
    expect(screen.getByText('Teams')).toBeTruthy();
    expect(screen.getByText('1 of 4 teams')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('booking-la-rouleta-invites'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/la-rouleta-join', params: { bookingId: 'b1' } });
    await fireEvent.press(screen.getByTestId('booking-la-rouleta-find-players'));
    await waitFor(() => expect(mockCreatePost).toHaveBeenCalledWith('b1', 'ta'));
    expect(mockRouletaReload).toHaveBeenCalled();
  });

  it('confirmed: the whole-team cancel is closed', async () => {
    mockRouletaDetail = rouletaDetail(true);
    await open();
    expect((mockViewProps!.rouleta as { teamCancelClosed: boolean }).teamCancelClosed).toBe(true);
  });
});
