import { renderHook, waitFor } from '@testing-library/react-native';

import { fetchComingSoonVenues, useVenues } from './use-venues';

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

// Venues that aren't live, greyed as "Coming soon" in Book (decided by Panos,
// 1 December): only their id, name and city, from coming_soon_venues.
describe('fetchComingSoonVenues', () => {
  it('reads coming_soon_venues and keeps only id, name and city', async () => {
    mockRpc.mockResolvedValue({
      data: [
        { id: 'v9', name: 'Alpha Park', city: 'Nicosia', owner_profile_id: 'x' },
        { id: 'v8', name: 'Zeta Arena', city: null },
      ],
      error: null,
    });
    await expect(fetchComingSoonVenues()).resolves.toEqual([
      { id: 'v9', name: 'Alpha Park', city: 'Nicosia' },
      { id: 'v8', name: 'Zeta Arena', city: null },
    ]);
    expect(mockRpc).toHaveBeenCalledWith('coming_soon_venues');
  });

  it('an empty list when nothing is coming soon', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await expect(fetchComingSoonVenues()).resolves.toEqual([]);
  });

  it('rejects when the server refuses or is out of reach', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_signed_in' } });
    await expect(fetchComingSoonVenues()).rejects.toThrow();
    mockRpc.mockRejectedValue(new Error('offline'));
    await expect(fetchComingSoonVenues()).rejects.toThrow('offline');
  });
});
