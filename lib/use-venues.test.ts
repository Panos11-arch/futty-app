import { renderHook, waitFor } from '@testing-library/react-native';

import { fetchBookVenues, useVenues } from './use-venues';

// A stand-in for supabase.from('venues'): records the filters, then answers.
const mockEq = jest.fn();
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => {
  const query = {
    select: () => query,
    eq: (...args: unknown[]) => {
      mockEq(...args);
      return query;
    },
    order: () => query,
    then: (resolve: (r: unknown) => unknown) => resolve({ data: [{ id: 'v1', name: 'Arena', is_live: true }], error: null }),
  };
  return { supabase: { from: () => query, rpc: (...args: unknown[]) => mockRpc(...args) } };
});

beforeEach(() => mockEq.mockReset());

it('the Book list asks the server for live venues only', async () => {
  const { result } = await renderHook(() => useVenues({ liveOnly: true }));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(mockEq).toHaveBeenCalledWith('is_live', true);
});

it('other screens (My bookings) get every venue the caller may see, a switched-off one with their booking included', async () => {
  const { result } = await renderHook(() => useVenues());
  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(mockEq).not.toHaveBeenCalled();
});

// Book names only venues the player can book (decided by Panos, 16
// December): book_venues, never coming_soon_venues.
describe('fetchBookVenues', () => {
  it('reads book_venues and keeps only id, name and city', async () => {
    mockRpc.mockResolvedValue({
      data: [
        { id: 'v9', name: 'Kamares Sports Centre', city: 'Limassol', owner_profile_id: 'x' },
        { id: 'd1', name: 'Futty Demo Arena', city: null },
      ],
      error: null,
    });
    await expect(fetchBookVenues()).resolves.toEqual([
      { id: 'v9', name: 'Kamares Sports Centre', city: 'Limassol' },
      { id: 'd1', name: 'Futty Demo Arena', city: null },
    ]);
    expect(mockRpc).toHaveBeenCalledWith('book_venues');
    expect(mockRpc).not.toHaveBeenCalledWith('coming_soon_venues');
  });

  it('an empty list when there is nothing to book', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await expect(fetchBookVenues()).resolves.toEqual([]);
  });

  it('rejects when the server refuses or is out of reach', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_signed_in' } });
    await expect(fetchBookVenues()).rejects.toThrow();
    mockRpc.mockRejectedValue(new Error('offline'));
    await expect(fetchBookVenues()).rejects.toThrow('offline');
  });
});
