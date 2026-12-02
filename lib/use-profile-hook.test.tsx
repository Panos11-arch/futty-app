// useProfile (step A, speed): loading, data, missing, error and refresh. A
// refresh (Profile coming back into view) keeps the row on screen until the
// new one lands; another account or signing out never shows the old row.
import { act, renderHook } from '@testing-library/react-native';

import { useProfile } from '@/lib/use-profile';

let mockUser: { id: string } | null = { id: 'u1' };
const mockPending: { resolve: (v: { data: unknown; error: unknown }) => void }[] = [];
const mockEq = jest.fn();

jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/premium-player-store', () => ({ notePremiumPlayer: jest.fn() }));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: (...args: unknown[]) => {
          mockEq(...args);
          return {
            maybeSingle: () =>
              new Promise((resolve) => {
                mockPending.push({ resolve });
              }),
          };
        },
      }),
    }),
  },
}));

const row = (id: string, name: string) => ({ data: { id, full_name: name, premium_tier: 'basic', is_premium: false }, error: null });

beforeEach(() => {
  mockUser = { id: 'u1' };
  mockPending.length = 0;
  mockEq.mockClear();
});

describe('useProfile', () => {
  it('loading, then the row; no row is missing; an error is a message', async () => {
    const { result } = await renderHook(() => useProfile());
    expect(result.current.status).toBe('loading');
    expect(mockEq).toHaveBeenCalledWith('id', 'u1');
    await act(async () => mockPending[0].resolve(row('u1', 'Eleni')));
    expect(result.current).toMatchObject({ status: 'ready', profile: { full_name: 'Eleni' } });
    await act(async () => {
      void result.current.reload();
    });
    await act(async () => mockPending[1].resolve({ data: null, error: null }));
    expect(result.current.status).toBe('missing');
    await act(async () => {
      void result.current.reload();
    });
    await act(async () => mockPending[2].resolve({ data: null, error: { message: 'boom' } }));
    expect(result.current).toMatchObject({ status: 'error', message: 'boom' });
  });

  it('a refresh keeps the row on screen until the new one lands', async () => {
    const { result } = await renderHook(() => useProfile());
    await act(async () => mockPending[0].resolve(row('u1', 'Eleni')));
    await act(async () => {
      void result.current.reload();
    });
    expect(mockPending).toHaveLength(2);
    expect(result.current).toMatchObject({ status: 'ready', profile: { full_name: 'Eleni' } });
    await act(async () => mockPending[1].resolve(row('u1', 'Eleni K')));
    expect(result.current).toMatchObject({ status: 'ready', profile: { full_name: 'Eleni K' } });
  });

  it('another account starts from loading, never the old row', async () => {
    const { result, rerender } = await renderHook(() => useProfile());
    await act(async () => mockPending[0].resolve(row('u1', 'Eleni')));
    mockUser = { id: 'u2' };
    await rerender({});
    expect(result.current.status).toBe('loading');
    expect(mockEq).toHaveBeenLastCalledWith('id', 'u2');
    await act(async () => mockPending[1].resolve(row('u2', 'Nikos')));
    expect(result.current).toMatchObject({ status: 'ready', profile: { full_name: 'Nikos' } });
  });

  it('signing out clears the row', async () => {
    const { result, rerender } = await renderHook(() => useProfile());
    await act(async () => mockPending[0].resolve(row('u1', 'Eleni')));
    mockUser = null;
    await rerender({});
    expect(result.current.status).toBe('loading');
    expect('profile' in result.current).toBe(false);
  });

  it('an answer for the old account is dropped', async () => {
    const { result, rerender } = await renderHook(() => useProfile());
    mockUser = { id: 'u2' };
    await rerender({});
    await act(async () => mockPending[1].resolve(row('u2', 'Nikos')));
    await act(async () => mockPending[0].resolve(row('u1', 'Eleni')));
    expect(result.current).toMatchObject({ status: 'ready', profile: { full_name: 'Nikos' } });
  });
});
