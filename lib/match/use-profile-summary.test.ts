import { act, renderHook, waitFor } from '@testing-library/react-native';

import {
  useMyProfileHistory,
  useMyProfileRecent,
  useMyProfileSeason,
  useMyProfileSummary,
} from '@/lib/match/use-profile-summary';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const mockSummary = jest.fn();
const mockSeason = jest.fn();
const mockRecent = jest.fn();
const mockHistory = jest.fn();

jest.mock('@/lib/match/profile-summary-api', () => ({
  PROFILE_HISTORY_PAGE: 20,
  getMyProfileSummary: () => mockSummary(),
  getMyProfileSeason: (f: string | null) => mockSeason(f),
  getMyProfileRecent: (n: number) => mockRecent(n),
  getMyProfileHistory: (after: unknown) => mockHistory(after),
}));

beforeEach(() => jest.clearAllMocks());

describe('profile hooks', () => {
  it('signed out: stays loading and reads nothing', async () => {
    const { result } = await renderHook(() => useMyProfileSummary(null));
    expect(result.current.status).toBe('loading');
    expect(mockSummary).not.toHaveBeenCalled();
  });

  it('loads the summary', async () => {
    mockSummary.mockResolvedValue({ value: { followers: 2, following: 1, level: 6, provisional: false, levelChangeMonth: null } });
    const { result } = await renderHook(() => useMyProfileSummary('me'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ summary: { followers: 2, following: 1 } });
  });

  it('gives an error', async () => {
    mockSummary.mockResolvedValue({ error: 'offline' });
    const { result } = await renderHook(() => useMyProfileSummary('me'));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'error', message: 'offline' }));
  });

  it('loads the season again when the format changes', async () => {
    mockSeason.mockResolvedValue({ value: { formats: [], games: 1 } });
    const { result, rerender } = await renderHook(({ f }: { f: string | null }) => useMyProfileSeason('me', f), {
      initialProps: { f: null as string | null },
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(mockSeason).toHaveBeenLastCalledWith(null);
    await rerender({ f: '7-a-side' });
    await waitFor(() => expect(mockSeason).toHaveBeenLastCalledWith('7-a-side'));
  });

  it('loads recent games with the limit, and passes errors on', async () => {
    mockRecent.mockResolvedValueOnce({ value: [{ match_id: 'm1' }] });
    const { result } = await renderHook(() => useMyProfileRecent('me', 3));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', games: [{ match_id: 'm1' }] }));
    expect(mockRecent).toHaveBeenCalledWith(3);

    mockRecent.mockResolvedValueOnce({ error: 'x' });
    const second = await renderHook(() => useMyProfileRecent('me'));
    await waitFor(() => expect(second.result.current).toMatchObject({ status: 'error', message: 'x' }));
    expect(mockRecent).toHaveBeenLastCalledWith(3);
  });

  it('season errors pass on', async () => {
    mockSeason.mockResolvedValue({ error: 'nope' });
    const { result } = await renderHook(() => useMyProfileSeason('me', null));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'error', message: 'nope' }));
  });
});

// Bug hunt 15 Dec, bug 10: Profile "All games", one page at a time.
describe('useMyProfileHistory', () => {
  const game = (n: number) => ({ match_id: `m${n}`, kickoff_at: `2026-11-${String(30 - n).padStart(2, '0')}T18:00:00Z` });
  const page = (from: number, count: number) => Array.from({ length: count }, (_, i) => game(from + i));

  it('signed out: stays loading and reads nothing', async () => {
    const { result } = await renderHook(() => useMyProfileHistory(null));
    expect(result.current.status).toBe('loading');
    expect(mockHistory).not.toHaveBeenCalled();
  });

  it('loads the first page, then the page after the last row, and stops on a short page', async () => {
    mockHistory.mockResolvedValueOnce({ value: page(1, 20) }).mockResolvedValueOnce({ value: page(21, 3) });
    const { result } = await renderHook(() => useMyProfileHistory('me'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(mockHistory).toHaveBeenLastCalledWith(null);
    expect(result.current.games).toHaveLength(20);
    expect(result.current.hasMore).toBe(true);

    await act(() => result.current.loadMore());
    expect(mockHistory).toHaveBeenLastCalledWith({ kickoff_at: game(20).kickoff_at, match_id: 'm20' });
    expect(result.current.games.map((g) => g.match_id)).toEqual(page(1, 23).map((g) => g.match_id));
    expect(result.current.hasMore).toBe(false);

    await act(() => result.current.loadMore());
    expect(mockHistory).toHaveBeenCalledTimes(2);
  });

  it('a short first page has no more', async () => {
    mockHistory.mockResolvedValueOnce({ value: page(1, 2) });
    const { result } = await renderHook(() => useMyProfileHistory('me'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.hasMore).toBe(false);
  });

  it('a failed next page keeps what is shown, and trying again reads the same page', async () => {
    mockHistory
      .mockResolvedValueOnce({ value: page(1, 20) })
      .mockResolvedValueOnce({ error: 'offline' })
      .mockResolvedValueOnce({ value: page(21, 1) });
    const { result } = await renderHook(() => useMyProfileHistory('me'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.loadMore());
    expect(result.current).toMatchObject({ status: 'ready', loadingMore: false, hasMore: true });
    expect(result.current.games).toHaveLength(20);
    await act(() => result.current.loadMore());
    expect(mockHistory).toHaveBeenLastCalledWith({ kickoff_at: game(20).kickoff_at, match_id: 'm20' });
    expect(result.current.games).toHaveLength(21);
  });

  it('a failed first page is an error, and reload tries again', async () => {
    mockHistory.mockResolvedValueOnce({ error: 'x' }).mockResolvedValueOnce({ value: page(1, 1) });
    const { result } = await renderHook(() => useMyProfileHistory('me'));
    await waitFor(() => expect(result.current.status).toBe('error'));
    await act(() => result.current.reload());
    expect(result.current).toMatchObject({ status: 'ready', games: [game(1)] });
  });
});
