import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { UpcomingMatches, UPCOMING_SHOWN } from '@/components/home/upcoming-matches';

let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    useFocusEffect: (effect: () => void) =>
      useEffect(() => {
        mockFocus = effect;
        effect();
      }, [effect]),
  };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

type HookState = { status: string; [key: string]: unknown };
let mockBookings: HookState = { status: 'loading' };
let mockVenues: HookState = { status: 'loading' };
const mockReloadBookings = jest.fn();
const mockReloadVenues = jest.fn();
jest.mock('@/lib/use-my-bookings', () => ({ useMyBookings: () => ({ ...mockBookings, reload: mockReloadBookings }) }));
jest.mock('@/lib/use-venues', () => ({ useVenues: () => ({ ...mockVenues, cities: [], reload: mockReloadVenues }) }));
let mockProfile: HookState = { status: 'loading' };
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ ...mockProfile, reload: jest.fn() }) }));
// P4b-HOME: which bookings are a confirmed La Rouleta (none unless a test says).
let mockRouletaIds: string[] = [];
jest.mock('@/lib/match/use-match-la-rouleta', () => ({
  useBookingLaRouletaConfirmed: (id: string) => mockRouletaIds.includes(id),
}));
const mockCard = jest.fn();
jest.mock('@/components/booking/next-game-card', () => {
  const actual = jest.requireActual<typeof import('@/components/booking/next-game-card')>('@/components/booking/next-game-card');
  return {
    ...actual,
    NextBookingCard: (props: Parameters<typeof actual.NextBookingCard>[0]) => {
      mockCard(props);
      return actual.NextBookingCard(props);
    },
  };
});

const booking = (id: string, day = '2026-11-14') => ({
  id,
  venue_id: 'v1',
  booking_day: day,
  start_time: '19:00:00',
  end_time: '20:00:00',
  pitches: 1,
  capacity: 10,
  format: '5-a-side',
});
const venue = { id: 'v1', name: 'Nuevo Campo', city: 'Nicosia', is_live: true };

describe('Home "Upcoming matches" (image 01)', () => {
  const originalTz = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'America/New_York';
  });
  afterAll(() => {
    process.env.TZ = originalTz;
  });
  beforeEach(() => {
    mockVenues = { status: 'ready', venues: [venue] };
    mockReloadBookings.mockClear();
    mockReloadVenues.mockClear();
    jest.mocked(router.push).mockClear();
  });

  it('loading: a skeleton, no heading yet', async () => {
    mockBookings = { status: 'loading' };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByTestId('next-game-skeleton')).toBeTruthy();
    expect(screen.queryByText('Upcoming matches')).toBeNull();
  });

  it('nothing booked: hidden, no empty card', async () => {
    mockBookings = { status: 'ready', bookings: [] };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('an error: one line with Try again, which reloads', async () => {
    mockBookings = { status: 'error', message: 'offline' };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByText('Could not load your bookings.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReloadBookings).toHaveBeenCalledTimes(1);
  });

  it('a booking: venue and Cyprus time; tapping opens the booking', async () => {
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByText('Upcoming matches')).toBeTruthy();
    const card = screen.getByTestId('home-upcoming-b1');
    expect(card).toHaveTextContent(/Nuevo Campo/);
    expect(card).toHaveTextContent(/Sat 14 Nov · 19:00–20:00/);
    // No photo block on Home (image 01; Dimitris, 26 November).
    expect(screen.queryByTestId('next-game-photo-placeholder')).toBeNull();
    expect(screen.queryByLabelText(/^Photo of /)).toBeNull();
    await fireEvent.press(card);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });

  it('before venues load, the card still shows with a stand-in name', async () => {
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    mockVenues = { status: 'loading' };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByTestId('home-upcoming-b1')).toHaveTextContent(/Booked venue/);
  });

  it(`shows at most ${UPCOMING_SHOWN}; See all opens My bookings`, async () => {
    const days = ['2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17'];
    mockBookings = { status: 'ready', bookings: days.map((d, i) => booking(`b${i + 1}`, d)) };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByTestId(`home-upcoming-b${UPCOMING_SHOWN}`)).toBeTruthy();
    expect(screen.queryByTestId(`home-upcoming-b${UPCOMING_SHOWN + 1}`)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
    expect(router.push).toHaveBeenCalledWith('/my-bookings');
  });

  it('no See all when every booking shows', async () => {
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.queryByRole('button', { name: 'See all' })).toBeNull();
  });

  it('reloads on return to Home (e.g. after a cancel) and on pull to refresh, not on first load', async () => {
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(mockReloadBookings).not.toHaveBeenCalled();
    await act(async () => mockFocus!());
    expect(mockReloadBookings).toHaveBeenCalledTimes(1);
    await screen.rerender(<UpcomingMatches refreshSignal={1} />);
    expect(mockReloadBookings).toHaveBeenCalledTimes(2);
    expect(mockReloadVenues).toHaveBeenCalledTimes(1);
  });
});

describe('Home "Upcoming matches": my own avatar (community polish)', () => {
  beforeEach(() => {
    mockVenues = { status: 'ready', venues: [venue] };
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    mockCard.mockClear();
  });

  it('passes my name and avatar look to the card, not a "Y"', async () => {
    mockProfile = {
      status: 'ready',
      profile: {
        full_name: 'Panos P',
        avatar_style: 'kit',
        avatar_kit_colour: 'kitGreen',
        avatar_number: 9,
        avatar_illustration: null,
        avatar_player: null,
      },
    };
    await render(<UpcomingMatches refreshSignal={0} />);
    const me = mockCard.mock.calls.at(-1)?.[0].me;
    expect(me.name).toBe('Panos P');
    expect(me.kit).toEqual({ colour: 'kitGreen', number: 9 });
  });

  it('while the profile loads, the card still shows (no look yet)', async () => {
    mockProfile = { status: 'loading' };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByTestId('home-upcoming-b1')).toBeTruthy();
    expect(mockCard.mock.calls.at(-1)?.[0].me).toBeNull();
  });
});

describe('Home "Upcoming matches": a confirmed La Rouleta (P4b-HOME)', () => {
  beforeEach(() => {
    mockVenues = { status: 'ready', venues: [venue] };
    mockBookings = { status: 'ready', bookings: [booking('b1'), booking('b2', '2026-11-15')] };
    jest.mocked(router.push).mockClear();
  });
  afterEach(() => {
    mockRouletaIds = [];
  });

  it('only its card shows "Games and table", which opens the La Rouleta page; the card still opens the booking', async () => {
    mockRouletaIds = ['b2'];
    await render(<UpcomingMatches refreshSignal={0} />);
    const rows = screen.getAllByTestId('next-game-la-rouleta-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Games and table');
    await fireEvent.press(rows[0]);
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/la-rouleta-games', params: { bookingId: 'b2' } });
    await fireEvent.press(screen.getByTestId('home-upcoming-b2'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/booking/[id]', params: { id: 'b2' } });
    expect(router.push).toHaveBeenCalledTimes(2);
  });
});
