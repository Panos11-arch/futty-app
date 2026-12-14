// P3b: the venue page screen (app/venue/[id].tsx) and the menu. A player
// with a booking at the venue today gets the Book tab's "Food and drinks for
// your game" card, and Menu opens the menu to order from for that game.
// Anyone else gets no card, and Menu opens the menu read-only (Panos, 10
// December), or no Menu at all when the venue has no menu.
import { act, render } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import VenueScreen from '@/app/venue/[id]';
import type { VenuePageViewProps } from '@/components/venue/venue-page-view';

const mockPush = jest.fn();
let mockView: VenuePageViewProps | null = null;
let mockUser: { id: string } | null = { id: 'me' };
let mockMenu: { id: string }[] = [{ id: 'water' }];
const mockTodayGames = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn() },
  useLocalSearchParams: () => ({ id: 'v1' }),
  Stack: { Screen: () => null },
  // Runs on mount, as the screen comes into view.
  useFocusEffect: (cb: () => void) => jest.requireActual<typeof import('react')>('react').useEffect(() => cb(), [cb]),
}));
jest.mock('@stripe/stripe-react-native', () => ({ usePaymentSheet: () => ({ initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }) }));
jest.mock('@/components/venue/venue-page-view', () => ({
  VenuePageView: (p: VenuePageViewProps) => ((mockView = p), null),
}));
jest.mock('@/components/booking/checkout-view', () => ({ CheckoutView: () => null, dayTimeLabel: () => '' }));
jest.mock('@/components/ui', () => ({ ...jest.requireActual('@/components/ui'), Sheet: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/components/venue/weather-strip', () => ({ WeatherStrip: () => null }));
jest.mock('@/lib/use-venue-page', () => ({
  useVenuePage: () => ({
    state: {
      status: 'ready',
      data: { venue: { id: 'v1', name: 'Demo Arena', allows_6v6_on_5s: false }, menu: mockMenu },
      photoUrls: {},
    },
    reload: jest.fn(),
  }),
}));
jest.mock('@/lib/use-venue-slots', () => ({
  useVenueFormats: () => ({ status: 'ready', formats: ['5-a-side'], pitchCount: 1 }),
  useVenueSlots: () => ({ state: { status: 'idle' }, reload: jest.fn() }),
}));
jest.mock('@/lib/booking-search', () => ({
  ...jest.requireActual('@/lib/booking-search'),
  fetchSearchOptions: jest.fn(),
  useLoad: () => ({ state: { status: 'loading' }, reload: jest.fn() }),
}));
jest.mock('@/lib/use-slot-checkout', () => ({
  useSlotCheckout: () => ({ quote: { status: 'loading' }, pitches: { status: 'loading' }, retry: jest.fn(), pay: jest.fn(), paying: false, error: null, errorLink: null, bookingHeld: false }),
}));
jest.mock('@/lib/venue-highlights', () => ({ fetchVenueHighlights: jest.fn(() => new Promise(() => undefined)) }));
jest.mock('@/lib/venue-reviews', () => ({ fetchVenueReviews: jest.fn(() => new Promise(() => undefined)), reportReview: jest.fn(), REVIEWS_ON_HOME: 3 }));
jest.mock('@/lib/use-owed', () => ({ useDebtBlock: () => ({ message: null, blocked: false }), useReloadOnReturn: () => undefined }));
jest.mock('@/lib/use-weather', () => ({ useGameWeather: () => ({ weather: null, loading: false }) }));
jest.mock('@/lib/use-rules', () => ({ useRules: () => undefined }));
jest.mock('@/lib/credit-purchase', () => ({
  useCreditOptions: () => ({ state: { status: 'loading' }, reload: jest.fn() }),
  venueCreditRow: () => null,
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/venue-location', () => ({
  ...jest.requireActual('@/lib/venue-location'),
  useVenueCoordinates: () => null,
}));
jest.mock('@/lib/venue-orders', () => ({
  fetchTodayGamesHere: (...a: unknown[]) => mockTodayGames(...a),
}));

type CardProps = { games: { bookingId: string; start: string }[]; onMenu: (bookingId: string) => void };
const card = () => (mockView!.book.orderCard as ReactElement<CardProps>).props;

beforeEach(() => {
  jest.clearAllMocks();
  mockView = null;
  mockUser = { id: 'me' };
  mockMenu = [{ id: 'water' }];
});

describe('the venue page and the menu', () => {
  it('a player with a booking here today: the card, and Menu orders for that game', async () => {
    mockTodayGames.mockResolvedValue([{ bookingId: 'b1', start: '18:00' }]);
    await render(<VenueScreen />);
    await act(async () => {});
    expect(mockTodayGames).toHaveBeenCalledWith('me', 'v1', expect.any(Date));
    expect(card().games).toEqual([{ bookingId: 'b1', start: '18:00' }]);
    mockView!.onMenu!();
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/venue/menu', params: { venueId: 'v1', bookingId: 'b1' } });
    card().onMenu('b1');
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/venue/menu', params: { venueId: 'v1', bookingId: 'b1' } });
  });

  it('a player without a booking here today: no card; Menu opens the menu to look at', async () => {
    mockTodayGames.mockResolvedValue([]);
    await render(<VenueScreen />);
    await act(async () => {});
    expect(card().games).toEqual([]);
    mockView!.onMenu!();
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/venue/menu', params: { venueId: 'v1' } });
  });

  it('signed out: nothing asked, no card', async () => {
    mockUser = null;
    await render(<VenueScreen />);
    await act(async () => {});
    expect(mockTodayGames).not.toHaveBeenCalled();
    expect(card().games).toEqual([]);
  });

  it('a venue with no menu and no game here today: no Menu', async () => {
    mockMenu = [];
    mockTodayGames.mockResolvedValue([]);
    await render(<VenueScreen />);
    await act(async () => {});
    expect(mockView!.onMenu).toBeUndefined();
  });
});
