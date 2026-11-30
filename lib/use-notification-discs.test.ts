import { renderHook, waitFor } from '@testing-library/react-native';

import type { AppNotification } from '@/lib/notifications';
import { useNotificationDiscs } from '@/lib/use-notification-discs';

type Row = Pick<AppNotification, 'type' | 'data'>;

const mockFetch = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/notification-inbox', () => ({
  ...jest.requireActual('@/lib/notification-inbox'),
  fetchDiscLookups: (...args: unknown[]) => mockFetch(...args),
}));

const friend = { type: 'friend_request', data: { profileId: 'p1' } } as const;
const captain = { type: 'team_captain', data: { teamId: 't1' } } as const;
const booking = { type: 'booking_cancelled', data: {} } as const;

const found = {
  players: { p1: { name: 'Ann Lee', kit: null } },
  teams: { t1: { name: 'Kamares FC', kitColour: 'kitBlue' } },
  error: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockResolvedValue(found);
});

describe('useNotificationDiscs', () => {
  it('loads the list’s players and teams once, then stops loading', async () => {
    const { result } = await renderHook(() => useNotificationDiscs([friend, captain, booking]));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(['p1'], ['t1']);
    expect(result.current.players).toEqual(found.players);
    expect(result.current.teams).toEqual(found.teams);
  });

  it('asks nothing for a list with only Futty notices, or before the list loads', async () => {
    const { result } = await renderHook(() => useNotificationDiscs([booking]));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const before = await renderHook(() => useNotificationDiscs(null));
    await waitFor(() => expect(before.result.current.loading).toBe(false));
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('a reload with the same people asks again for nobody; a new player asks once more', async () => {
    const { result, rerender } = await renderHook(({ list }: { list: Row[] }) => useNotificationDiscs(list), {
      initialProps: { list: [friend, captain] as Row[] },
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await rerender({ list: [{ ...friend }, { ...captain }] });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await rerender({ list: [friend, captain, { type: 'friend_request', data: { profileId: 'p2' } }] });
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    expect(mockFetch).toHaveBeenLastCalledWith(['p1', 'p2'], ['t1']);
  });
});
