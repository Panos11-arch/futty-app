// useMyTeams (step A, speed): loading, data, error and refresh. A refresh
// (Profile coming back into view) keeps the teams on screen until the new
// answer lands; another account or signing out never shows the old teams.
import { act, renderHook } from '@testing-library/react-native';

import { useMyTeams } from '@/lib/use-my-teams';

let mockUser: { id: string } | null = { id: 'u1' };
const mockPending: { resolve: (v: { data: unknown; error: unknown }) => void }[] = [];
const mockEq = jest.fn();

jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: (...args: unknown[]) => {
          mockEq(...args);
          return {
            order: () =>
              new Promise((resolve) => {
                mockPending.push({ resolve });
              }),
          };
        },
      }),
    }),
  },
}));

const rows = (name: string) => ({ data: [{ role: 'captain', teams: { id: name, name } }], error: null });

beforeEach(() => {
  mockUser = { id: 'u1' };
  mockPending.length = 0;
  mockEq.mockClear();
});

describe('useMyTeams', () => {
  it('loading, then the teams; an error is a message', async () => {
    const { result } = await renderHook(() => useMyTeams());
    expect(result.current.status).toBe('loading');
    expect(mockEq).toHaveBeenCalledWith('profile_id', 'u1');
    await act(async () => mockPending[0].resolve(rows('Lions')));
    expect(result.current).toMatchObject({ status: 'ready', teams: [{ team: { name: 'Lions' }, role: 'captain' }] });
    await act(async () => {
      void result.current.reload();
    });
    await act(async () => mockPending[1].resolve({ data: null, error: { message: 'boom' } }));
    expect(result.current).toMatchObject({ status: 'error', message: 'boom' });
  });

  it('a refresh keeps the teams on screen until the new answer lands', async () => {
    const { result } = await renderHook(() => useMyTeams());
    await act(async () => mockPending[0].resolve(rows('Lions')));
    await act(async () => {
      void result.current.reload();
    });
    expect(mockPending).toHaveLength(2);
    expect(result.current).toMatchObject({ status: 'ready', teams: [{ team: { name: 'Lions' } }] });
    await act(async () => mockPending[1].resolve(rows('Tigers')));
    expect(result.current).toMatchObject({ status: 'ready', teams: [{ team: { name: 'Tigers' } }] });
  });

  it('another account starts from loading, never the old teams', async () => {
    const { result, rerender } = await renderHook(() => useMyTeams());
    await act(async () => mockPending[0].resolve(rows('Lions')));
    mockUser = { id: 'u2' };
    await rerender({});
    expect(result.current.status).toBe('loading');
    expect(mockEq).toHaveBeenLastCalledWith('profile_id', 'u2');
    await act(async () => mockPending[1].resolve(rows('Bears')));
    expect(result.current).toMatchObject({ status: 'ready', teams: [{ team: { name: 'Bears' } }] });
  });

  it('signing out clears the teams', async () => {
    const { result, rerender } = await renderHook(() => useMyTeams());
    await act(async () => mockPending[0].resolve(rows('Lions')));
    mockUser = null;
    await rerender({});
    expect(result.current.status).toBe('loading');
    expect('teams' in result.current).toBe(false);
  });
});
