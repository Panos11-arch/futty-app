import {
  castMotmVote,
  getFormationPresets,
  getMatchPage,
  getMatchRoster,
  getMyMotmVotes,
  setMatchLineup,
} from '@/lib/match/page-api';
import { mockMatchPage } from '@/lib/match/mock';

type Call = [string, ...unknown[]];
let mockCalls: Call[] = [];
/** Answers by table or function name. */
let mockAnswers: Record<string, { data: unknown; error: unknown }> = {};

jest.mock('@/lib/supabase', () => {
  const query = (name: string) => {
    const q: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'order']) {
      q[method] = (...args: unknown[]) => {
        mockCalls.push([method, ...args]);
        return q;
      };
    }
    q.then = (resolve: (r: unknown) => unknown) => resolve(mockAnswers[name] ?? { data: null, error: null });
    return q;
  };
  return {
    supabase: {
      from: (table: string) => {
        mockCalls.push(['from', table]);
        return query(table);
      },
      rpc: (fn: string, args: unknown) => {
        mockCalls.push(['rpc', fn, args]);
        return query(fn);
      },
    },
  };
});

beforeEach(() => {
  mockCalls = [];
  mockAnswers = {};
});

describe('getMatchPage', () => {
  it('asks get_match_page with the match id', async () => {
    const page = mockMatchPage();
    mockAnswers.get_match_page = { data: page, error: null };
    await expect(getMatchPage('m1')).resolves.toEqual({ page, error: null });
    expect(mockCalls).toContainEqual(['rpc', 'get_match_page', { p_match_id: 'm1' }]);
  });

  it('match_not_found is "no page", not an error', async () => {
    mockAnswers.get_match_page = { data: null, error: { message: 'match_not_found' } };
    await expect(getMatchPage('m1')).resolves.toEqual({ page: null, error: null });
  });

  it('anything else is an error', async () => {
    mockAnswers.get_match_page = { data: null, error: { message: 'boom' } };
    await expect(getMatchPage('m1')).resolves.toEqual({ page: null, error: { message: 'boom' } });
  });
});

describe('getMatchRoster', () => {
  // What the three reads (match_players, match_attendance, get_public_profiles)
  // gave before step A, now in one get_match_roster answer.
  const players = [
    { id: 'p1', side: 'a', profile_id: 'u1', guest_name: null, left_at: null },
    { id: 'p2', side: 'a', profile_id: null, guest_name: 'Kostas', left_at: null },
    { id: 'p3', side: 'b', profile_id: 'u3', guest_name: null, left_at: '2026-11-14T17:00:00Z' },
  ];
  const profiles = [
    { id: 'u1', username: 'one', full_name: 'User One', avatar_style: 'kit', avatar_kit_colour: 'kitSky', avatar_number: 3 },
    { id: 'u3', username: 'three', full_name: null },
  ];

  it('joins the squad, check-ins and public names in one call; guests keep their name', async () => {
    mockAnswers.get_match_roster = { data: { players, checkedIn: ['u1'], profiles }, error: null };
    const { roster, error } = await getMatchRoster('m1');
    expect(error).toBeNull();
    expect(roster).toEqual([
      { id: 'p1', side: 'a', profileId: 'u1', guestName: null, name: 'User One', leftAt: null, checkedIn: true, kit: { colour: 'kitSky', number: 3 } },
      { id: 'p2', side: 'a', profileId: null, guestName: 'Kostas', name: 'Kostas', leftAt: null, checkedIn: false, kit: null },
      { id: 'p3', side: 'b', profileId: 'u3', guestName: null, name: 'three', leftAt: '2026-11-14T17:00:00Z', checkedIn: false, kit: null },
    ]);
    expect(mockCalls).toEqual([['rpc', 'get_match_roster', { p_match_id: 'm1' }]]);
  });

  it('a player with no public row is "Player"', async () => {
    mockAnswers.get_match_roster = { data: { players: [players[0]], checkedIn: [], profiles: [] }, error: null };
    const { roster } = await getMatchRoster('m1');
    expect(roster).toEqual([
      { id: 'p1', side: 'a', profileId: 'u1', guestName: null, name: 'Player', leftAt: null, checkedIn: false, kit: null },
    ]);
  });

  it('a match the viewer cannot see: an empty squad', async () => {
    mockAnswers.get_match_roster = { data: { players: [], checkedIn: [], profiles: [] }, error: null };
    await expect(getMatchRoster('m1')).resolves.toEqual({ roster: [], error: null });
  });

  it('an error is returned', async () => {
    mockAnswers.get_match_roster = { data: null, error: { message: 'denied' } };
    await expect(getMatchRoster('m1')).resolves.toEqual({ roster: [], error: { message: 'denied' } });
  });
});

it('getFormationPresets reads the presets for that many players, in order', async () => {
  mockAnswers.match_formation_presets = { data: [{ formation: '2-2-1' }, { formation: '3-1-1' }], error: null };
  await expect(getFormationPresets(6)).resolves.toEqual({ formations: ['2-2-1', '3-1-1'], error: null });
  expect(mockCalls).toContainEqual(['eq', 'players_per_side', 6]);
  expect(mockCalls).toContainEqual(['order', 'sort']);
});

describe('getMyMotmVotes: Home vote card', () => {
  it('asks get_my_motm_votes and returns its games', async () => {
    const vote = { matchId: 'm1', kickoffAt: '2026-11-30T15:00:00Z', labelA: 'Bibs', labelB: 'Non-bibs', closesAt: '2026-12-01T16:00:00Z' };
    mockAnswers.get_my_motm_votes = { data: [vote], error: null };
    await expect(getMyMotmVotes()).resolves.toEqual({ votes: [vote], error: null });
    expect(mockCalls).toContainEqual(['rpc', 'get_my_motm_votes', undefined]);
  });

  it('nothing is an empty list; an error is returned', async () => {
    mockAnswers.get_my_motm_votes = { data: null, error: null };
    await expect(getMyMotmVotes()).resolves.toEqual({ votes: [], error: null });
    mockAnswers.get_my_motm_votes = { data: null, error: { message: 'boom' } };
    await expect(getMyMotmVotes()).resolves.toEqual({ votes: [], error: { message: 'boom' } });
  });
});

describe('writes send ids only', () => {
  it('cast_motm_vote', () => {
    castMotmVote('m1', 'p2');
    expect(mockCalls).toContainEqual(['rpc', 'cast_motm_vote', { p_match_id: 'm1', p_nominee_player_id: 'p2' }]);
  });

  it('set_match_lineup', () => {
    setMatchLineup('m1', 'a', '2-2', { gk: 'p1', d1: null });
    expect(mockCalls).toContainEqual([
      'rpc',
      'set_match_lineup',
      { p_match_id: 'm1', p_side: 'a', p_formation: '2-2', p_positions: { gk: 'p1', d1: null } },
    ]);
  });
});
