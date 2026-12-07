// useFollows: the signed-in player's follows, toggled in place. A double tap
// used to send two follows; the second failed as "already following" and put
// the button back to Follow with "Couldn't follow. Try again." although the
// follow had been saved (Panos, 7 December: E2E Android 2 FC in Community).
import { act, renderHook, waitFor } from '@testing-library/react-native';

const mockFollow = jest.fn();
const mockUnfollow = jest.fn();
let mockRows: { target_type: string; target_id: string }[] = [];

const mockAuth = { user: { id: 'me' } };
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/community', () => ({
  follow: (...a: unknown[]) => mockFollow(...a),
  unfollow: (...a: unknown[]) => mockUnfollow(...a),
}));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: mockRows, error: null }) }) }),
  },
}));

// eslint-disable-next-line import/first
import { useFollows } from '@/lib/use-follows';

async function ready() {
  const hook = await renderHook(() => useFollows());
  await waitFor(() => expect(hook.result.current.status).toBe('ready'));
  return hook;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRows = [];
  mockFollow.mockResolvedValue({ error: null });
  mockUnfollow.mockResolvedValue({ error: null });
});

it('follow and unfollow update the button in place', async () => {
  const { result } = await ready();
  await act(async () => {
    await result.current.toggle('team', 't1');
  });
  expect(result.current.isFollowing('team', 't1')).toBe(true);
  await act(async () => {
    await result.current.toggle('team', 't1');
  });
  expect(result.current.isFollowing('team', 't1')).toBe(false);
});

it('a double tap sends one follow and ends up following, with no error', async () => {
  let finish: (v: { error: null }) => void = () => {};
  mockFollow.mockImplementation(() => new Promise((r) => (finish = r)));
  const { result } = await ready();
  let first: Promise<{ error: unknown }> = Promise.resolve({ error: null });
  let second: Promise<{ error: unknown }> = Promise.resolve({ error: null });
  await act(async () => {
    first = result.current.toggle('team', 't1');
    second = result.current.toggle('team', 't1');
  });
  await act(async () => {
    finish({ error: null });
    await first;
  });
  expect(await second).toEqual({ error: null });
  expect(mockFollow).toHaveBeenCalledTimes(1);
  expect(result.current.isFollowing('team', 't1')).toBe(true);
});

it('"already following" from the server counts as following, not an error', async () => {
  mockFollow.mockResolvedValue({ error: { code: '23505', message: 'duplicate key value violates unique constraint "user_follows_unique"' } });
  const { result } = await ready();
  let outcome: { error: unknown } = { error: 'unset' };
  await act(async () => {
    outcome = await result.current.toggle('team', 't1');
  });
  expect(outcome).toEqual({ error: null });
  expect(result.current.isFollowing('team', 't1')).toBe(true);
});

it('any other error puts back only that button, and says so', async () => {
  mockRows = [{ target_type: 'player', target_id: 'p1' }];
  mockFollow.mockResolvedValue({ error: { code: 'P0001', message: 'age_pair_refused' } });
  const { result } = await ready();
  let outcome: { error: unknown } = { error: null };
  await act(async () => {
    outcome = await result.current.toggle('player', 'p2');
  });
  expect(outcome.error).toMatchObject({ message: 'age_pair_refused' });
  expect(result.current.isFollowing('player', 'p2')).toBe(false);
  expect(result.current.isFollowing('player', 'p1')).toBe(true);
});
