// A6b: the venue's Instagram handle comes from venue_page, as entered; no
// handle (or a failed lookup) is simply left off the card. The hat-trick
// card comes from get_match_log's own count for the viewer.
import { renderHook, waitFor } from '@testing-library/react-native';

import { mockMatchLog } from '@/lib/match/log-score-mock';
import { mockMatchPage } from '@/lib/match/mock';
import { getVenueInstagram, useHatTrickCard, useVenueInstagram } from '@/lib/match/use-share-cards';

const mockUser: { current: { id: string } | null } = { current: { id: 'prof-a1' } };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser.current }) }));
const mockGetMatchLog = jest.fn();
jest.mock('@/lib/match/log-score-api', () => ({ getMatchLog: (...a: unknown[]) => mockGetMatchLog(...a) }));

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

const page = (instagram: string | null) => ({ data: { venue: { id: 'v1', name: 'Nuevo Campo', instagram } }, error: null });

beforeEach(() => {
  mockRpc.mockReset();
  mockGetMatchLog.mockReset();
  mockUser.current = { id: 'prof-a1' };
});

describe('getVenueInstagram', () => {
  it("reads venue_page's instagram field as a handle", async () => {
    mockRpc.mockResolvedValue(page('https://instagram.com/nuevocampo/'));
    await expect(getVenueInstagram('v1')).resolves.toBe('nuevocampo');
    expect(mockRpc).toHaveBeenCalledWith('venue_page', { p_venue_id: 'v1' });
  });

  it('is null with none, on an error, or when the call throws', async () => {
    mockRpc.mockResolvedValueOnce(page(null));
    await expect(getVenueInstagram('v1')).resolves.toBeNull();
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'venue_not_found' } });
    await expect(getVenueInstagram('v1')).resolves.toBeNull();
    mockRpc.mockRejectedValueOnce(new Error('offline'));
    await expect(getVenueInstagram('v1')).resolves.toBeNull();
  });
});

describe('useVenueInstagram', () => {
  it('loads the handle for a venue', async () => {
    mockRpc.mockResolvedValue(page('@nuevocampo'));
    const { result } = await renderHook(() => useVenueInstagram('v1'));
    await waitFor(() => expect(result.current).toBe('nuevocampo'));
  });

  it('asks nothing without a venue, or while not enabled', async () => {
    const none = await renderHook(() => useVenueInstagram(null));
    expect(none.result.current).toBeNull();
    const off = await renderHook(() => useVenueInstagram('v1', false));
    expect(off.result.current).toBeNull();
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

describe('useHatTrickCard', () => {
  const page = mockMatchPage({
    sides: [
      { side: 'a', label: 'Bibs', teamId: null, score: 3 },
      { side: 'b', label: 'Non-bibs', teamId: null, score: 0 },
    ],
  });
  const log = (goals: number) =>
    mockMatchLog({ status: 'confirmed', stats: { a: { players: [{ playerId: 'a1', goals, assists: 0 }], ownGoals: 0 } } });

  it("is the viewer's card when the server counted 3 goals for him", async () => {
    mockGetMatchLog.mockResolvedValue({ log: log(3), error: null });
    const { result } = await renderHook(() => useHatTrickCard(page, true));
    await waitFor(() => expect(result.current?.goals).toBe(3));
    expect(mockGetMatchLog).toHaveBeenCalledWith('m1');
  });

  it('is null at 2, for another viewer, or when the log fails', async () => {
    mockGetMatchLog.mockResolvedValue({ log: log(2), error: null });
    const two = await renderHook(() => useHatTrickCard(page, true));
    await waitFor(() => expect(mockGetMatchLog).toHaveBeenCalled());
    expect(two.result.current).toBeNull();

    mockUser.current = { id: 'prof-a2' };
    mockGetMatchLog.mockResolvedValue({ log: log(3), error: null });
    const other = await renderHook(() => useHatTrickCard(page, true));
    await waitFor(() => expect(mockGetMatchLog).toHaveBeenCalledTimes(2));
    expect(other.result.current).toBeNull();

    mockUser.current = { id: 'prof-a1' };
    mockGetMatchLog.mockResolvedValueOnce({ log: null, error: { message: 'boom' } });
    const failed = await renderHook(() => useHatTrickCard(page, true));
    await waitFor(() => expect(mockGetMatchLog).toHaveBeenCalledTimes(3));
    expect(failed.result.current).toBeNull();

    mockGetMatchLog.mockRejectedValueOnce(new Error('offline'));
    const thrown = await renderHook(() => useHatTrickCard(page, true));
    await waitFor(() => expect(mockGetMatchLog).toHaveBeenCalledTimes(4));
    expect(thrown.result.current).toBeNull();
  });

  it('asks nothing until enabled, signed out, or for a match with no card', async () => {
    await renderHook(() => useHatTrickCard(page, false));
    await renderHook(() => useHatTrickCard(mockMatchPage({ status: 'disputed' }), true));
    await renderHook(() => useHatTrickCard(null, true));
    mockUser.current = null;
    await renderHook(() => useHatTrickCard(page, true));
    expect(mockGetMatchLog).not.toHaveBeenCalled();
  });
});
