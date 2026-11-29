// G5: "Today's leaderboard" on the Futty Games hub (image 21).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { LeaderboardCard } from '@/components/games/leaderboard-card';
import * as lb from '@/lib/games-leaderboard';
import { haptic } from '@/lib/haptics';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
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

const m = lb as jest.Mocked<typeof lb>;

const row = (n: number, over: Partial<lb.LeaderboardRow> = {}): lb.LeaderboardRow => ({
  rank: n,
  profileId: `p${n}`,
  name: `Player ${n}`,
  username: `player${n}`,
  avatarStyle: null,
  avatarKitColour: null,
  avatarNumber: null,
  avatarIllustration: null,
  streak: 0,
  points: 3000 - n * 100,
  isMe: false,
  canOpen: true,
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
  m.fetchLeaderboardScopes.mockResolvedValue({ data: { teams: [{ id: 't1', name: 'Team One' }], city: 'Limassol' }, error: null });
  m.fetchLeaderboard.mockResolvedValue({ data: board([row(1), row(2, { isMe: true, streak: 6 }), row(3)]), error: null });
});

describe("Today's leaderboard", () => {
  it('shows skeletons while loading', async () => {
    m.fetchLeaderboard.mockReturnValue(new Promise(() => {}));
    await render(<LeaderboardCard />);
    expect(screen.getByTestId('games-leaderboard-skeleton')).toBeTruthy();
    expect(screen.getByText("Today's leaderboard")).toBeTruthy();
  });

  it('all games, today, Friends first', async () => {
    await render(<LeaderboardCard />);
    await waitFor(() => expect(screen.getAllByTestId('games-leaderboard-row')).toHaveLength(3));
    expect(m.fetchLeaderboard).toHaveBeenCalledWith({ gameId: null, period: 'day', scope: { kind: 'friends' } });
    expect(screen.getByLabelText('Leaderboard: Friends')).toBeTruthy();
  });

  it('the top three with places, names, "(you)", streak and points', async () => {
    await render(<LeaderboardCard />);
    await waitFor(() => expect(screen.getByText('Player 2 (you)')).toBeTruthy());
    expect(screen.getByText('Player 1')).toBeTruthy();
    expect(screen.getByText('2,900')).toBeTruthy();
    expect(screen.getByText('2,800')).toBeTruthy();
    expect(screen.getByLabelText('2, Player 2 (you), 2,800 points, streak 6 days')).toBeTruthy();
    expect(screen.getAllByTestId('games-leaderboard-row-streak')).toHaveLength(1);
  });

  it('then you, when you are further down', async () => {
    m.fetchLeaderboard.mockResolvedValue({
      data: board([row(1), row(2), row(3), row(4), row(9, { isMe: true })]),
      error: null,
    });
    await render(<LeaderboardCard />);
    await waitFor(() => expect(screen.getAllByTestId('games-leaderboard-row')).toHaveLength(4));
    expect(screen.getByText('Player 9 (you)')).toBeTruthy();
    expect(screen.queryByText('Player 4')).toBeNull();
  });

  it('a row opens the player; yours and a minor seen by an adult do not', async () => {
    m.fetchLeaderboard.mockResolvedValue({
      data: board([row(1), row(2, { isMe: true, canOpen: false }), row(3, { name: 'Mia', canOpen: false })]),
      error: null,
    });
    await render(<LeaderboardCard />);
    await waitFor(() => expect(screen.getAllByTestId('games-leaderboard-row')).toHaveLength(3));
    const rows = screen.getAllByTestId('games-leaderboard-row');
    await fireEvent.press(rows[0]);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p1' } });
    await fireEvent.press(rows[1]);
    await fireEvent.press(rows[2]);
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('empty: one line, and See all still there', async () => {
    m.fetchLeaderboard.mockResolvedValue({ data: board([]), error: null });
    await render(<LeaderboardCard />);
    await waitFor(() => expect(screen.getByTestId('games-leaderboard-empty')).toBeTruthy());
    expect(screen.getByText('No scores yet')).toBeTruthy();
    expect(screen.getByTestId('games-leaderboard-all')).toBeTruthy();
  });

  it('error: one line and Try again', async () => {
    m.fetchLeaderboard.mockResolvedValueOnce({ data: null, error: 'Something went wrong. Try again.' });
    await render(<LeaderboardCard />);
    await waitFor(() => expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy());
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(screen.getAllByTestId('games-leaderboard-row')).toHaveLength(3));
  });

  it('the picker lists Friends, your teams, your city and Futty, and a pick loads that scope', async () => {
    await render(<LeaderboardCard />);
    await waitFor(() => expect(screen.getAllByTestId('games-leaderboard-row')).toHaveLength(3));
    await fireEvent.press(screen.getByTestId('games-leaderboard-scope'));
    expect(screen.getByTestId('games-leaderboard-scope-friends')).toBeTruthy();
    expect(screen.getByTestId('games-leaderboard-scope-team-t1')).toBeTruthy();
    expect(screen.getByTestId('games-leaderboard-scope-city')).toBeTruthy();
    expect(screen.getByTestId('games-leaderboard-scope-futty')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('games-leaderboard-scope-team-t1'));
    expect(haptic.tap).toHaveBeenCalled();
    await waitFor(() =>
      expect(m.fetchLeaderboard).toHaveBeenLastCalledWith({
        gameId: null,
        period: 'day',
        scope: { kind: 'team', teamId: 't1', name: 'Team One' },
      }),
    );
    expect(screen.getByLabelText('Leaderboard: Team One')).toBeTruthy();
  });

  it('See all opens the full leaderboard on the same scope', async () => {
    await render(<LeaderboardCard />);
    await waitFor(() => expect(screen.getAllByTestId('games-leaderboard-row')).toHaveLength(3));
    await fireEvent.press(screen.getByTestId('games-leaderboard-scope'));
    await fireEvent.press(screen.getByTestId('games-leaderboard-scope-city'));
    await fireEvent.press(screen.getByTestId('games-leaderboard-all'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/games/leaderboard',
      params: { game: 'all', period: 'day', scope: 'city' },
    });
  });

  it('reload through its handle', async () => {
    const ref = { current: null as { reload: () => void } | null };
    await render(<LeaderboardCard ref={ref} />);
    await waitFor(() => expect(m.fetchLeaderboard).toHaveBeenCalledTimes(1));
    await act(async () => ref.current?.reload());
    expect(m.fetchLeaderboard).toHaveBeenCalledTimes(2);
  });

  it('words: heading and button are short', async () => {
    await render(<LeaderboardCard />);
    await waitFor(() => expect(screen.getAllByTestId('games-leaderboard-row')).toHaveLength(3));
    for (const words of ["Today's leaderboard", 'See all']) {
      expect(screen.getByText(words)).toBeTruthy();
      expect(words.split(' ').length).toBeLessThanOrEqual(3);
    }
  });
});
