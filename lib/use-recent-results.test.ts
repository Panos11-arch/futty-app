import { renderHook, waitFor } from '@testing-library/react-native';

import { useRecentResults } from '@/lib/use-recent-results';

import { CYPRUS_LATE_KICKOFF, onPhoneIn, restorePhoneZone, ZONES_AND_SEASONS } from '../tests/phone-time-zone';

let mockFriendlies: unknown[] = [];
let mockFixtures: unknown[] = [];
let mockBookings: unknown[] = [];

jest.mock('@/lib/auth', () => {
  const auth = { user: { id: 'me' } };
  return { useAuth: () => auth };
});
jest.mock('@/lib/use-my-teams', () => {
  const teams = { status: 'ready', teams: [{ team: { id: 't1' } }] };
  return { useMyTeams: () => teams };
});
jest.mock('@/lib/friendly-matches', () => ({
  listFriendlyMatchesForTeams: () => Promise.resolve({ data: mockFriendlies, error: null }),
}));
jest.mock('@/lib/fixtures', () => ({
  listFixturesForTeams: () => Promise.resolve({ data: mockFixtures, error: null }),
}));
jest.mock('@/lib/supabase', () => {
  const query = {
    select: () => query,
    eq: () => query,
    not: () => query,
    order: () => query,
    limit: () => Promise.resolve({ data: mockBookings, error: null }),
  };
  return { supabase: { from: () => query } };
});

const teams = { home_team: { name: 'Tigers' }, away_team: { name: 'Lions' }, home_score: 2, away_score: 1 };

// League fixtures and bookings store a Cyprus day and time. playedAt must be the
// real instant, so every screen can show it in Cyprus time and the three kinds
// sort together, whatever zone the phone is in.
describe.each(ZONES_AND_SEASONS)('playedAt, phone on %s in %s', (zone, season) => {
  const played = CYPRUS_LATE_KICKOFF[season];
  beforeEach(() => {
    onPhoneIn(zone);
    mockFriendlies = [];
    mockFixtures = [];
    mockBookings = [];
  });
  afterEach(restorePhoneZone);

  async function results() {
    const { result } = await renderHook(() => useRecentResults());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    return (result.current as { results: { key: string; playedAt: string }[] }).results;
  }

  it('a league fixture: its Cyprus day and time as an instant', async () => {
    mockFixtures = [
      { id: 'f1', status: 'completed', scheduled_day: played.day, scheduled_time: played.time, ...teams },
    ];
    expect((await results())[0].playedAt).toBe(played.iso);
  });

  it('a booking: its Cyprus day and start time as an instant', async () => {
    mockBookings = [{ id: 'b1', booking_day: played.day, start_time: played.time, result_goals_for: 4, result_goals_against: 2 }];
    expect((await results())[0].playedAt).toBe(played.iso);
  });

  it('newest first across friendlies, fixtures and bookings', async () => {
    // A friendly 30 minutes after the fixture, a booking 30 minutes before it.
    const friendlyAt = new Date(new Date(played.iso).getTime() + 30 * 60000).toISOString();
    mockFriendlies = [{ id: 'm1', status: 'confirmed', post: { scheduled_at: friendlyAt }, ...teams }];
    mockFixtures = [
      { id: 'f1', status: 'completed', scheduled_day: played.day, scheduled_time: played.time, ...teams },
    ];
    mockBookings = [
      { id: 'b1', booking_day: played.day, start_time: '23:00:00', result_goals_for: 4, result_goals_against: 2 },
    ];
    expect((await results()).map((r) => r.key)).toEqual(['friendly:m1', 'league:f1', 'booking:b1']);
  });
});

// A10: Home finds each result's match from the row it came from.
describe('the source ids', () => {
  beforeEach(() => {
    mockFriendlies = [{ id: 'm1', status: 'confirmed', post: { scheduled_at: '2026-11-14T17:00:00.000Z' }, ...teams }];
    mockFixtures = [{ id: 'f1', status: 'completed', scheduled_day: '2026-11-13', scheduled_time: '19:00:00', ...teams }];
    mockBookings = [{ id: 'b1', booking_day: '2026-11-12', start_time: '19:00:00', result_goals_for: 4, result_goals_against: 2 }];
  });

  it('each result carries the id of its friendly, fixture or booking', async () => {
    const { result } = await renderHook(() => useRecentResults());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const rows = (result.current as { results: Record<string, unknown>[] }).results;
    expect(rows).toEqual([
      expect.objectContaining({ key: 'friendly:m1', friendlyMatchId: 'm1' }),
      expect.objectContaining({ key: 'league:f1', leagueFixtureId: 'f1' }),
      expect.objectContaining({ key: 'booking:b1', bookingId: 'b1' }),
    ]);
  });
});

// S22: the two teams behind "A x–y B", so each name can open its team page.
describe('the team ids', () => {
  const named = {
    home_team: { id: 'tiger-id', name: 'Tigers' },
    away_team: { id: 'lion-id', name: 'Lions' },
    home_score: 2,
    away_score: 1,
  };

  async function rows() {
    const { result } = await renderHook(() => useRecentResults());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    return (result.current as { results: Record<string, unknown>[] }).results;
  }

  it('a friendly and a fixture carry both team ids; a booking has none', async () => {
    mockFriendlies = [{ id: 'm1', status: 'confirmed', post: { scheduled_at: '2026-11-14T17:00:00.000Z' }, ...named }];
    mockFixtures = [{ id: 'f1', status: 'completed', scheduled_day: '2026-11-13', scheduled_time: '19:00:00', ...named }];
    mockBookings = [{ id: 'b1', booking_day: '2026-11-12', start_time: '19:00:00', result_goals_for: 4, result_goals_against: 2 }];
    const [friendly, fixture, booking] = await rows();
    expect(friendly).toEqual(
      expect.objectContaining({ homeTeamName: 'Tigers', homeTeamId: 'tiger-id', awayTeamName: 'Lions', awayTeamId: 'lion-id' })
    );
    expect(fixture).toEqual(
      expect.objectContaining({ homeTeamName: 'Tigers', homeTeamId: 'tiger-id', awayTeamName: 'Lions', awayTeamId: 'lion-id' })
    );
    expect(booking.homeTeamId).toBeUndefined();
    expect(booking.awayTeamId).toBeUndefined();
  });

  it('a team that is gone: "Unknown team" and no id', async () => {
    mockFriendlies = [];
    mockBookings = [];
    mockFixtures = [
      { id: 'f1', status: 'completed', scheduled_day: '2026-11-13', scheduled_time: '19:00:00', ...named, away_team: null },
    ];
    const [fixture] = await rows();
    expect(fixture).toEqual(expect.objectContaining({ homeTeamId: 'tiger-id', awayTeamName: 'Unknown team' }));
    expect(fixture.awayTeamId).toBeUndefined();
  });
});
