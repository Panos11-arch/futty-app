// Bug hunt 15 Dec, bug 10: Profile "Recent games" > "All games" opens the
// player's whole history (every past game, newest first, the profile's own
// rows), not the log-your-score list. Same route (/previous-games, which
// keeps its branded header) with view=all.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import PreviousGamesScreen from '@/app/previous-games';
import { i18n } from '@/lib/i18n';
import type { ProfileRecentGame } from '@/lib/match/profile-summary-api';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    // The title the screen sets for itself.
    Stack: { Screen: ({ options }: { options?: { title?: string } }) => <Text testID="screen-title">{options?.title}</Text> },
    useLocalSearchParams: () => (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams ?? {},
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: ({ children }: { children: ReactNode }) => <View>{children}</View> };
});
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));

type History = {
  status: 'loading' | 'error' | 'ready';
  games: ProfileRecentGame[];
  loadingMore: boolean;
  hasMore: boolean;
};
let mockHistory: History;
const mockLoadMore = jest.fn();
const mockReload = jest.fn();
const mockHistoryUser = jest.fn();
jest.mock('@/lib/match/use-profile-summary', () => ({
  useMyProfileHistory: (userId: string | null) => {
    mockHistoryUser(userId);
    return { ...mockHistory, loadMore: mockLoadMore, reload: mockReload };
  },
}));

// The log-your-score list (the screen without view=all).
jest.mock('@/lib/use-my-bookings', () => ({
  useMyUnscoredBookings: () => ({ status: 'ready', bookings: [], reload: jest.fn() }),
}));
jest.mock('@/lib/match/use-match-result', () => ({
  useMatchLinks: () => ({ status: 'ready', links: {}, reload: jest.fn() }),
}));
jest.mock('@/lib/use-venues', () => ({
  useVenues: () => ({ status: 'ready', venues: [], cities: [], reload: jest.fn() }),
}));

const game = (n: number, over: Partial<ProfileRecentGame> = {}): ProfileRecentGame => ({
  match_id: `m${n}`,
  kickoff_at: `2026-11-${String(28 - n).padStart(2, '0')}T17:00:00Z`,
  venue_id: 'v1',
  venue_name: 'Nuevo Campo',
  format: '5-a-side',
  label: 'Bibs',
  opponent_label: `Rivals ${n}`,
  team_id: null,
  opponent_team_id: null,
  goals_for: 2,
  goals_against: 1,
  result: 'W',
  goals: 1,
  assists: 0,
  rating: 7.4,
  ...over,
});

const ready = (games: ProfileRecentGame[], over: Partial<History> = {}): History => ({
  status: 'ready',
  games,
  loadingMore: false,
  hasMore: false,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { view: 'all' };
  mockHistory = ready([]);
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});
afterAll(() => {
  delete (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams;
});

describe('All games (view=all)', () => {
  it('shows every game newest first with the profile rows, titled All games', async () => {
    mockHistory = ready([game(1), game(2), game(3), game(4)]);
    await render(<PreviousGamesScreen />);
    expect(mockHistoryUser).toHaveBeenCalledWith('me');
    expect(screen.getByTestId('screen-title').props.children).toBe('All games');
    expect(screen.getAllByTestId('profile-recent-row')).toHaveLength(4);
    expect(screen.getByText('Rivals 1')).toBeTruthy();
    expect(screen.getByText('Rivals 4')).toBeTruthy();
    // Not the log-your-score list.
    expect(screen.queryByText(/Nothing left to log/i)).toBeNull();
  });

  it('a row opens its match', async () => {
    mockHistory = ready([game(1)]);
    await render(<PreviousGamesScreen />);
    await fireEvent.press(screen.getByTestId('profile-recent-row'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/match/[id]', params: { id: 'm1' } });
  });

  it('scrolling to the end loads the next page, with a spinner while it loads', async () => {
    mockHistory = ready([game(1), game(2)], { hasMore: true, loadingMore: true });
    await render(<PreviousGamesScreen />);
    await fireEvent(screen.getByTestId('profile-history-list'), 'endReached');
    expect(mockLoadMore).toHaveBeenCalled();
    expect(screen.getByLabelText('Loading more')).toBeTruthy();
  });

  it('loading shows a skeleton', async () => {
    mockHistory = { status: 'loading', games: [], loadingMore: false, hasMore: true };
    await render(<PreviousGamesScreen />);
    expect(screen.getByTestId('profile-history-skeleton')).toBeTruthy();
  });

  it('an error offers Try again', async () => {
    mockHistory = { status: 'error', games: [], loadingMore: false, hasMore: true };
    await render(<PreviousGamesScreen />);
    expect(screen.getByText('Could not load your matches.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockReload).toHaveBeenCalled();
  });

  it('no games: says so', async () => {
    await render(<PreviousGamesScreen />);
    expect(screen.getByText('No matches logged yet.')).toBeTruthy();
  });

  it('in Greek: «Όλοι οι αγώνες», no English', async () => {
    await i18n.changeLanguage('el');
    mockHistory = ready([game(1)]);
    await render(<PreviousGamesScreen />);
    expect(screen.getByTestId('screen-title').props.children).toBe('Όλοι οι αγώνες');
    mockHistory = { status: 'error', games: [], loadingMore: false, hasMore: true };
    await render(<PreviousGamesScreen />);
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση των αγώνων σου.')).toBeTruthy();
  });
});

describe('Previous games (no view)', () => {
  it('is still the log-your-score list and reads no history', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = {};
    await render(<PreviousGamesScreen />);
    expect(screen.queryByTestId('profile-history-list')).toBeNull();
    expect(mockHistoryUser).not.toHaveBeenCalled();
  });
});
