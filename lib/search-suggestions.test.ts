import { act, renderHook } from '@testing-library/react-native';

import {
  clearSearchSuggestionsCache,
  SUGGESTION_DEBOUNCE_MS,
  useSearchSuggestions,
} from './search-suggestions';

const mockSearchPlayers = jest.fn();
const mockSearchTeams = jest.fn();
jest.mock('@/lib/community', () => ({
  searchPlayers: (...a: unknown[]) => mockSearchPlayers(...a),
}));
jest.mock('@/lib/booking-opposition', () => ({
  searchTeams: (...a: unknown[]) => mockSearchTeams(...a),
}));

const stavros = { id: 'u1', username: 'stavros', full_name: 'Stavros Charalambous', is_friend: false };
const savvas = { id: 'u2', username: 'savvas', full_name: 'Savvas Andreou', is_friend: true };
const strovolos = { id: 't1', name: 'Strovolos United', city: 'Nicosia', kit_colour: null, is_member: true, is_followed: false };

type Props = { q: string; players?: boolean; teams?: boolean };

async function setup(initial: Props) {
  return renderHook(
    ({ q, players = true, teams = true }: Props) => useSearchSuggestions(q, { players, teams }),
    { initialProps: initial },
  );
}

async function tick(ms = SUGGESTION_DEBOUNCE_MS) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  clearSearchSuggestionsCache();
  mockSearchPlayers.mockResolvedValue({ data: [stavros], error: null });
  mockSearchTeams.mockResolvedValue([strovolos]);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useSearchSuggestions', () => {
  it('is idle for a blank query and asks the server nothing', async () => {
    const { result } = await setup({ q: '   ' });
    await tick();
    expect(result.current).toEqual(expect.objectContaining({ active: false, loading: false, players: [], teams: [], error: null }));
    expect(mockSearchPlayers).not.toHaveBeenCalled();
    expect(mockSearchTeams).not.toHaveBeenCalled();
  });

  it('starts at one character, trimmed, after 150ms', async () => {
    const { result } = await setup({ q: ' s ' });
    expect(result.current.active).toBe(true);
    expect(result.current.loading).toBe(true);
    await tick(SUGGESTION_DEBOUNCE_MS - 1);
    expect(mockSearchPlayers).not.toHaveBeenCalled();
    await tick(1);
    expect(mockSearchPlayers).toHaveBeenCalledWith('s');
    expect(mockSearchTeams).toHaveBeenCalledWith('s');
    expect(result.current).toEqual(
      expect.objectContaining({ query: 's', loading: false, players: [stavros], teams: [strovolos], error: null }),
    );
  });

  it('waits for the last key: only the final query is sent', async () => {
    const { rerender } = await setup({ q: 's' });
    await tick(100);
    await act(async () => rerender({ q: 'st' }));
    await tick(100);
    await act(async () => rerender({ q: 'sta' }));
    await tick();
    expect(mockSearchPlayers).toHaveBeenCalledTimes(1);
    expect(mockSearchPlayers).toHaveBeenCalledWith('sta');
  });

  it("an older reply never replaces a newer one", async () => {
    const slow = deferred<{ data: unknown[]; error: null }>();
    mockSearchPlayers.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ data: [savvas], error: null });
    const { result, rerender } = await setup({ q: 's', teams: false });
    await tick();
    await act(async () => rerender({ q: 'sa', teams: false }));
    await tick();
    expect(result.current.players).toEqual([savvas]);
    await act(async () => slow.resolve({ data: [stavros], error: null }));
    expect(result.current.query).toBe('sa');
    expect(result.current.players).toEqual([savvas]);
  });

  it('remembers answers by query for the session', async () => {
    const { result, rerender } = await setup({ q: 's' });
    await tick();
    await act(async () => rerender({ q: 'st' }));
    await tick();
    await act(async () => rerender({ q: 's' }));
    expect(result.current).toEqual(expect.objectContaining({ query: 's', loading: false, players: [stavros] }));
    await tick();
    expect(mockSearchPlayers).toHaveBeenCalledTimes(2);

    // A second screen in the same session reuses it too.
    const other = await setup({ q: 'S ' });
    expect(other.result.current.players).toEqual([stavros]);
    expect(mockSearchPlayers).toHaveBeenCalledTimes(2);
  });

  it('players only or teams only asks only for those', async () => {
    const players = await setup({ q: 's', teams: false });
    await tick();
    expect(players.result.current.teams).toEqual([]);
    expect(mockSearchTeams).not.toHaveBeenCalled();

    const teams = await setup({ q: 'x', players: false });
    await tick();
    expect(teams.result.current.teams).toEqual([strovolos]);
    expect(mockSearchPlayers).toHaveBeenCalledTimes(1);
  });

  it('shows an error in words, not cached, and Try again asks again', async () => {
    mockSearchPlayers.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    const { result } = await setup({ q: 's' });
    await tick();
    expect(result.current.error).toBe('offline');
    expect(result.current.loading).toBe(false);
    await act(async () => result.current.retry());
    await tick();
    expect(result.current.error).toBeNull();
    expect(result.current.players).toEqual([stavros]);
    expect(mockSearchPlayers).toHaveBeenCalledTimes(2);
  });

  it('a thrown team search is an error too', async () => {
    mockSearchTeams.mockRejectedValueOnce(new Error('Something went wrong.'));
    const { result } = await setup({ q: 's', players: false });
    await tick();
    expect(result.current.error).toBe('Something went wrong.');
  });

  it("uses a screen's own team search, and doesn't remember its answers", async () => {
    const own = jest.fn().mockResolvedValue([strovolos]);
    const first = await renderHook(() => useSearchSuggestions('s', { teams: true, searchTeams: own }));
    await tick();
    expect(first.result.current.teams).toEqual([strovolos]);
    expect(own).toHaveBeenCalledWith('s');
    expect(mockSearchTeams).not.toHaveBeenCalled();
    const second = await renderHook(() => useSearchSuggestions('s', { teams: true, searchTeams: own }));
    expect(second.result.current.loading).toBe(true);
    await tick();
    expect(own).toHaveBeenCalledTimes(2);
  });

  it('clearing the box goes back to idle', async () => {
    const { result, rerender } = await setup({ q: 's' });
    await tick();
    await act(async () => rerender({ q: '' }));
    expect(result.current).toEqual(expect.objectContaining({ active: false, players: [], teams: [] }));
  });
});
