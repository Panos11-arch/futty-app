// G5: the full Futty Games leaderboard.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import GamesLeaderboardScreen from '@/app/games/leaderboard';
import type { GameSummary } from '@/lib/games';
import * as lb from '@/lib/games-leaderboard';
import { haptic } from '@/lib/haptics';
import { openedProfiles } from '../profile-sheet-mock';
// S22: who the profile sheet was opened for.
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: { Screen: () => null },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/games-leaderboard', () => ({
  ...jest.requireActual('@/lib/games-leaderboard'),
  fetchLeaderboard: jest.fn(),
  fetchLeaderboardScopes: jest.fn(),
}));

const game = (id: string, title: string): GameSummary => ({
  id,
  title,
  subtitle: '',
  available: true,
  status: 'play',
  livesLeft: 3,
});
let mockHub: Record<string, unknown>;
jest.mock('@/lib/use-games', () => ({ useGamesHub: () => ({ ...mockHub, reload: jest.fn() }) }));

const m = lb as jest.Mocked<typeof lb>;
const params = useLocalSearchParams as jest.Mock;

const row = (n: number, over: Partial<lb.LeaderboardRow> = {}): lb.LeaderboardRow => ({
  rank: n,
  profileId: `p${n}`,
  name: `Player ${n}`,
  username: null,
  avatarStyle: null,
  avatarKitColour: null,
  avatarNumber: null,
  avatarIllustration: null,
  streak: 2,
  points: 1000,
  isMe: n === 1,
  canOpen: n !== 1,
  ...over,
});

const board = (rows: lb.LeaderboardRow[]): lb.Leaderboard => ({
  gameId: null,
  period: 'day',
  scope: 'friends',
  from: '2026-12-10',
  to: '2026-12-10',
  rows,
});

beforeEach(() => {
  jest.clearAllMocks();
  params.mockReturnValue({});
  mockHub = {
    status: 'ready',
    today: { games: [game('guess_player', 'Guess the player'), game('quiz', 'Quiz'), { ...game('chess', 'Chess') }] },
    yesterday: [],
  };
  m.fetchLeaderboardScopes.mockResolvedValue({ data: { teams: [{ id: 't1', name: 'Team One' }], city: 'Limassol' }, error: null });
  m.fetchLeaderboard.mockResolvedValue({ data: board([row(1), row(2, { rank: 1 }), row(3, { rank: 3, points: 750 })]), error: null });
});

const ready = () => waitFor(() => expect(screen.getAllByTestId('leaderboard-row').length).toBeGreaterThan(0));

describe('Leaderboard screen', () => {
  it('skeletons while loading', async () => {
    m.fetchLeaderboard.mockReturnValue(new Promise(() => {}));
    await render(<GamesLeaderboardScreen />);
    expect(screen.getByTestId('leaderboard-skeleton')).toBeTruthy();
    expect(screen.getByText('Leaderboard')).toBeTruthy();
  });

  it('all games, today, Friends by default; rows with shared places', async () => {
    await render(<GamesLeaderboardScreen />);
    await ready();
    expect(m.fetchLeaderboard).toHaveBeenCalledWith({ gameId: null, period: 'day', scope: { kind: 'friends' } });
    expect(screen.getAllByTestId('leaderboard-row')).toHaveLength(3);
    expect(screen.getByLabelText('1, Player 1 (you), 1,000 points, streak 2 days')).toBeTruthy();
    expect(screen.getByLabelText('1, Player 2, 1,000 points, streak 2 days')).toBeTruthy();
    expect(screen.getByLabelText('3, Player 3, 750 points, streak 2 days')).toBeTruthy();
  });

  it('game chips: All games, then each game you can play; a chip loads that game', async () => {
    await render(<GamesLeaderboardScreen />);
    await ready();
    expect(screen.getByTestId('leaderboard-game-all')).toBeTruthy();
    expect(screen.getByTestId('leaderboard-game-guess_player')).toBeTruthy();
    expect(screen.getByTestId('leaderboard-game-quiz')).toBeTruthy();
    expect(screen.queryByTestId('leaderboard-game-chess')).toBeNull();
    await fireEvent.press(screen.getByTestId('leaderboard-game-quiz'));
    expect(haptic.tap).toHaveBeenCalled();
    await waitFor(() =>
      expect(m.fetchLeaderboard).toHaveBeenLastCalledWith({ gameId: 'quiz', period: 'day', scope: { kind: 'friends' } }),
    );
    await fireEvent.press(screen.getByTestId('leaderboard-game-all'));
    await waitFor(() =>
      expect(m.fetchLeaderboard).toHaveBeenLastCalledWith({ gameId: null, period: 'day', scope: { kind: 'friends' } }),
    );
  });

  it('This week', async () => {
    await render(<GamesLeaderboardScreen />);
    await ready();
    await fireEvent.press(screen.getByTestId('leaderboard-period-week'));
    await waitFor(() =>
      expect(m.fetchLeaderboard).toHaveBeenLastCalledWith({ gameId: null, period: 'week', scope: { kind: 'friends' } }),
    );
    expect(screen.getByText('This week')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
  });

  it('the scope picker: your city', async () => {
    await render(<GamesLeaderboardScreen />);
    await ready();
    await fireEvent.press(screen.getByTestId('leaderboard-scope'));
    await fireEvent.press(screen.getByTestId('leaderboard-scope-city'));
    await waitFor(() =>
      expect(m.fetchLeaderboard).toHaveBeenLastCalledWith({
        gameId: null,
        period: 'day',
        scope: { kind: 'city', name: 'Limassol' },
      }),
    );
  });

  it('opens on the game, period and team from the route (a friend beat your score; See all)', async () => {
    params.mockReturnValue({ game: 'quiz', period: 'week', scope: 'team', team: 't1' });
    await render(<GamesLeaderboardScreen />);
    await waitFor(() =>
      expect(m.fetchLeaderboard).toHaveBeenLastCalledWith({
        gameId: 'quiz',
        period: 'week',
        scope: { kind: 'team', teamId: 't1', name: 'Team One' },
      }),
    );
    expect(screen.getByLabelText('Leaderboard: Team One')).toBeTruthy();
  });

  it('a team you left: Friends', async () => {
    params.mockReturnValue({ game: 'all', period: 'day', scope: 'team', team: 'gone' });
    await render(<GamesLeaderboardScreen />);
    await ready();
    expect(screen.getByLabelText('Leaderboard: Friends')).toBeTruthy();
  });

  it('a row opens the player; yours does not', async () => {
    await render(<GamesLeaderboardScreen />);
    await ready();
    const rows = screen.getAllByTestId('leaderboard-row');
    await fireEvent.press(rows[0]);
    expect(router.push).not.toHaveBeenCalled();
    await fireEvent.press(rows[1]);
    // S22: from a list, the player opens as the profile sheet.
    expect(openedProfiles.at(-1)).toEqual({ profileId: 'p2' });
    expect(router.push).not.toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p2' } });
  });

  it('empty: one line and one button to play', async () => {
    m.fetchLeaderboard.mockResolvedValue({ data: board([]), error: null });
    await render(<GamesLeaderboardScreen />);
    await waitFor(() => expect(screen.getByText('No scores yet')).toBeTruthy());
    await fireEvent.press(screen.getByText('Play now'));
    expect(router.replace).toHaveBeenCalledWith('/games');
  });

  it('error: one line and Try again', async () => {
    m.fetchLeaderboard.mockResolvedValueOnce({ data: null, error: 'You left that team. Pick another.' });
    await render(<GamesLeaderboardScreen />);
    await waitFor(() => expect(screen.getByText('You left that team. Pick another.')).toBeTruthy());
    await fireEvent.press(screen.getByText('Try again'));
    await ready();
  });

  it('pull to refresh', async () => {
    await render(<GamesLeaderboardScreen />);
    await ready();
    const list = screen.getByTestId('leaderboard-list');
    await act(async () => {
      await list.props.refreshControl.props.onRefresh();
    });
    expect(m.fetchLeaderboard).toHaveBeenCalledTimes(2);
  });

  it('Back', async () => {
    await render(<GamesLeaderboardScreen />);
    await fireEvent.press(screen.getByTestId('leaderboard-back'));
    expect(router.back).toHaveBeenCalled();
    (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
    await fireEvent.press(screen.getByTestId('leaderboard-back'));
    expect(router.replace).toHaveBeenCalledWith('/games');
  });
});

describe('Leaderboard: selected is filled', () => {
  it('the chip, the period and the scope', async () => {
    await render(<GamesLeaderboardScreen />);
    await ready();
    const on = (id: string) => screen.getByTestId(id).props.accessibilityState.selected;
    expect(screen.getByTestId('leaderboard-game-all-check')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('leaderboard-game-quiz'));
    expect(on('leaderboard-game-quiz')).toBe(true);
    expect(on('leaderboard-game-all')).toBe(false);
    expect(on('leaderboard-period-day')).toBe(true);
    await fireEvent.press(screen.getByTestId('leaderboard-scope'));
    expect(on('leaderboard-scope-friends')).toBe(true);
    expect(on('leaderboard-scope-futty')).toBe(false);
  });
});

it('the title never shrinks, and a longer scope is on its own row', async () => {
  await render(<GamesLeaderboardScreen />);
  await ready();
  const title = screen.getByTestId('leaderboard-title');
  expect(title.props.adjustsFontSizeToFit).toBeUndefined();
  expect(title.props.numberOfLines).toBe(2);
  expect(title.parent!.props.testID).toBe('leaderboard-hero');
});
