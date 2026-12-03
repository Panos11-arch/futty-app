import { act, renderHook } from '@testing-library/react-native';

import type { GamePlay } from '@/lib/games';

import { useStreak } from './use-streak';

const mockFetch = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/games', () => ({ ...jest.requireActual('@/lib/games'), fetchGamesToday: () => mockFetch() }));

type Status = GamePlay['status'] | null;
const run = async (status: Status) => {
  const view = await renderHook(({ s }: { s: Status }) => useStreak(s), { initialProps: { s: status } });
  await act(async () => {});
  return view;
};
const to = async (view: Awaited<ReturnType<typeof run>>, s: Status) => {
  await view.rerender({ s });
  await act(async () => {});
};

beforeEach(() => {
  mockFetch.mockReset().mockResolvedValue({ data: { streak: 4 }, error: null });
});

it('reads once on open, never per guess', async () => {
  const view = await run(null);
  expect(view.result.current).toBe(4);
  for (let i = 0; i < 3; i += 1) await to(view, 'playing');
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it.each(['won', 'lost'] as const)('reads once more when the play is %s', async (end) => {
  const view = await run('playing');
  mockFetch.mockResolvedValue({ data: { streak: 5 }, error: null });
  await to(view, end);
  await to(view, end);
  expect(view.result.current).toBe(5);
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

it('a game already finished on open: one read', async () => {
  const view = await run(null);
  await to(view, 'won');
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it('a failed read: null; a failed second read keeps the streak', async () => {
  mockFetch.mockResolvedValueOnce({ data: null, error: 'Something went wrong. Try again.' });
  expect((await run('playing')).result.current).toBeNull();
  const view = await run('playing');
  mockFetch.mockResolvedValueOnce({ data: null, error: 'Something went wrong. Try again.' });
  await to(view, 'won');
  expect(view.result.current).toBe(4);
});
