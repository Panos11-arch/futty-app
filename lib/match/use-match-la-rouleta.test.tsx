import { renderHook, waitFor } from '@testing-library/react-native';

import { useBookingLaRouletaConfirmed, useMatchLaRouleta } from '@/lib/match/use-match-la-rouleta';

const mockGet = jest.fn();
const mockConfirmed = jest.fn();
jest.mock('@/lib/match/match-stage', () => ({ getMatchLaRouleta: (id: string) => mockGet(id) }));
jest.mock('@/lib/match/la-rouleta-games', () => ({ fetchBookingLaRouletaConfirmed: (id: string) => mockConfirmed(id) }));

beforeEach(() => {
  mockGet.mockReset();
  mockConfirmed.mockReset();
});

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

describe('useBookingLaRouletaConfirmed', () => {
  it('true for a confirmed La Rouleta', async () => {
    mockConfirmed.mockResolvedValue({ confirmed: true, error: null });
    const { result } = await renderHook(() => useBookingLaRouletaConfirmed('b1'));
    await waitFor(() => expect(result.current).toBe(true));
    expect(mockConfirmed).toHaveBeenCalledWith('b1');
  });

  it('false otherwise, and when the read fails', async () => {
    mockConfirmed.mockResolvedValue({ confirmed: false, error: null });
    const first = await renderHook(() => useBookingLaRouletaConfirmed('b1'));
    await waitFor(() => expect(mockConfirmed).toHaveBeenCalled());
    expect(first.result.current).toBe(false);
    mockConfirmed.mockRejectedValue(new Error('offline'));
    const second = await renderHook(() => useBookingLaRouletaConfirmed('b2'));
    await waitFor(() => expect(mockConfirmed).toHaveBeenCalledWith('b2'));
    expect(second.result.current).toBe(false);
  });

  it('reads nothing without a booking', async () => {
    const { result } = await renderHook(() => useBookingLaRouletaConfirmed(null));
    expect(result.current).toBe(false);
    expect(mockConfirmed).not.toHaveBeenCalled();
  });
});
