import { renderHook, waitFor } from '@testing-library/react-native';

import { useMatchLaRouleta } from '@/lib/match/use-match-la-rouleta';

const mockGet = jest.fn();
jest.mock('@/lib/match/match-stage', () => ({ getMatchLaRouleta: (id: string) => mockGet(id) }));

beforeEach(() => mockGet.mockReset());

describe('useMatchLaRouleta', () => {
  it('gives the La Rouleta of a game', async () => {
    mockGet.mockResolvedValue({ rouleta: { bookingId: 'b1', stage: 'final' }, error: null });
    const { result } = await renderHook(() => useMatchLaRouleta('m1'));
    await waitFor(() => expect(result.current).toEqual({ bookingId: 'b1', stage: 'final' }));
    expect(mockGet).toHaveBeenCalledWith('m1');
  });

  it('null for another match, and on an error', async () => {
    mockGet.mockResolvedValue({ rouleta: null, error: 'down' });
    const { result } = await renderHook(() => useMatchLaRouleta('m1'));
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });

  it('reads nothing without a match', async () => {
    const { result } = await renderHook(() => useMatchLaRouleta(undefined));
    expect(result.current).toBeNull();
    expect(mockGet).not.toHaveBeenCalled();
  });
});
