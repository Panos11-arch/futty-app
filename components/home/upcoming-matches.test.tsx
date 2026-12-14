import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { UpcomingMatches, UPCOMING_SHOWN } from '@/components/home/upcoming-matches';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette } from '@/constants/futty-theme';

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

  // Home polish (Panos, 11 December): Home shows one booking, so each case
  // is the first booking, a La Rouleta or not.
  it('a La Rouleta card shows "Games and table", which opens the La Rouleta page; the card still opens the booking', async () => {
    mockRouletaIds = ['b1'];
    await render(<UpcomingMatches refreshSignal={0} />);
    const rows = screen.getAllByTestId('next-game-la-rouleta-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Games and table');
    await fireEvent.press(rows[0]);
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/la-rouleta-games', params: { bookingId: 'b1' } });
    await fireEvent.press(screen.getByTestId('home-upcoming-b1'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } });
    expect(router.push).toHaveBeenCalledTimes(2);
  });

  it('a booking that is not a La Rouleta has no "Games and table"', async () => {
    mockRouletaIds = ['b2'];
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.queryByTestId('next-game-la-rouleta-row')).toBeNull();
  });
});

// Home polish (Panos, 11 December): one booking on Home; «See all» (My
// bookings) when there is more than one. The section in pitches (spec 15
// section 0.2.1): a calendar circle on the header, a pitches hairline.
describe('Home "Upcoming matches": one card (Home polish, 11 December)', () => {
  beforeEach(() => {
    mockVenues = { status: 'ready', venues: [venue] };
    jest.mocked(router.push).mockClear();
  });

  it('shows one', () => expect(UPCOMING_SHOWN).toBe(1));

  it('0 bookings: hidden, no See all', async () => {
    mockBookings = { status: 'ready', bookings: [] };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.queryByRole('button', { name: 'See all' })).toBeNull();
  });

  it('1 booking: its card, no See all', async () => {
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByTestId('home-upcoming-b1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all' })).toBeNull();
  });

  it('2 bookings: the first only, and See all opens My bookings', async () => {
    mockBookings = { status: 'ready', bookings: [booking('b1'), booking('b2', '2026-11-15')] };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByTestId('home-upcoming-b1')).toBeTruthy();
    expect(screen.queryByTestId('home-upcoming-b2')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
    expect(router.push).toHaveBeenCalledWith('/my-bookings');
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a pitches calendar circle on the header and a pitches hairline on the card', async (appearance, palette) => {
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    await render(withTheme(<UpcomingMatches refreshSignal={0} />, { appearance }));
    const hidden = { includeHiddenElements: true };
    expect(flatStyle(screen.getByTestId('section-header-icon', hidden)).backgroundColor).toBe(palette.featurePitchesSoft);
    expect(screen.getByTestId('icon-calendar', hidden)).toBeTruthy();
    expect(flatStyle(screen.getByTestId('home-upcoming-b1'))).toMatchObject({
      backgroundColor: palette.surface,
      borderColor: palette.featurePitchesLine,
    });
  });
});

// Retest 14 December (item 18): the city fact on Home is in the app's
// language, through cityLabel (lib/find-match.ts) as the venue screens do; a
// city Futty has no words for shows as sent. Greek at 100% and 200%, light
// and dark, never cut.
describe('Home "Upcoming matches": the city in the app language (retest 14 December)', () => {
  const { CASES, show, expectNotCut } = jest.requireActual<typeof import('../../tests/r4c/scale')>('../../tests/r4c/scale');
  const { i18n } = jest.requireActual<typeof import('@/lib/i18n')>('@/lib/i18n');
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('English: Nicosia', async () => {
    mockVenues = { status: 'ready', venues: [venue] };
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByTestId('next-game-facts')).toHaveTextContent(/Nicosia/);
  });

  it('a city with no words: shown as sent', async () => {
    await i18n.changeLanguage('el');
    mockVenues = { status: 'ready', venues: [{ ...venue, city: 'Kakopetria' }] };
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    await render(<UpcomingMatches refreshSignal={0} />);
    expect(screen.getByTestId('next-game-facts')).toHaveTextContent(/Kakopetria/);
  });

  it.each(CASES)('Greek, %s, %s: «Λευκωσία», not «Nicosia»', async (scheme, _label, slider, phoneScale) => {
    await i18n.changeLanguage('el');
    mockVenues = { status: 'ready', venues: [venue] };
    mockBookings = { status: 'ready', bookings: [booking('b1')] };
    await show(<UpcomingMatches refreshSignal={0} />, scheme, slider, phoneScale);
    const facts = screen.getByTestId('next-game-facts');
    expect(facts).toHaveTextContent(/Λευκωσία/);
    expect(facts).not.toHaveTextContent(/Nicosia/);
    expectNotCut('Λευκωσία');
  });
});
