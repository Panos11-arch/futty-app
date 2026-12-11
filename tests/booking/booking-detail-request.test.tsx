// N2: the booking screen (app/booking/[id].tsx) reads the booker's request
// for venue players, passes it to the view, sends only the booking id and the
// number he picked, and loads the booking again once the server has it. The
// 6-hour warning's request=1 opens the sheet. The view is a marker here: its
// own tests cover the pill and the sheet.
import { act, render, waitFor } from '@testing-library/react-native';

import BookingDetailScreen from '@/app/booking/[id]';

let mockViewProps: Record<string, unknown> | null = null;
let mockParams: Record<string, string> = { id: 'b1' };
let mockIsBooker = true;
const mockReload = jest.fn();
const mockFetch = jest.fn();
const mockRequest = jest.fn();
const mockCancel = jest.fn();

const state = {
  can_request: true,
  max_players: 3,
  request: null,
};

jest.mock('@stripe/stripe-react-native', () => ({
  useStripe: () => ({ handleNextAction: jest.fn(), initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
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
jest.mock('@/lib/booking-search', () => {
  // One detail object per test, so the effect runs once per load.
  const detail = (isBooker: boolean) => ({
    booking: { id: 'b1', status: 'confirmed', booking_day: '2026-12-05', start_time: '12:00', end_time: '13:00' },
    venue: { id: 'v1', name: 'Arena' },
    is_booker: isBooker,
    gipedo: true,
    v2: null,
  });
  const cache: Record<string, unknown> = {};
  return {
    useLoad: () => {
      const key = String(mockIsBooker);
      cache[key] ??= detail(mockIsBooker);
      return { state: { status: 'ready', data: cache[key] }, reload: mockReload };
    },
  };
});
jest.mock('@/lib/booking-detail', () => ({
  ...jest.requireActual('@/lib/booking-detail'),
  syncDetailInCalendar: () => Promise.resolve(),
  fetchCancellationOutcome: () => Promise.resolve(null),
  describeOutcome: () => undefined,
}));
jest.mock('@/lib/booking-player-request', () => ({
  fetchPlayerRequest: (...a: unknown[]) => mockFetch(...a),
  requestVenuePlayer: (...a: unknown[]) => mockRequest(...a),
  cancelVenuePlayerRequest: (...a: unknown[]) => mockCancel(...a),
}));
jest.mock('@/lib/calendar', () => ({ isBookingInCalendar: () => false, removeBookingFromCalendar: jest.fn() }));
jest.mock('@/lib/use-invite-many', () => ({ useInviteMany: () => ({}) }));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
// The screen reads the signed-in player (a La Rouleta's captain, 11 December).
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-weather', () => ({ useGameWeather: () => ({ weather: null, loading: false }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

beforeEach(() => {
  mockViewProps = null;
  mockParams = { id: 'b1' };
  mockIsBooker = true;
  mockReload.mockReset();
  mockFetch.mockReset().mockResolvedValue(state);
  mockRequest.mockReset().mockResolvedValue(null);
  mockCancel.mockReset().mockResolvedValue(null);
});

async function open() {
  await render(<BookingDetailScreen />);
  await waitFor(() => expect(mockViewProps?.playerRequest).toEqual(state));
}

describe('Booking: request a player (N2)', () => {
  it('reads the booker’s request and passes it on', async () => {
    await open();
    expect(mockFetch).toHaveBeenCalledWith('b1');
    expect(mockViewProps!.openRequestSheet).toBe(false);
  });

  it('a player who isn’t the booker: nothing read, nothing shown', async () => {
    mockIsBooker = false;
    await render(<BookingDetailScreen />);
    await waitFor(() => expect(mockViewProps).not.toBeNull());
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockViewProps!.playerRequest).toBeNull();
  });

  it('request=1 (the 6-hour warning) asks the view to open the sheet', async () => {
    mockParams = { id: 'b1', request: '1' };
    await open();
    expect(mockViewProps!.openRequestSheet).toBe(true);
  });

  it('asking sends the booking id and the number, then reloads', async () => {
    await open();
    let result: string | null = 'x';
    await act(async () => {
      result = await (mockViewProps!.onRequestPlayer as (n: number) => Promise<string | null>)(2);
    });
    expect(mockRequest).toHaveBeenCalledWith('b1', 2);
    expect(result).toBeNull();
    expect(mockReload).toHaveBeenCalled();
  });

  it('a refusal comes back as words, with no reload', async () => {
    mockRequest.mockResolvedValue('Every spot is taken.');
    await open();
    let result: string | null = null;
    await act(async () => {
      result = await (mockViewProps!.onRequestPlayer as (n: number) => Promise<string | null>)(1);
    });
    expect(result).toBe('Every spot is taken.');
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('cancelling sends the request id, then reloads', async () => {
    await open();
    await act(async () => {
      await (mockViewProps!.onCancelPlayerRequest as (id: string) => Promise<string | null>)('r1');
    });
    expect(mockCancel).toHaveBeenCalledWith('r1');
    expect(mockReload).toHaveBeenCalled();
  });
});
