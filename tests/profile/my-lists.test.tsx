// S8 follow-up (Panos, 26 November): the full lists behind Profile's
// "People you play with most" and "Played venues" rows. The server leaves out
// blocked players and adult/minor pairs and sends a minor's first name only,
// so the screen shows the names it gets.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import MyTeammatesScreen from '@/app/my-teammates';
import MyVenuesScreen from '@/app/my-venues';
import { sortVenues } from '@/components/match/venues-list';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import { openedProfiles } from '../profile-sheet-mock';
import { CASES, expectLastCardClear, expectNotCut, expectNoSidewaysScroll, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
// S22: who the profile sheet was opened for.
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());

let mockTeammates: Record<string, unknown>;
let mockVenues: Record<string, unknown>;
let mockTeammatesLimit: number | undefined;
let mockVenuesArgs: unknown[] = [];
const mockTeammatesReload = jest.fn();
const mockVenuesReload = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    Stack: { Screen: ({ options }: { options?: { title?: string } }) => ((globalThis as { mockTitle?: string }).mockTitle = options?.title, null) },
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/match/use-profile-matches', () => ({
  useMyTeammates: (limit: number) => {
    mockTeammatesLimit = limit;
    return { ...mockTeammates, reload: mockTeammatesReload };
  },
}));
jest.mock('@/lib/match/use-profile-summary', () => ({
  useMyVenues: (...args: unknown[]) => {
    mockVenuesArgs = args;
    return { ...mockVenues, reload: mockVenuesReload };
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockTeammates = {
    status: 'ready',
    teammates: [
      { teammate_profile_id: 'p1', name: 'Nikos Mate', matches_together: 12, last_played_at: null, kit: null },
      { teammate_profile_id: 'p2', name: 'Maria', matches_together: 1, last_played_at: null, kit: null },
    ],
  };
  mockVenues = {
    status: 'ready',
    venues: [
      { venue_id: 'v1', name: 'Kamares Sports Centre', city: 'Larnaca', games: 9, last_played_at: null },
      { venue_id: 'v2', name: 'Nuevo Campo', city: null, games: 1, last_played_at: null },
    ],
  };
});

describe('People you play with most', () => {
  it('lists up to 20, most games first, with the server’s names; reloads on focus', async () => {
    await render(<MyTeammatesScreen />);
    expect(screen.getByTestId('teammates-screen')).toBeTruthy();
    expect(mockTeammatesLimit).toBe(20);
    expect(mockTeammatesReload).toHaveBeenCalled();
    expect(screen.getAllByTestId('teammate-row').map((r) => r.props.accessibilityLabel ?? '')).toHaveLength(2);
    expect(screen.getByText('Nikos Mate')).toBeTruthy();
    expect(screen.getByText('12 games together')).toBeTruthy();
    // A minor: first name only, as the server sent it.
    expect(screen.getByText('Maria')).toBeTruthy();
  });

  it('a player opens their profile', async () => {
    await render(<MyTeammatesScreen />);
    await fireEvent.press(screen.getAllByTestId('teammate-row')[0]);
    // S22: from a list, the player opens as the profile sheet.
    expect(openedProfiles.at(-1)).toEqual({ profileId: 'p1' });
    expect(router.push).not.toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p1' } });
  });

  it('loading, error with Try again, and empty', async () => {
    mockTeammates = { status: 'loading' };
    const view = await render(<MyTeammatesScreen />);
    expect(screen.getByTestId('teammates-skeleton')).toBeTruthy();
    mockTeammates = { status: 'error', message: 'offline' };
    await view.rerender(<MyTeammatesScreen />);
    mockTeammatesReload.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockTeammatesReload).toHaveBeenCalledTimes(1);
    mockTeammates = { status: 'ready', teammates: [] };
    await view.rerender(<MyTeammatesScreen />);
    expect(screen.getByText('Play a confirmed match to see teammates')).toBeTruthy();
  });
});

// Panos, 1 December: "Your venues" is now "Played venues", with Recent (the
// default), Most played and Least played. Every venue the server has (up to
// its 50), so each order covers them all.
describe('Played venues', () => {
  beforeEach(() => {
    mockVenues = {
      status: 'ready',
      venues: [
        // The server's order: most games first.
        { venue_id: 'v1', name: 'Kamares Sports Centre', city: 'Larnaca', games: 9, last_played_at: '2026-11-14T17:00:00Z' },
        { venue_id: 'v2', name: 'Nuevo Campo', city: null, games: 1, last_played_at: '2026-11-28T17:00:00Z' },
        { venue_id: 'v3', name: 'Germasogeia 5s', city: 'Limassol', games: 4, last_played_at: '2026-11-21T17:00:00Z' },
      ],
    };
  });
  const order = () => screen.getAllByTestId(/^my-venue-row-/).map((r) => r.props.testID.replace('my-venue-row-', ''));

  it('is called Played venues and reads all your venues; reloads on focus', async () => {
    await render(<MyVenuesScreen />);
    expect(screen.getByTestId('venues-screen')).toBeTruthy();
    expect((globalThis as { mockTitle?: string }).mockTitle).toBe('Played venues');
    expect(mockVenuesArgs).toEqual(['me', 50]);
    expect(mockVenuesReload).toHaveBeenCalled();
  });

  it('Recent by default: last played first', async () => {
    await render(<MyVenuesScreen />);
    expect(screen.getByTestId('venues-sort-recent')).toBeSelected();
    expect(order()).toEqual(['v2', 'v3', 'v1']);
  });

  it('Most played and Least played', async () => {
    await render(<MyVenuesScreen />);
    await fireEvent.press(screen.getByTestId('venues-sort-most'));
    expect(screen.getByTestId('venues-sort-most')).toBeSelected();
    expect(order()).toEqual(['v1', 'v3', 'v2']);
    await fireEvent.press(screen.getByTestId('venues-sort-least'));
    expect(order()).toEqual(['v2', 'v3', 'v1']);
    await fireEvent.press(screen.getByTestId('venues-sort-recent'));
    expect(order()).toEqual(['v2', 'v3', 'v1']);
  });

  it('each row: the name, the city, the games there and the last-played day', async () => {
    await render(<MyVenuesScreen />);
    const row = screen.getByTestId('my-venue-row-v1');
    expect(row).toHaveTextContent(/Kamares Sports Centre/);
    expect(screen.getByText('Larnaca · 9 games · Sat 14 Nov')).toBeTruthy();
    // No city: the games and the day only.
    expect(screen.getByText('1 game · Sat 28 Nov')).toBeTruthy();
  });

  it('a venue opens its venue page', async () => {
    await render(<MyVenuesScreen />);
    await fireEvent.press(screen.getByTestId('my-venue-row-v1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/venue/[id]', params: { id: 'v1' } });
  });

  it('loading, error with Try again, and empty (no sort control without venues)', async () => {
    mockVenues = { status: 'loading' };
    const view = await render(<MyVenuesScreen />);
    expect(screen.getByTestId('venues-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('venues-sort-recent')).toBeNull();
    mockVenues = { status: 'error', message: 'offline' };
    await view.rerender(<MyVenuesScreen />);
    expect(screen.getByText('Couldn’t load your venues.')).toBeTruthy();
    mockVenuesReload.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockVenuesReload).toHaveBeenCalledTimes(1);
    mockVenues = { status: 'ready', venues: [] };
    await view.rerender(<MyVenuesScreen />);
    expect(screen.getByText('Play a confirmed match to see your venues')).toBeTruthy();
    expect(screen.queryByTestId('venues-sort-recent')).toBeNull();
  });
});

describe('sortVenues', () => {
  const v = (id: string, games: number, last: string | null, name = id) => ({ venue_id: id, name, city: null, games, last_played_at: last });

  it('Recent: last played first; no date last; ties by games, then name', () => {
    const list = [v('a', 1, null), v('b', 2, '2026-11-01T10:00:00Z'), v('c', 5, '2026-11-01T10:00:00Z'), v('d', 1, '2026-11-20T10:00:00Z')];
    expect(sortVenues(list, 'recent').map((x) => x.venue_id)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('Most played: most games first; ties by the latest game, then name', () => {
    const list = [v('a', 3, '2026-11-01T10:00:00Z'), v('b', 3, '2026-11-09T10:00:00Z'), v('c', 7, null), v('e', 1, null, 'E'), v('d', 1, null, 'D')];
    expect(sortVenues(list, 'most').map((x) => x.venue_id)).toEqual(['c', 'b', 'a', 'd', 'e']);
  });

  it('Least played: fewest games first; ties by the latest game, then name', () => {
    const list = [v('a', 3, '2026-11-01T10:00:00Z'), v('b', 3, '2026-11-09T10:00:00Z'), v('c', 7, null), v('d', 1, null)];
    expect(sortVenues(list, 'least').map((x) => x.venue_id)).toEqual(['d', 'b', 'a', 'c']);
  });

  it('never changes the list it gets; empty stays empty', () => {
    const list = [v('a', 1, null), v('b', 2, null)];
    sortVenues(list, 'most');
    expect(list.map((x) => x.venue_id)).toEqual(['a', 'b']);
    expect(sortVenues([], 'recent')).toEqual([]);
  });
});

// R4c part B: Teammates in light and dark, 100% and 200% (slider and phone).
describe('Teammates at every text size (R4c)', () => {
  it.each(CASES)('%s, %s: pill rows with a circle in front, nothing cut', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(<MyTeammatesScreen />, scheme, slider, phone);
    const [row] = screen.getAllByTestId('teammate-row');
    expect(flatStyle(row)).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.surface });
    expect(row.props.accessibilityLabel).toBe('Nikos Mate');
    expectNotCut('Nikos Mate');
    expectLastCardClear();
    expectNoSidewaysScroll();
  });
});
