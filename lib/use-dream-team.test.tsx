import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useDreamTeam, useDreamTeamSummary } from './use-dream-team';

const mockFetchTeam = jest.fn();
const mockFetchByUsername = jest.fn();
const mockFetchSummary = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/dream-teams', () => ({
  fetchDreamTeam: (...a: unknown[]) => mockFetchTeam(...a),
  fetchDreamTeamByUsername: (...a: unknown[]) => mockFetchByUsername(...a),
  fetchDreamTeamSummary: (...a: unknown[]) => mockFetchSummary(...a),
}));

beforeEach(() => jest.clearAllMocks());

describe('useDreamTeam', () => {
  it('loads a team by profile id', async () => {
    mockFetchTeam.mockResolvedValue({ data: { ownerId: 'a' }, error: null });
    const { result } = await renderHook(() => useDreamTeam({ profileId: 'a' }, 5));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', team: { ownerId: 'a' } }));
    expect(mockFetchTeam).toHaveBeenCalledWith('a', 5);
  });

  it('is loading until the server answers', async () => {
    mockFetchTeam.mockReturnValue(new Promise(() => {}));
    const { result } = await renderHook(() => useDreamTeam({ profileId: 'a' }, 5));
    expect(result.current.status).toBe('loading');
  });

  it('loads a team by username', async () => {
    mockFetchByUsername.mockResolvedValue({ data: { ownerId: 'b' }, error: null });
    const { result } = await renderHook(() => useDreamTeam({ username: 'ben' }, 7));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(mockFetchByUsername).toHaveBeenCalledWith('ben', 7);
  });

  it('is missing when the server finds no player', async () => {
    mockFetchTeam.mockResolvedValue({ data: null, error: null });
    const { result } = await renderHook(() => useDreamTeam({ profileId: 'gone' }, 5));
    await waitFor(() => expect(result.current.status).toBe('missing'));
  });

  it('is missing without a format or a player', async () => {
    const { result } = await renderHook(() => useDreamTeam({ profileId: null }, null));
    await waitFor(() => expect(result.current.status).toBe('missing'));
    expect(mockFetchTeam).not.toHaveBeenCalled();
  });

  it('shows the error and tries again', async () => {
    mockFetchTeam.mockResolvedValueOnce({ data: null, error: 'You can’t see this team.' });
    const { result } = await renderHook(() => useDreamTeam({ profileId: 'a' }, 5));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'error', message: 'You can’t see this team.' }));
    mockFetchTeam.mockResolvedValueOnce({ data: { ownerId: 'a' }, error: null });
    await act(() => result.current.reload());
    expect(result.current.status).toBe('ready');
  });
});

describe('useDreamTeamSummary', () => {
  it('loads the five formats', async () => {
    const summary = [{ format: 5, saved: true, formation: '1-2-1', starters: 5 }];
    mockFetchSummary.mockResolvedValue({ data: summary, error: null });
    const { result } = await renderHook(() => useDreamTeamSummary('a'));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', summary }));
  });

  it('waits for a player', async () => {
    const { result } = await renderHook(() => useDreamTeamSummary(null));
    expect(result.current.status).toBe('loading');
    expect(mockFetchSummary).not.toHaveBeenCalled();
  });

  it('shows an error, and an empty summary for a deleted player', async () => {
    mockFetchSummary.mockResolvedValueOnce({ data: null, error: 'Something went wrong. Try again.' });
    const { result } = await renderHook(() => useDreamTeamSummary('a'));
    await waitFor(() => expect(result.current.status).toBe('error'));
    mockFetchSummary.mockResolvedValueOnce({ data: null, error: null });
    await act(() => result.current.reload());
    expect(result.current).toMatchObject({ status: 'ready', summary: [] });
  });
});
