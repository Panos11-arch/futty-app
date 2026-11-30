import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { RecentResults, RECENT_RESULTS_SHOWN } from '@/components/home/recent-results';
import type { RecentResult } from '@/lib/use-recent-results';

let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    useFocusEffect: (effect: () => void) =>
      useEffect(() => {
        mockFocus = effect;
        effect();
      }, [effect]),
  };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

type HookState = { status: string; [key: string]: unknown };
let mockResults: HookState = { status: 'loading' };
let mockLimit: number | undefined;
const mockReload = jest.fn();
jest.mock('@/lib/use-recent-results', () => {
  const actual = jest.requireActual<typeof import('@/lib/use-recent-results')>('@/lib/use-recent-results');
  return {
    ...actual,
    useRecentResults: (limit?: number) => {
      mockLimit = limit;
      return { ...mockResults, reload: mockReload };
    },
  };
});

const pickup: RecentResult = {
  key: 'match:x1',
  kind: 'match',
  matchId: 'x1',
  matchKind: 'pickup',
  homeTeamName: 'Bibs',
  awayTeamName: 'Non-bibs',
  homeScore: 3,
  awayScore: 1,
  playedAt: '2026-11-29T17:00:00.000Z',
};

describe('Home "Recent results" (decided by Panos, 30 November)', () => {
  beforeEach(() => {
    mockReload.mockClear();
    jest.mocked(router.push).mockClear();
  });

  it('asks for the last 3', async () => {
    mockResults = { status: 'ready', results: [] };
    await render(<RecentResults refreshSignal={0} />);
    expect(RECENT_RESULTS_SHOWN).toBe(3);
    expect(mockLimit).toBe(3);
  });

  it('loading: a skeleton, no heading yet', async () => {
    mockResults = { status: 'loading' };
    await render(<RecentResults refreshSignal={0} />);
    expect(screen.getByTestId('home-recent-results-skeleton')).toBeTruthy();
    expect(screen.queryByText('Recent results')).toBeNull();
  });

  it('none: hidden', async () => {
    mockResults = { status: 'ready', results: [] };
    await render(<RecentResults refreshSignal={0} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('an error: one line with Try again', async () => {
    mockResults = { status: 'error', message: 'boom' };
    await render(<RecentResults refreshSignal={0} />);
    expect(screen.getByText('Recent results')).toBeTruthy();
    expect(screen.getByText('Could not load your results.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('each result: the score, the sides and the day (Cyprus)', async () => {
    mockResults = { status: 'ready', results: [pickup] };
    await render(<RecentResults refreshSignal={0} />);
    expect(screen.getByText('Recent results')).toBeTruthy();
    const row = screen.getByTestId('home-recent-result-match:x1');
    expect(row).toHaveTextContent(/Bibs\s*3–1\s*Non-bibs/);
    expect(row.props.accessibilityLabel).toBe('Bibs 3–1 Non-bibs, Pickup game · Sun 29 Nov');
    expect(screen.getByText('Pickup game · Sun 29 Nov')).toBeTruthy();
  });

  it("a named game's teams open their team pages (S22 b); the row still opens the match", async () => {
    mockResults = { status: 'ready', results: [{ ...pickup, homeTeamId: 't-home', awayTeamId: 't-away' }] };
    await render(<RecentResults refreshSignal={0} />);
    await fireEvent.press(screen.getByTestId('home-recent-result-match:x1-home'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/team-profile', params: { teamId: 't-home' } });
    await fireEvent.press(screen.getByTestId('home-recent-result-match:x1'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/match/[id]', params: { id: 'x1' } });
  });

  it('a tap opens its match page', async () => {
    mockResults = { status: 'ready', results: [pickup] };
    await render(<RecentResults refreshSignal={0} />);
    await fireEvent.press(screen.getByTestId('home-recent-result-match:x1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/match/[id]', params: { id: 'x1' } });
  });

  it('pull to refresh and coming back to Home reload it', async () => {
    mockResults = { status: 'ready', results: [pickup] };
    await render(<RecentResults refreshSignal={0} />);
    mockReload.mockClear();
    await screen.rerender(<RecentResults refreshSignal={1} />);
    expect(mockReload).toHaveBeenCalledTimes(1);
    await act(async () => mockFocus?.());
    expect(mockReload).toHaveBeenCalledTimes(2);
  });
});
