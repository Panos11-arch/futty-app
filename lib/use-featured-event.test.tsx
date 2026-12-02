import { act, renderHook, waitFor } from '@testing-library/react-native';

import type { League } from '@/lib/leagues';
import type { TournamentHeader } from '@/lib/match/tournament-api';
import { useFeaturedEvent } from '@/lib/use-featured-event';

type ListState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; [key: string]: unknown };

let mockLeagues: ListState = { status: 'loading' };
let mockTournaments: ListState = { status: 'loading' };
const mockReloadLeagues = jest.fn();
const mockReloadTournaments = jest.fn();
const mockGetTournament = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-leagues', () => ({ useLeagues: () => ({ ...mockLeagues, reload: mockReloadLeagues }) }));
jest.mock('@/lib/match/use-tournament', () => ({
  useTournaments: () => ({ ...mockTournaments, reload: mockReloadTournaments }),
}));
jest.mock('@/lib/match/tournament-api', () => ({
  getTournament: (...args: unknown[]) => mockGetTournament(...args),
}));

const league: League = {
  id: 'l1',
  name: 'Limassol League',
  format: '5-a-side',
  scope: 'Limassol',
  stage: 'signup',
  start_date: '2026-12-05',
  season_weeks: 10,
  capacity: 16,
  parent_league_id: null,
};

const cup = (over: Partial<TournamentHeader> = {}): TournamentHeader => ({
  id: 't1',
  name: 'Nuevo Campo Cup',
  area: 'Limassol',
  country: 'Cyprus',
  format: '5-a-side',
  status: 'registration',
  comingSoon: false,
  signUp: 'open',
  startDate: '2026-12-12',
  endDate: null,
  venueId: null,
  venueName: null,
  maxTeams: 16,
  teamsCount: 3,
  entryFeeCents: 1200,
  championTeamId: null,
  ...over,
});
const soon = cup({ id: 'soon', status: 'coming_soon', comingSoon: true, signUp: 'not_open' });

// 12:00 on 27 November in Cyprus.
const now = () => new Date('2026-11-27T10:00:00Z');

describe('useFeaturedEvent (S10B: tournaments, then leagues)', () => {
  beforeEach(() => {
    mockLeagues = { status: 'ready', leagues: [league] };
    mockTournaments = { status: 'ready', tournaments: [] };
    mockGetTournament.mockReset();
    mockReloadLeagues.mockClear();
    mockReloadTournaments.mockClear();
  });

  it('loading while either list loads', async () => {
    mockTournaments = { status: 'loading' };
    const a = await renderHook(() => useFeaturedEvent(now));
    expect(a.result.current.status).toBe('loading');
    mockTournaments = { status: 'ready', tournaments: [] };
    mockLeagues = { status: 'loading' };
    const b = await renderHook(() => useFeaturedEvent(now));
    expect(b.result.current.status).toBe('loading');
  });

  it('no tournaments: the league, as before', async () => {
    const { result } = await renderHook(() => useFeaturedEvent(now));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ status: 'ready', event: { kind: 'league', id: 'l1' } });
  });

  // One sign-up status (Panos, 1 December): the list's signUp field, the same
  // one the tournament page shows. No second read per tournament.
  it('features a sign-up open tournament from the list alone', async () => {
    mockTournaments = { status: 'ready', tournaments: [cup(), soon] };
    const { result } = await renderHook(() => useFeaturedEvent(now));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ event: { kind: 'tournament', id: 't1', signUp: 'open' } });
    expect(mockGetTournament).not.toHaveBeenCalled();
  });

  it('sign-up closed: not featured; the Coming soon one instead', async () => {
    mockTournaments = { status: 'ready', tournaments: [cup({ signUp: 'closed' }), soon] };
    const { result } = await renderHook(() => useFeaturedEvent(now));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ event: { id: 'soon', signUp: 'not_open' } });
  });

  it('the tournament list fails: the league is still featured', async () => {
    mockTournaments = { status: 'error', message: 'list_tournaments failed' };
    const { result } = await renderHook(() => useFeaturedEvent(now));
    expect(result.current).toMatchObject({ status: 'ready', event: { kind: 'league', id: 'l1' } });
  });

  it('both lists fail: an error, so the card is hidden', async () => {
    mockTournaments = { status: 'error', message: 'list_tournaments failed' };
    mockLeagues = { status: 'error', message: 'leagues failed' };
    const { result } = await renderHook(() => useFeaturedEvent(now));
    expect(result.current).toMatchObject({ status: 'error', message: 'leagues failed' });
  });

  it('the league list fails with no tournament to show: an error', async () => {
    mockLeagues = { status: 'error', message: 'leagues failed' };
    const { result } = await renderHook(() => useFeaturedEvent(now));
    await waitFor(() => expect(result.current.status).toBe('error'));
  });

  it('the league list fails but a tournament is there: the tournament (it comes first anyway)', async () => {
    mockLeagues = { status: 'error', message: 'leagues failed' };
    mockTournaments = { status: 'ready', tournaments: [soon] };
    const { result } = await renderHook(() => useFeaturedEvent(now));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ event: { kind: 'tournament', id: 'soon' } });
  });

  it('reload loads the leagues and the tournaments again', async () => {
    mockTournaments = { status: 'ready', tournaments: [cup()] };
    const { result } = await renderHook(() => useFeaturedEvent(now));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => result.current.reload());
    expect(mockReloadLeagues).toHaveBeenCalledTimes(1);
    expect(mockReloadTournaments).toHaveBeenCalledTimes(1);
  });
});
