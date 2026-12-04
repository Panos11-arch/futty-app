import { renderHook, waitFor } from '@testing-library/react-native';

import { resultKindLabel, resultLine, useRecentResults, type RecentResult } from '@/lib/use-recent-results';

import { CYPRUS_LATE_KICKOFF, onPhoneIn, restorePhoneZone, ZONES_AND_SEASONS } from '../tests/phone-time-zone';

let mockFriendlies: unknown[] = [];
let mockFixtures: unknown[] = [];
/** player_recent_matches rows: the server's view holds only confirmed matches the player played in. */
let mockMatches: unknown[] = [];
let mockMatchesError: { message: string } | null = null;
let mockLinks = { friendly: new Map<string, string>(), league: new Map<string, string>() };
let mockLinkCalls: unknown[] = [];
let mockCalls: unknown[][] = [];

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
jest.mock('@/lib/match/results-api', () => ({
  findMatchLinks: (candidates: unknown) => {
    mockLinkCalls.push(candidates);
    return Promise.resolve({
      links: { byBookingId: new Map(), byFriendlyMatchId: mockLinks.friendly, byLeagueFixtureId: mockLinks.league },
      error: null,
    });
  },
}));
jest.mock('@/lib/supabase', () => {
  const query: Record<string, (...args: unknown[]) => unknown> = {};
  for (const method of ['select', 'eq', 'is', 'not', 'order']) {
    query[method] = (...args: unknown[]) => {
      mockCalls.push([method, ...args]);
      return query;
    };
  }
  query.limit = (...args: unknown[]) => {
    mockCalls.push(['limit', ...args]);
    return Promise.resolve({ data: mockMatchesError ? null : mockMatches, error: mockMatchesError });
  };
  return {
    supabase: {
      from: (table: string) => {
        mockCalls.push(['from', table]);
        return query;
      },
    },
  };
});

const teams = { home_team: { name: 'Tigers' }, away_team: { name: 'Lions' }, home_score: 2, away_score: 1 };

function matchRow(over: Record<string, unknown> = {}) {
  return {
    match_id: 'x1',
    kickoff_at: '2026-11-29T17:00:00.000Z',
    kind: 'pickup',
    label: 'Bibs',
    opponent_label: 'Non-bibs',
    team_id: null,
    opponent_team_id: null,
    goals_for: 3,
    goals_against: 1,
    ...over,
  };
}

beforeEach(() => {
  mockFriendlies = [];
  mockFixtures = [];
  mockMatches = [];
  mockMatchesError = null;
  mockLinks = { friendly: new Map(), league: new Map() };
  mockLinkCalls = [];
  mockCalls = [];
});

async function load(limit?: number) {
  const { result } = await renderHook(() => useRecentResults(limit));
  await waitFor(() => expect(result.current.status).not.toBe('loading'));
  return result.current;
}

async function results(limit?: number) {
  const state = await load(limit);
  expect(state.status).toBe('ready');
  return (state as { results: RecentResult[] }).results;
}

// Decided by Panos, 30 November: results come from the match system.
describe('the match system', () => {
  it('reads the player\'s confirmed matches (player_recent_matches), never venue_bookings', async () => {
    await results(3);
    expect(mockCalls).toContainEqual(['from', 'player_recent_matches']);
    expect(mockCalls).toContainEqual(['eq', 'profile_id', 'me']);
    // A forfeit has no score to show.
    expect(mockCalls).toContainEqual(['is', 'forfeit_side', null]);
    expect(mockCalls).toContainEqual(['order', 'kickoff_at', { ascending: false }]);
    expect(mockCalls).toContainEqual(['limit', 3]);
    expect(mockCalls).not.toContainEqual(['from', 'venue_bookings']);
  });

  it('a pickup the booker logged shows at once, from the player\'s side, opening its match', async () => {
    mockMatches = [matchRow()];
    expect(await results()).toEqual([
      {
        key: 'match:x1',
        kind: 'match',
        matchId: 'x1',
        matchKind: 'pickup',
        homeTeamName: 'Bibs',
        awayTeamName: 'Non-bibs',
        homeTeamId: undefined,
        awayTeamId: undefined,
        homeScore: 3,
        awayScore: 1,
        playedAt: '2026-11-29T17:00:00.000Z',
      },
    ]);
  });

  it('a named game carries its two teams', async () => {
    mockMatches = [
      matchRow({ kind: 'named', label: 'Tigers', opponent_label: 'Lions', team_id: 'tiger-id', opponent_team_id: 'lion-id' }),
    ];
    const [named] = await results();
    expect(named).toEqual(
      expect.objectContaining({ matchKind: 'named', homeTeamName: 'Tigers', homeTeamId: 'tiger-id', awayTeamId: 'lion-id' })
    );
  });

  it('a row without a score never shows', async () => {
    mockMatches = [matchRow({ goals_for: null, goals_against: null })];
    expect(await results()).toEqual([]);
  });

  it('a failed read is an error', async () => {
    mockMatchesError = { message: 'boom' };
    expect(await load()).toEqual(expect.objectContaining({ status: 'error', message: 'boom' }));
  });
});

describe('no duplicates', () => {
  it('a friendly or fixture that is also a match shows once, as the match', async () => {
    mockFriendlies = [{ id: 'fr1', status: 'confirmed', post: { scheduled_at: '2026-11-14T17:00:00.000Z' }, ...teams }];
    mockFixtures = [{ id: 'lf1', status: 'completed', scheduled_day: '2026-11-13', scheduled_time: '19:00:00', ...teams }];
    mockLinks = { friendly: new Map([['fr1', 'x-fr']]), league: new Map([['lf1', 'x-lf']]) };
    mockMatches = [
      matchRow({ match_id: 'x-fr', kind: 'named', kickoff_at: '2026-11-14T17:00:00.000Z' }),
      matchRow({ match_id: 'x-lf', kind: 'named', kickoff_at: '2026-11-13T17:00:00.000Z' }),
    ];
    expect((await results()).map((r) => r.key)).toEqual(['match:x-fr', 'match:x-lf']);
    expect(mockLinkCalls).toEqual([{ friendlyMatchIds: ['fr1'], leagueFixtureIds: ['lf1'] }]);
  });

  it('a friendly or fixture from before the match system stays', async () => {
    mockFriendlies = [{ id: 'fr1', status: 'confirmed', post: { scheduled_at: '2026-11-14T17:00:00.000Z' }, ...teams }];
    expect(await results()).toEqual([expect.objectContaining({ key: 'friendly:fr1', kind: 'friendly', friendlyMatchId: 'fr1' })]);
  });
});

it('newest first across matches, friendlies and fixtures, cut to the limit', async () => {
  mockMatches = [
    matchRow({ match_id: 'x2', kickoff_at: '2026-11-29T17:00:00.000Z' }),
    matchRow({ match_id: 'x1', kickoff_at: '2026-11-10T17:00:00.000Z' }),
  ];
  mockFriendlies = [{ id: 'fr1', status: 'confirmed', post: { scheduled_at: '2026-11-20T17:00:00.000Z' }, ...teams }];
  mockFixtures = [{ id: 'lf1', status: 'completed', scheduled_day: '2026-11-15', scheduled_time: '19:00:00', ...teams }];
  expect((await results()).map((r) => r.key)).toEqual(['match:x2', 'friendly:fr1', 'league:lf1', 'match:x1']);
  expect((await results(2)).map((r) => r.key)).toEqual(['match:x2', 'friendly:fr1']);
});

// League fixtures store a Cyprus day and time. playedAt must be the real
// instant, so every screen can show it in Cyprus time and the kinds sort
// together, whatever zone the phone is in.
describe.each(ZONES_AND_SEASONS)('playedAt, phone on %s in %s', (zone, season) => {
  const played = CYPRUS_LATE_KICKOFF[season];
  beforeEach(() => onPhoneIn(zone));
  afterEach(restorePhoneZone);

  it('a league fixture: its Cyprus day and time as an instant', async () => {
    mockFixtures = [{ id: 'f1', status: 'completed', scheduled_day: played.day, scheduled_time: played.time, ...teams }];
    expect((await results())[0].playedAt).toBe(played.iso);
  });

  it('a match: its kickoff instant as the server gave it', async () => {
    mockMatches = [matchRow({ kickoff_at: played.iso })];
    expect((await results())[0].playedAt).toBe(played.iso);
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

  it('a friendly and a fixture carry both team ids', async () => {
    mockFriendlies = [{ id: 'm1', status: 'confirmed', post: { scheduled_at: '2026-11-14T17:00:00.000Z' }, ...named }];
    mockFixtures = [{ id: 'f1', status: 'completed', scheduled_day: '2026-11-13', scheduled_time: '19:00:00', ...named }];
    const [friendly, fixture] = await results();
    for (const row of [friendly, fixture]) {
      expect(row).toEqual(
        expect.objectContaining({ homeTeamName: 'Tigers', homeTeamId: 'tiger-id', awayTeamName: 'Lions', awayTeamId: 'lion-id' })
      );
    }
  });

  it('a team that is gone: "Unknown team" and no id', async () => {
    mockFixtures = [
      { id: 'f1', status: 'completed', scheduled_day: '2026-11-13', scheduled_time: '19:00:00', ...named, away_team: null },
    ];
    const [fixture] = await results();
    expect(fixture).toEqual(expect.objectContaining({ homeTeamId: 'tiger-id', awayTeamName: 'Unknown team' }));
    expect(fixture.awayTeamId).toBeUndefined();
  });
});

describe('words', () => {
  it('the kind of game', () => {
    expect(resultKindLabel({ kind: 'match', matchKind: 'pickup' })).toBe('Pickup game');
    expect(resultKindLabel({ kind: 'match', matchKind: 'named' })).toBe('Team game');
    expect(resultKindLabel({ kind: 'friendly' })).toBe('Friendly');
    expect(resultKindLabel({ kind: 'league' })).toBe('League');
  });

  it('the score line', () => {
    expect(resultLine({ homeTeamName: 'Bibs', homeScore: 3, awayScore: 1, awayTeamName: 'Non-bibs' })).toBe('Bibs 3 : 1 Non-bibs');
  });
});
