import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { RecentResults, RECENT_RESULTS_ASKED, RECENT_RESULTS_SHOWN } from '@/components/home/recent-results';
import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { darkPalette, lightPalette } from '@/constants/futty-theme';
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
  result: 'W',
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

  // Home polish (Panos, 11 December): one result on Home; it asks for 2 so
  // it knows whether «See all» has more to open.
  it('asks for the last 2 and shows 1', async () => {
    mockResults = { status: 'ready', results: [] };
    await render(<RecentResults refreshSignal={0} />);
    expect(RECENT_RESULTS_SHOWN).toBe(1);
    expect(RECENT_RESULTS_ASKED).toBe(2);
    expect(mockLimit).toBe(2);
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
    expect(row).toHaveTextContent(/Bibs\s*3 : 1\s*Non-bibs/);
    expect(row.props.accessibilityLabel).toBe('Bibs 3 : 1 Non-bibs, won, Pickup game · Sun 29 Nov');
    // The score sits in the same night score pill as Community and R4b.
    expect(screen.getByTestId('home-recent-result-match:x1-score')).toBeTruthy();
    expect(screen.getByText('Pickup game')).toBeTruthy();
    expect(screen.getByText('Sun 29 Nov')).toBeTruthy();
  });

  it.each([
    ['W', 'won'],
    ['D', 'drew'],
    ['L', 'lost'],
  ] as const)('%s: the player’s own result as a circle', async (letter, spoken) => {
    mockResults = { status: 'ready', results: [{ ...pickup, result: letter }] };
    await render(<RecentResults refreshSignal={0} />);
    expect(screen.getByText(letter)).toBeTruthy();
    expect(screen.getByTestId('form-chip').props.accessibilityLabel).toBe(spoken);
  });

  it('no circle for a team game the player isn’t known to have played in', async () => {
    const old: RecentResult = { ...pickup, key: 'friendly:f1', kind: 'friendly', matchId: undefined, matchKind: undefined, result: undefined };
    mockResults = { status: 'ready', results: [old] };
    await render(<RecentResults refreshSignal={0} />);
    expect(screen.getByTestId('home-recent-result-friendly:f1')).toBeTruthy();
    expect(screen.getByText('Friendly')).toBeTruthy();
    expect(screen.queryByTestId('form-chip')).toBeNull();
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

// Home polish (Panos, 11 December): only the latest result, and «See all»
// (Your activity → Matches) when there is more than one.
describe('Home "Recent results": one card and See all (Home polish, 11 December)', () => {
  const second: RecentResult = { ...pickup, key: 'match:x2', matchId: 'x2', playedAt: '2026-11-22T17:00:00.000Z' };

  beforeEach(() => jest.mocked(router.push).mockClear());

  it('0 results: hidden, no See all', async () => {
    mockResults = { status: 'ready', results: [] };
    await render(<RecentResults refreshSignal={0} />);
    expect(screen.queryByRole('button', { name: 'See all' })).toBeNull();
  });

  it('1 result: one card, no See all', async () => {
    mockResults = { status: 'ready', results: [pickup] };
    await render(<RecentResults refreshSignal={0} />);
    expect(screen.getByTestId('home-recent-result-match:x1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all' })).toBeNull();
  });

  it('2 results: only the latest, and See all opens Your activity → Matches', async () => {
    mockResults = { status: 'ready', results: [pickup, second] };
    await render(<RecentResults refreshSignal={0} />);
    expect(screen.getByTestId('home-recent-result-match:x1')).toBeTruthy();
    expect(screen.queryByTestId('home-recent-result-match:x2')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
    expect(router.push).toHaveBeenCalledWith('/account/activity/matches');
  });

  // Spec 15 section 0.2.1: the section in leagues, on small things only.
  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('%s: a leagues circle on the header and a leagues hairline on the card', async (appearance, palette) => {
    mockResults = { status: 'ready', results: [pickup] };
    await render(withTheme(<RecentResults refreshSignal={0} />, { appearance }));
    const hidden = { includeHiddenElements: true };
    expect(flatStyle(screen.getByTestId('section-header-icon', hidden)).backgroundColor).toBe(palette.featureLeaguesSoft);
    expect(screen.getByTestId('icon-doc.text.fill', hidden)).toBeTruthy();
    expect(flatStyle(screen.getByTestId('home-recent-results-card'))).toMatchObject({
      backgroundColor: palette.surface,
      borderColor: palette.featureLeaguesLine,
    });
  });
});
