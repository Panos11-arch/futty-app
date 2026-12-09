import { fetchBookingLaRouletaConfirmed, fetchLaRouletaGames, liveRound, mapLaRouletaGames, pitchName, roundsOf, roundTiming } from './la-rouleta-games';

const mockRpc = jest.fn();
const mockFrom: unknown[][] = [];
let mockRow: { data: unknown; error: unknown } = { data: null, error: null };
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (table: string) => {
      mockFrom.push(['from', table]);
      const q = {
        select: (...a: unknown[]) => (mockFrom.push(['select', ...a]), q),
        eq: (...a: unknown[]) => (mockFrom.push(['eq', ...a]), q),
        maybeSingle: () => Promise.resolve(mockRow),
      };
      return q;
    },
  },
}));

const KICKOFF = Date.parse('2026-12-12T16:00:00Z');
const at = (mins: number) => new Date(KICKOFF + mins * 60000).toISOString();

const side = (slot: number) => ({ slot, team_id: `team-${slot}`, name: `Team ${slot}` });

function rawGame(no: number, round: number, pitch: number, home: number | null, away: number | null, extra: object = {}) {
  return {
    game_no: no,
    round,
    stage: round < 4 ? 'group' : no === 7 ? 'final' : 'third',
    pitch,
    kickoff_at: at(30 * (round - 1)),
    ends_at: at(30 * round),
    match_id: home ? `match-${no}` : null,
    match_status: home ? 'scheduled' : null,
    home: home ? side(home) : null,
    away: away ? side(away) : null,
    score: null,
    ...extra,
  };
}

const RAW = {
  booking_id: 'booking-1',
  status: 'confirmed',
  kickoff_at: at(0),
  venue_name: 'Arena',
  pitches: [
    { number: 1, pitch_id: 'p1', name: 'Pitch A' },
    { number: 2, pitch_id: 'p2', name: 'Pitch B' },
  ],
  finals_filled: false,
  waiting_for_scores: true,
  my_team_ids: ['team-1'],
  games: [
    rawGame(1, 1, 1, 1, 2, { score: { a: 2, b: 1, pens_a: null, pens_b: null, confirmed: true } }),
    rawGame(2, 1, 2, 3, 4, { score: { a: 0, b: 0, pens_a: null, pens_b: null, confirmed: false } }),
    rawGame(3, 2, 1, 1, 3),
    rawGame(4, 2, 2, 2, 4),
    rawGame(5, 3, 1, 1, 4),
    rawGame(6, 3, 2, 2, 3),
    rawGame(7, 4, 1, null, null),
    rawGame(8, 4, 2, null, null),
  ],
  table: [
    { position: 1, slot: 1, team_id: 'team-1', name: 'Team 1', played: 1, won: 1, drawn: 0, lost: 0, goals_for: 2, goals_against: 1, goal_difference: 1, points: 3 },
  ],
};

describe('mapLaRouletaGames', () => {
  it('reshapes the server answer', () => {
    const g = mapLaRouletaGames(RAW);
    expect(g.bookingId).toBe('booking-1');
    expect(g.status).toBe('confirmed');
    expect(g.venueName).toBe('Arena');
    expect(g.pitches).toEqual([
      { number: 1, name: 'Pitch A' },
      { number: 2, name: 'Pitch B' },
    ]);
    expect(g.waitingForScores).toBe(true);
    expect(g.finalsFilled).toBe(false);
    expect(g.myTeamIds).toEqual(['team-1']);
    expect(g.games).toHaveLength(8);
    expect(g.games[0]).toEqual({
      gameNo: 1,
      round: 1,
      stage: 'group',
      pitch: 1,
      kickoffAt: at(0),
      endsAt: at(30),
      matchId: 'match-1',
      matchStatus: 'scheduled',
      home: { slot: 1, teamId: 'team-1', name: 'Team 1' },
      away: { slot: 2, teamId: 'team-2', name: 'Team 2' },
      score: { a: 2, b: 1, pensA: null, pensB: null, confirmed: true },
    });
    expect(g.games[1].score?.confirmed).toBe(false);
    expect(g.games[6]).toMatchObject({ stage: 'final', home: null, away: null, matchId: null, score: null });
    expect(g.table[0]).toEqual({
      position: 1,
      slot: 1,
      teamId: 'team-1',
      name: 'Team 1',
      played: 1,
      won: 1,
      drawn: 0,
      lost: 0,
      goalsFor: 2,
      goalsAgainst: 1,
      goalDifference: 1,
      points: 3,
    });
  });

  it('keeps penalties', () => {
    const raw = { ...RAW, games: [rawGame(7, 4, 1, 1, 4, { score: { a: 1, b: 1, pens_a: 3, pens_b: 2, confirmed: true } })] };
    expect(mapLaRouletaGames(raw).games[0].score).toEqual({ a: 1, b: 1, pensA: 3, pensB: 2, confirmed: true });
  });

  it('copes with empty lists', () => {
    const g = mapLaRouletaGames({ booking_id: 'b', status: 'open', kickoff_at: at(0), games: null, table: null, pitches: null });
    expect(g.games).toEqual([]);
    expect(g.table).toEqual([]);
    expect(g.pitches).toEqual([]);
    expect(g.myTeamIds).toEqual([]);
  });
});

describe('fetchLaRouletaGames', () => {
  beforeEach(() => mockRpc.mockReset());

  it('reads la_rouleta_games_view with the booking id only', async () => {
    mockRpc.mockResolvedValue({ data: RAW, error: null });
    const r = await fetchLaRouletaGames('booking-1');
    expect(mockRpc).toHaveBeenCalledWith('la_rouleta_games_view', { p_booking_id: 'booking-1' });
    expect(r.error).toBeNull();
    expect(r.games?.games).toHaveLength(8);
  });

  it('passes the server error on', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    expect(await fetchLaRouletaGames('x')).toEqual({ games: null, error: 'not_found' });
  });
});

describe('rounds and the live round', () => {
  const rounds = roundsOf(mapLaRouletaGames(RAW).games);

  it('groups the games by round, pitch 1 first', () => {
    expect(rounds.map((r) => r.round)).toEqual([1, 2, 3, 4]);
    expect(rounds[3].games.map((g) => g.stage)).toEqual(['final', 'third']);
    expect(rounds[0].kickoffAt).toBe(at(0));
    expect(rounds[0].endsAt).toBe(at(30));
  });

  it('before kickoff: round 1 is next, nothing live', () => {
    const now = KICKOFF - 60000;
    expect(liveRound(rounds, now)).toBeNull();
    expect(roundTiming(rounds, 1, now)).toBe('next');
    expect(roundTiming(rounds, 2, now)).toBe('later');
  });

  it('14 minutes into round 2', () => {
    const now = KICKOFF + (30 + 13) * 60000 + 5000;
    expect(liveRound(rounds, now)).toEqual({ round: 2, minute: 14 });
    expect(roundTiming(rounds, 1, now)).toBe('done');
    expect(roundTiming(rounds, 2, now)).toBe('live');
    expect(roundTiming(rounds, 3, now)).toBe('next');
    expect(roundTiming(rounds, 4, now)).toBe('later');
  });

  it('the first minute of the finals', () => {
    expect(liveRound(rounds, KICKOFF + 90 * 60000)).toEqual({ round: 4, minute: 1 });
  });

  it('after the last game: all done', () => {
    const now = KICKOFF + 120 * 60000;
    expect(liveRound(rounds, now)).toBeNull();
    expect(rounds.map((r) => roundTiming(rounds, r.round, now))).toEqual(['done', 'done', 'done', 'done']);
    expect(roundTiming(rounds, 9, now)).toBe('later');
  });

  it('names the pitch', () => {
    const { pitches } = mapLaRouletaGames(RAW);
    expect(pitchName(pitches, 2)).toBe('Pitch B');
    expect(pitchName(pitches, 3)).toBeNull();
  });
});

describe('fetchBookingLaRouletaConfirmed', () => {
  it('true once confirmed, false before and for any other booking', async () => {
    mockRow = { data: { confirmed_at: '2026-12-11T16:00:00Z' }, error: null };
    await expect(fetchBookingLaRouletaConfirmed('b1')).resolves.toEqual({ confirmed: true, error: null });
    expect(mockFrom.slice(0, 3)).toEqual([
      ['from', 'la_rouleta_bookings'],
      ['select', 'confirmed_at'],
      ['eq', 'booking_id', 'b1'],
    ]);
    mockRow = { data: { confirmed_at: null }, error: null };
    await expect(fetchBookingLaRouletaConfirmed('b1')).resolves.toEqual({ confirmed: false, error: null });
    mockRow = { data: null, error: null };
    await expect(fetchBookingLaRouletaConfirmed('b2')).resolves.toEqual({ confirmed: false, error: null });
    mockRow = { data: null, error: { message: 'down' } };
    await expect(fetchBookingLaRouletaConfirmed('b2')).resolves.toEqual({ confirmed: false, error: 'down' });
  });
});
