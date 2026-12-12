import {
  answerOpponentOffer,
  answerWithinText,
  browseFiltersLabel,
  daysText,
  hhmm,
  lookingComplete,
  lookingSummary,
  lookingTeamLine,
  browseLookingTeams,
  fetchCityCentres,
  fetchEligibleOpponentBookings,
  fetchLookingForGames,
  fetchMyOpenOpponentOffers,
  fetchOpponentOffer,
  fetchOpponentRequestStatus,
  fetchTeamLevel,
  fetchTeamLevelFormat,
  levelText,
  opponentErrorLine,
  OPPONENT_ERROR_CODES,
  requestOpponent,
  setLookingForGames,
  setMySideATeam,
  shareText,
  sideBAcceptLabel,
  sideBWays,
  stopLooking,
  widenOpponentSearch,
  type OpponentOffer,
} from '@/lib/match/opponent';

type Call = [string, ...unknown[]];
let mockCalls: Call[] = [];
let mockAnswers: Record<string, { data: unknown; error: unknown }> = {};

jest.mock('@/lib/supabase', () => {
  const query = (name: string) => {
    const q: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'order', 'maybeSingle']) {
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

const status = {
  status: 'offered',
  booking_id: 'b1',
  request_id: 'r1',
  level_band: 1,
  closed_reason: null,
  offer_id: 'o1',
  offer_status: 'open',
  expires_at: '2026-12-01T18:00:00Z',
};

const offerRow = {
  id: 'o1',
  status: 'open',
  expires_at: '2026-12-01T18:00:00Z',
  my_side: 'b',
  booking_id: 'b1',
  kickoff_at: '2026-12-03T18:00:00Z',
  format: '5-a-side',
  losers_pay: false,
  venue_name: 'Arena',
  pitch_names: ['Pitch 2'],
  team_a: { id: 'ta', name: 'Lions', kit_colour: null, city: 'Limassol', level: 6.2, provisional: false, rank: 14 },
  team_b: { id: 'tb', name: 'United', kit_colour: 'kitBlue', city: null, level: '6.8', provisional: true, rank: null },
  other_form: ['W', 'W', 'D', 'L', 'W'],
  other_members: [{ id: 'p1', name: 'Andreas' }],
  your_share: { kind: 'per_player', amount_cents: 480 },
  a_accepted: false,
  b_accepted: false,
  can_answer: true,
};

describe('search calls', () => {
  it('request_opponent sends the booking id and returns the status', async () => {
    mockAnswers.request_opponent = { data: status, error: null };
    await expect(requestOpponent('b1')).resolves.toEqual({ request: status });
    expect(mockCalls).toContainEqual(['rpc', 'request_opponent', { p_booking_id: 'b1' }]);
  });

  it('request_opponent refusals come back as one line', async () => {
    mockAnswers.request_opponent = { data: null, error: { message: 'no_side_a_team' } };
    await expect(requestOpponent('b1')).resolves.toEqual({ error: 'Choose the team you play as first.', code: 'no_side_a_team' });
  });

  it('widen_opponent_search sends the booking id', async () => {
    mockAnswers.widen_opponent_search = { data: { ...status, level_band: 2 }, error: null };
    await expect(widenOpponentSearch('b1')).resolves.toEqual({ request: { ...status, level_band: 2 } });
    expect(mockCalls).toContainEqual(['rpc', 'widen_opponent_search', { p_booking_id: 'b1' }]);
  });

  it('widen with no search running', async () => {
    mockAnswers.widen_opponent_search = { data: null, error: { message: 'no_search' } };
    await expect(widenOpponentSearch('b1')).resolves.toEqual({ error: 'No search running. Start a new one.', code: 'no_search' });
  });

  it('opponent_request_status loads, and throws its line on error', async () => {
    mockAnswers.opponent_request_status = { data: { status: 'none', booking_id: 'b1' }, error: null };
    await expect(fetchOpponentRequestStatus('b1')).resolves.toEqual({ status: 'none', booking_id: 'b1' });
    mockAnswers.opponent_request_status = { data: null, error: { message: 'not_your_booking' } };
    await expect(fetchOpponentRequestStatus('b1')).rejects.toThrow("That's not your booking.");
  });
});

describe('offers', () => {
  it('opponent_offer_detail: levels become numbers', async () => {
    mockAnswers.opponent_offer_detail = { data: offerRow, error: null };
    const offer = await fetchOpponentOffer('o1');
    expect(mockCalls).toContainEqual(['rpc', 'opponent_offer_detail', { p_offer_id: 'o1' }]);
    expect(offer.team_b.level).toBe(6.8);
    expect(offer.team_a.level).toBe(6.2);
    expect(offer.your_share).toEqual({ kind: 'per_player', amount_cents: 480 });
    expect(offer.your_share_all).toBeNull();
  });

  it('opponent_offer_detail keeps a missing level as null', async () => {
    mockAnswers.opponent_offer_detail = {
      data: { ...offerRow, team_a: { ...offerRow.team_a, level: null } },
      error: null,
    };
    expect((await fetchOpponentOffer('o1')).team_a.level).toBeNull();
  });

  it('opponent_offer_detail reads your_share_all when the server sends it', async () => {
    mockAnswers.opponent_offer_detail = {
      data: { ...offerRow, your_share_all: { kind: 'captain_total', amount_cents: 2275 } },
      error: null,
    };
    expect((await fetchOpponentOffer('o1')).your_share_all).toEqual({ kind: 'captain_total', amount_cents: 2275 });
  });

  it('opponent_offer_detail error throws the line', async () => {
    mockAnswers.opponent_offer_detail = { data: null, error: { message: 'offer_not_found' } };
    await expect(fetchOpponentOffer('o1')).rejects.toThrow('This offer has closed.');
  });

  it('answer: decline sends only the answer', async () => {
    mockAnswers.answer_opponent_offer = { data: { status: 'declined', offer_id: 'o1' }, error: null };
    await expect(answerOpponentOffer('o1', { accept: false })).resolves.toEqual({
      answer: { status: 'declined', offer_id: 'o1' },
    });
    expect(mockCalls).toContainEqual(['rpc', 'answer_opponent_offer', { p_offer_id: 'o1', p_accept: false }]);
  });

  it('answer: side B accepts with a way to pay and Losers pay', async () => {
    const agreed = { status: 'agreed', offer_id: 'o1', booking_id: 'b1', share_id: 's1', amount_cents: 960, pay_by: 'x' };
    mockAnswers.answer_opponent_offer = { data: agreed, error: null };
    await expect(
      answerOpponentOffer('o1', { accept: true, mode: 'each_pays_responsible', losersPay: true }),
    ).resolves.toEqual({ answer: agreed });
    expect(mockCalls).toContainEqual([
      'rpc',
      'answer_opponent_offer',
      { p_offer_id: 'o1', p_accept: true, p_mode: 'each_pays_responsible', p_losers_pay: true },
    ]);
  });

  it('answer refusals use the existing lines', async () => {
    mockAnswers.answer_opponent_offer = { data: null, error: { message: 'opposition_found' } };
    await expect(answerOpponentOffer('o1', { accept: true })).resolves.toEqual({
      error: 'Opposition found. Another captain accepted first.',
      code: 'opposition_found',
    });
  });

  it('my_open_opponent_offers lists rows; an error throws', async () => {
    const rows = [{ offer_id: 'o1', booking_id: 'b1', expires_at: 'x', my_side: 'b', status: 'open', answered: false }];
    mockAnswers.my_open_opponent_offers = { data: rows, error: null };
    await expect(fetchMyOpenOpponentOffers()).resolves.toEqual(rows);
    mockAnswers.my_open_opponent_offers = { data: null, error: { message: 'boom' } };
    await expect(fetchMyOpenOpponentOffers()).rejects.toThrow('Something went wrong. Try again.');
  });

  it('my_open_opponent_offers: no rows is an empty list', async () => {
    await expect(fetchMyOpenOpponentOffers()).resolves.toEqual([]);
  });
});

describe('browse and looking for games', () => {
  it('browse_looking_teams sends every filter, null when unset', async () => {
    mockAnswers.browse_looking_teams = {
      data: [{ team_id: 't1', name: 'A', city: null, kit_colour: null, level: '5.0', provisional: false, rank: 3, formats: ['5-a-side'], days: [1], time_from: '18:00:00', time_to: '22:00:00' }],
      error: null,
    };
    const rows = await browseLookingTeams({ format: '5-a-side', day: 3 });
    expect(rows[0].level).toBe(5);
    expect(mockCalls).toContainEqual([
      'rpc',
      'browse_looking_teams',
      { p_format: '5-a-side', p_city: null, p_day: 3, p_level_min: null, p_level_max: null },
    ]);
  });

  it('browse_looking_teams error throws', async () => {
    mockAnswers.browse_looking_teams = { data: null, error: { message: 'invalid_format' } };
    await expect(browseLookingTeams({})).rejects.toThrow();
  });

  it('team_level reads the first row', async () => {
    mockAnswers.team_level = { data: [{ level: '4.0', provisional: true }], error: null };
    await expect(fetchTeamLevel('t1', '5-a-side')).resolves.toEqual({ level: 4, provisional: true });
    expect(mockCalls).toContainEqual(['rpc', 'team_level', { p_team_id: 't1', p_format: '5-a-side' }]);
  });

  it('team_level: none is null', async () => {
    mockAnswers.team_level = { data: [], error: null };
    await expect(fetchTeamLevel('t1', '5-a-side')).resolves.toBeNull();
  });

  it('team_level_format: the most played format, or null (re-check, 12 December)', async () => {
    mockAnswers.team_level_format = { data: '5-a-side', error: null };
    await expect(fetchTeamLevelFormat('t1')).resolves.toBe('5-a-side');
    expect(mockCalls).toContainEqual(['rpc', 'team_level_format', { p_team_id: 't1' }]);
    mockAnswers.team_level_format = { data: null, error: null };
    await expect(fetchTeamLevelFormat('t1')).resolves.toBeNull();
    mockAnswers.team_level_format = { data: null, error: { message: 'not_authenticated' } };
    await expect(fetchTeamLevelFormat('t1')).rejects.toThrow();
  });

  it('reads the saved settings, or null', async () => {
    mockAnswers.team_looking_for_games = { data: null, error: null };
    await expect(fetchLookingForGames('t1')).resolves.toBeNull();
    expect(mockCalls).toContainEqual(['eq', 'team_id', 't1']);
    const row = { team_id: 't1', enabled: true, formats: ['5-a-side'], cities: [], venue_ids: [], days: [1, 2], time_from: '18:00:00', time_to: '22:00:00' };
    mockAnswers.team_looking_for_games = { data: row, error: null };
    await expect(fetchLookingForGames('t1')).resolves.toEqual(row);
  });

  it('city centres come from the server', async () => {
    mockAnswers.city_centres = { data: [{ city: 'Limassol' }, { city: 'Nicosia' }], error: null };
    await expect(fetchCityCentres()).resolves.toEqual(['Limassol', 'Nicosia']);
  });

  it('set_looking_for_games sends every field', async () => {
    mockAnswers.set_looking_for_games = { data: { team_id: 't1' }, error: null };
    await expect(
      setLookingForGames('t1', {
        enabled: true,
        formats: ['5-a-side'],
        cities: ['Limassol'],
        venueIds: [],
        days: [1, 5],
        timeFrom: '18:00',
        timeTo: '24:00',
      }),
    ).resolves.toEqual({ ok: true });
    expect(mockCalls).toContainEqual([
      'rpc',
      'set_looking_for_games',
      {
        p_team_id: 't1',
        p_enabled: true,
        p_formats: ['5-a-side'],
        p_cities: ['Limassol'],
        p_venue_ids: [],
        p_days: [1, 5],
        p_time_from: '18:00',
        p_time_to: '24:00',
      },
    ]);
  });

  it.each([
    ['looking_for_games_incomplete', 'Pick at least one format and one day.'],
    ['invalid_time_window', 'Start time must be before end time.'],
    ['not_captain', 'Only a team captain can do this.'],
  ])('set_looking_for_games %s', async (code, line) => {
    mockAnswers.set_looking_for_games = { data: null, error: { message: code } };
    const result = await setLookingForGames('t1', {
      enabled: true, formats: [], cities: [], venueIds: [], days: [], timeFrom: '00:00', timeTo: '24:00',
    });
    expect(result).toEqual({ error: line, code });
  });
});

describe('eligible bookings', () => {
  const base = {
    venue_name: 'Arena', booking_day: '2026-12-03', start_time: '20:00:00', end_time: '21:00:00', format: '5-a-side',
    pitch_label: 'Pitch 2', open_spots: 4, players_post_id: null, opposition_post_id: null, can_publish_players: true,
  };
  it('keeps half pitches where side A can still find opposition', async () => {
    mockAnswers.my_publishable_bookings = {
      data: [
        { ...base, booking_id: 'b1', kind: 'half', side: 'a', can_publish_opposition: true },
        { ...base, booking_id: 'b2', kind: 'half', side: 'b', can_publish_opposition: false },
        { ...base, booking_id: 'b3', kind: 'whole', side: null, can_publish_opposition: false },
        { ...base, booking_id: 'b4', kind: 'half', side: 'a', can_publish_opposition: false },
      ],
      error: null,
    };
    expect((await fetchEligibleOpponentBookings()).map((b) => b.booking_id)).toEqual(['b1']);
  });

  it('none: empty', async () => {
    mockAnswers.my_publishable_bookings = { data: [], error: null };
    await expect(fetchEligibleOpponentBookings()).resolves.toEqual([]);
  });
});

describe('words', () => {
  it('your share is the server figure, as it is', () => {
    expect(shareText({ kind: 'per_player', amount_cents: 480 })).toBe('€4.80 per player');
    expect(shareText({ kind: 'losers_pay_hold', amount_cents: 960 })).toBe('€9.60 hold');
    expect(shareText({ kind: 'captain_total', amount_cents: 2275 })).toBe('€22.75');
  });

  it('level with provisional', () => {
    expect(levelText(6.2, false)).toBe('6.2');
    expect(levelText(4, true)).toBe('4.0 provisional');
    expect(levelText(null, false)).toBe('–');
  });

  it('answer within, from the server time', () => {
    const now = Date.parse('2026-12-01T17:01:00Z');
    expect(answerWithinText('2026-12-01T18:00:00Z', now)).toBe('Answer within 59 min');
    expect(answerWithinText('2026-12-01T17:01:20Z', now)).toBe('Answer within 1 min');
    expect(answerWithinText('2026-12-01T17:00:00Z', now)).toBeNull();
  });

  it('every new code has a line; unknown codes use the booking lines', () => {
    for (const code of OPPONENT_ERROR_CODES) expect(opponentErrorLine(code)).not.toBe('Something went wrong. Try again.');
    expect(opponentErrorLine('accept_losers_pay')).toMatch(/Accept Losers pay/);
    expect(opponentErrorLine('mystery')).toBe('Something went wrong. Try again.');
  });
});

describe("side B's ways to pay", () => {
  const offer = (extra: Partial<OpponentOffer> = {}): OpponentOffer =>
    ({
      ...offerRow,
      team_a: { ...offerRow.team_a, level: 6.2 },
      team_b: { ...offerRow.team_b, level: 6.8 },
      your_share_all: null,
      ...extra,
    }) as OpponentOffer;

  it('no pay-for-everyone amount from the server: Pay for myself only', () => {
    expect(sideBWays(offer())).toEqual([
      { mode: 'each_pays_responsible', title: 'Pay for myself', amount: '€4.80 per player', testID: 'opponent-offer-way-each-pays' },
    ]);
  });

  it('with the server amount: both, each with its own figure', () => {
    expect(sideBWays(offer({ your_share_all: { kind: 'captain_total', amount_cents: 2275 } }))).toEqual([
      { mode: 'pay_all', title: 'Pay for everyone', amount: '€22.75', testID: 'opponent-offer-way-pay-all' },
      { mode: 'each_pays_responsible', title: 'Pay for myself', amount: '€4.80 per player', testID: 'opponent-offer-way-each-pays' },
    ]);
  });

  it('Losers pay: the holds, and the Accept Losers pay label', () => {
    const losers = offer({
      losers_pay: true,
      your_share: { kind: 'losers_pay_hold', amount_cents: 960 },
      your_share_all: { kind: 'losers_pay_hold', amount_cents: 4550 },
    });
    expect(sideBWays(losers).map((w) => w.amount)).toEqual(['€45.50 hold', '€9.60 hold']);
    expect(sideBAcceptLabel(losers)).toBe('Accept Losers pay');
    expect(sideBAcceptLabel(offer())).toBe('Accept');
  });
});

describe('days and filters', () => {
  it('days in week order', () => {
    expect(daysText([5, 1])).toBe('Mon, Fri');
    expect(daysText([])).toBe('Any day');
    expect(daysText([1, 2, 3, 4, 5, 6, 7])).toBe('Any day');
  });

  it('times without seconds', () => {
    expect(hhmm('18:00:00')).toBe('18:00');
  });

  it('a row line: city, level, formats; empty parts left out', () => {
    const row = { team_id: 't', name: 'A', city: 'Limassol', kit_colour: null, level: 5, provisional: true, rank: null, formats: ['5-a-side', '7-a-side'], days: [1], time_from: '18:00', time_to: '22:00' };
    expect(lookingTeamLine(row)).toBe('Limassol · Level 5.0 provisional · 5-a-side, 7-a-side');
    expect(lookingTeamLine({ ...row, city: null, level: null })).toBe('5-a-side, 7-a-side');
  });

  it('the filter chip', () => {
    expect(browseFiltersLabel({})).toBe('Any team');
    expect(browseFiltersLabel({ format: '5-a-side', city: 'Limassol', day: 1, levelMin: 4, levelMax: 6 })).toBe(
      '5-a-side | Limassol | Mon | Level 4–6',
    );
    expect(browseFiltersLabel({ levelMin: 3 })).toBe('Level 3–10');
  });
});

describe('looking for games summary', () => {
  const row = { formats: ['5-a-side'], days: [3, 1], time_from: '18:00:00', time_to: '24:00:00' };
  it('one line', () => {
    expect(lookingSummary(row)).toBe('5-a-side · Mon, Wed · 18:00–24:00');
  });
  it('complete needs a format and a day', () => {
    expect(lookingComplete(row)).toBe(true);
    expect(lookingComplete({ formats: [], days: [1] })).toBe(false);
    expect(lookingComplete({ formats: ['5-a-side'], days: [] })).toBe(false);
    expect(lookingComplete(null)).toBe(false);
  });
});

describe('Play as (set_my_side_a_team, #287)', () => {
  it('sends the booking and the team', async () => {
    mockAnswers.set_my_side_a_team = { data: 't1', error: null };
    await expect(setMySideATeam('b1', 't1')).resolves.toEqual({ ok: true });
    expect(mockCalls).toContainEqual(['rpc', 'set_my_side_a_team', { p_booking_id: 'b1', p_team_id: 't1' }]);
  });

  it.each([
    ['opponent_search_open', 'An offer is out. Wait for its answer first.'],
    ['team_invited', null],
    ['side_a_team_locked', null],
    ['not_team_captain', 'You can only play as a team you captain.'],
  ])('%s comes back as one line', async (code, line) => {
    mockAnswers.set_my_side_a_team = { data: null, error: { message: code } };
    const result = await setMySideATeam('b1', 't1');
    expect(result).toEqual({ error: expect.any(String), code });
    if (line) expect((result as { error: string }).error).toBe(line);
    expect((result as { error: string }).error).not.toBe('Something went wrong. Try again.');
  });
});

describe('Stop looking (stop_looking, #290)', () => {
  it('sends the booking; the closed search comes back', async () => {
    const closed = { status: 'closed', booking_id: 'b1', request_id: 'r1', closed_reason: 'stopped' };
    mockAnswers.stop_looking = { data: closed, error: null };
    await expect(stopLooking('b1')).resolves.toEqual({ request: closed });
    expect(mockCalls).toContainEqual(['rpc', 'stop_looking', { p_booking_id: 'b1' }]);
  });

  it.each([
    ['no_search', 'No search running. Start a new one.'],
    ['offer_agreed', 'Too late: the other team is paying.'],
    ['not_your_booking', null],
    ['not_found', null],
  ])('%s comes back as one line', async (code, line) => {
    mockAnswers.stop_looking = { data: null, error: { message: code } };
    const result = await stopLooking('b1');
    expect(result).toEqual({ error: expect.any(String), code });
    if (line) expect((result as { error: string }).error).toBe(line);
    expect((result as { error: string }).error).not.toBe('Something went wrong. Try again.');
  });

  it('offer_agreed has its own line', () => {
    expect(OPPONENT_ERROR_CODES).toContain('offer_agreed');
    expect(opponentErrorLine('offer_agreed')).toBe('Too late: the other team is paying.');
  });
});
