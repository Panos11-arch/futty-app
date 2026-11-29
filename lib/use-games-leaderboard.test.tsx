import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as lb from '@/lib/games-leaderboard';
import { useGamesLeaderboard, useLeaderboardScopes } from '@/lib/use-games-leaderboard';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/games-leaderboard', () => ({
  ...jest.requireActual('@/lib/games-leaderboard'),
  fetchLeaderboard: jest.fn(),
  fetchLeaderboardScopes: jest.fn(),
}));

const m = lb as jest.Mocked<typeof lb>;

const board = (over: Partial<lb.Leaderboard> = {}): lb.Leaderboard => ({
  gameId: null,
  period: 'day',
  scope: 'friends',
  from: '2026-12-10',
  to: '2026-12-10',
  rows: [],
  ...over,
});

beforeEach(() => jest.clearAllMocks());

describe('useGamesLeaderboard', () => {
  it('loading, then the board', async () => {
    let resolve: (v: Awaited<ReturnType<typeof lb.fetchLeaderboard>>) => void = () => {};
    m.fetchLeaderboard.mockImplementation(() => new Promise((r) => (resolve = r)));
    const { result } = await renderHook(() => useGamesLeaderboard(null, 'day', { kind: 'friends' }));
    expect(result.current.status).toBe('loading');
    await act(async () => resolve({ data: board(), error: null }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(m.fetchLeaderboard).toHaveBeenCalledWith({ gameId: null, period: 'day', scope: { kind: 'friends' } });
  });

  it('an error', async () => {
    m.fetchLeaderboard.mockResolvedValue({ data: null, error: 'Something went wrong. Try again.' });
    const { result } = await renderHook(() => useGamesLeaderboard(null, 'day', { kind: 'friends' }));
    await waitFor(() => expect(result.current.status).toBe('error'));
    const state = result.current;
    expect(state.status === 'error' && state.message).toBe('Something went wrong. Try again.');
  });

  it('loads again when the game, period or scope changes, but not for a new scope object', async () => {
    m.fetchLeaderboard.mockResolvedValue({ data: board(), error: null });
    const { result, rerender } = await renderHook(
      (props: { game: string | null; period: lb.LeaderboardPeriod; scope: lb.LeaderboardScope }) =>
        useGamesLeaderboard(props.game, props.period, props.scope),
      { initialProps: { game: null, period: 'day', scope: { kind: 'friends' } } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await rerender({ game: null, period: 'day', scope: { kind: 'friends' } });
    expect(m.fetchLeaderboard).toHaveBeenCalledTimes(1);
    await rerender({ game: 'quiz', period: 'week', scope: { kind: 'team', teamId: 't1', name: 'T' } });
    await waitFor(() => expect(m.fetchLeaderboard).toHaveBeenCalledTimes(2));
    expect(m.fetchLeaderboard).toHaveBeenLastCalledWith({
      gameId: 'quiz',
      period: 'week',
      scope: { kind: 'team', teamId: 't1', name: 'T' },
    });
  });

  it('reload keeps the rows on screen; retry shows the skeleton', async () => {
    m.fetchLeaderboard.mockResolvedValue({ data: board(), error: null });
    const { result } = await renderHook(() => useGamesLeaderboard(null, 'day', { kind: 'futty' }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    let resolve: (v: Awaited<ReturnType<typeof lb.fetchLeaderboard>>) => void = () => {};
    m.fetchLeaderboard.mockImplementation(() => new Promise((r) => (resolve = r)));
    await act(async () => {
      result.current.reload();
    });
    expect(result.current.status).toBe('ready');
    await act(async () => resolve({ data: board(), error: null }));
    await act(async () => {
      result.current.retry();
    });
    expect(result.current.status).toBe('loading');
    await act(async () => resolve({ data: board(), error: null }));
    expect(result.current.status).toBe('ready');
  });
});

describe('useLeaderboardScopes', () => {
  it('your teams and city', async () => {
    m.fetchLeaderboardScopes.mockResolvedValue({ data: { teams: [{ id: 't1', name: 'T' }], city: 'Nicosia' }, error: null });
    const { result } = await renderHook(() => useLeaderboardScopes());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.map(lb.scopeKey)).toEqual(['friends', 'team-t1', 'city', 'futty']);
  });

  it('without an answer: Friends and Futty', async () => {
    m.fetchLeaderboardScopes.mockResolvedValue({ data: null, error: 'Something went wrong. Try again.' });
    const { result } = await renderHook(() => useLeaderboardScopes());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.map(lb.scopeKey)).toEqual(['friends', 'futty']);
  });
});
