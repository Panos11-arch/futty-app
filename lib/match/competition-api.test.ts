// S10 screens: the competition page's reads (match-record.md 1n) and the
// helpers that shape them for the screen. Nothing here computes a result,
// a standing or a rating: the server does.
import {
  canMessageFrom,
  competitionPlayerLook,
  getCompetition,
  getCompetitionAwards,
  getCompetitionMatches,
  getCompetitionPlayerStats,
  getCompetitionPowerRanking,
  getCompetitionStandings,
  getCompetitionStats,
  groupMatchesByDate,
  groupMatchesByRound,
  isPremiumRequired,
  matchDateLabel,
  matchStatusLabel,
  progressDateLabel,
  roundLabel,
  divisionName,
  seasonName,
  seasonProgress,
  sortPlayerStats,
  STANDINGS_COLUMNS,
  standingsColumns,
  toPowerRankingRows,
  toTotwPlayers,
  type CompetitionAwards,
  type CompetitionMatch,
  type CompetitionPowerRow,
  type PlayerStatRow,
} from '@/lib/match/competition-api';
import { i18n } from '@/lib/i18n';

let mockRpc: { name: string; args: unknown }[] = [];
let mockAnswer: { data: unknown; error: unknown } = { data: null, error: null };

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: unknown) => {
      mockRpc.push({ name, args });
      return Promise.resolve(mockAnswer);
    },
  },
}));

beforeEach(() => {
  mockRpc = [];
  mockAnswer = { data: null, error: null };
});

const match = (over: Partial<CompetitionMatch>): CompetitionMatch => ({
  fixture_id: 'f1',
  table_id: 't1',
  table_name: 'Season 1',
  matchday: 1,
  kickoff_at: '2026-12-07T17:00:00Z',
  status: 'agreed',
  forfeit_result: null,
  home_team_id: 'h',
  home_team_name: 'Tigers',
  away_team_id: 'a',
  away_team_name: 'Lions',
  home_score: null,
  away_score: null,
  match_id: null,
  ...over,
});

describe('reads', () => {
  it('get_competition with and without a season', async () => {
    mockAnswer = { data: { id: 'L1', name: 'Limassol 5s' }, error: null };
    await expect(getCompetition('L1')).resolves.toEqual({ competition: { id: 'L1', name: 'Limassol 5s' }, error: null });
    await getCompetition('L1', 'S2');
    expect(mockRpc).toEqual([
      { name: 'get_competition', args: { p_league_id: 'L1', p_season_id: null } },
      { name: 'get_competition', args: { p_league_id: 'L1', p_season_id: 'S2' } },
    ]);
  });

  it('a refused read passes the error on and no data', async () => {
    mockAnswer = { data: null, error: { message: 'competition_not_found' } };
    await expect(getCompetition('gone')).resolves.toEqual({ competition: null, error: { message: 'competition_not_found' } });
  });

  it('standings, matches (with a team), player stats (with a team), stats, awards and power', async () => {
    mockAnswer = { data: null, error: null };
    await expect(getCompetitionStandings('S1')).resolves.toEqual({ standings: { rules: '', tables: [] }, error: null });
    await expect(getCompetitionMatches('S1')).resolves.toEqual({ matches: [], error: null });
    await getCompetitionMatches('S1', 'T1');
    await expect(getCompetitionPlayerStats('S1')).resolves.toEqual({ rows: [], error: null });
    await getCompetitionPlayerStats('S1', 'T1');
    await expect(getCompetitionStats('S1', 'players')).resolves.toEqual({ categories: [], error: null });
    await getCompetitionStats('S1', 'teams', 'goals_scored', 100);
    await expect(getCompetitionAwards('S1')).resolves.toEqual({ awards: null, error: null });
    await getCompetitionAwards('S1', 3);
    await expect(getCompetitionPowerRanking('S1')).resolves.toEqual({ rows: [], error: null });
    expect(mockRpc).toEqual([
      { name: 'get_competition_standings', args: { p_season_id: 'S1' } },
      { name: 'get_competition_matches', args: { p_season_id: 'S1', p_team_id: null } },
      { name: 'get_competition_matches', args: { p_season_id: 'S1', p_team_id: 'T1' } },
      { name: 'get_competition_player_stats', args: { p_season_id: 'S1', p_team_id: null } },
      { name: 'get_competition_player_stats', args: { p_season_id: 'S1', p_team_id: 'T1' } },
      { name: 'get_competition_stats', args: { p_season_id: 'S1', p_tab: 'players', p_category: null, p_limit: 3 } },
      { name: 'get_competition_stats', args: { p_season_id: 'S1', p_tab: 'teams', p_category: 'goals_scored', p_limit: 100 } },
      { name: 'get_competition_awards', args: { p_season_id: 'S1', p_matchday: null } },
      { name: 'get_competition_awards', args: { p_season_id: 'S1', p_matchday: 3 } },
      { name: 'get_competition_power_ranking', args: { p_season_id: 'S1' } },
    ]);
  });

  it('awards: passes the Premium-only lists and the Golden Boot through (Panos, 11 December)', async () => {
    const look = { avatarStyle: null, avatarKitColour: null, avatarNumber: null, avatarIllustration: null };
    const scorer = { ...look, profileId: 'p2', name: 'Bo', teamId: 't', teamName: 'Tigers', goals: 4, matches: 2, assists: 2 };
    const data: CompetitionAwards = {
      premiumOnly: true,
      finished: true,
      finishedAt: '2026-12-10T20:00:00+00:00',
      matchdays: [1],
      player: null,
      playerList: [
        { ...look, profileId: 'p1', name: 'Ana', rank: 1, teamId: 't', teamName: 'Tigers', rating: 9, matches: 3, eligible: false },
      ],
      playerWouldHaveWon: ['p1'],
      team: null,
      teamSkipped: [],
      goldenBoot: {
        winners: [scorer],
        list: [
          { ...scorer, profileId: 'p1', name: 'Ana', goals: 6, matches: 3, assists: 0, rank: 1, eligible: false },
          { ...scorer, rank: 2, eligible: true },
        ],
        wouldHaveWon: ['p1'],
      },
    };
    mockAnswer = { data, error: null };
    const { awards } = await getCompetitionAwards('T1');
    expect(awards?.goldenBoot?.winners.map((w) => w.profileId)).toEqual(['p2']);
    expect(awards?.goldenBoot?.list.map((r) => [r.profileId, r.rank, r.eligible])).toEqual([
      ['p1', 1, false],
      ['p2', 2, true],
    ]);
    expect(awards?.playerWouldHaveWon).toEqual(['p1']);
    expect(awards?.finished).toBe(true);
  });

  it('knows the Premium refusal', () => {
    expect(isPremiumRequired({ message: 'premium_required' })).toBe(true);
    expect(isPremiumRequired({ message: 'not_authenticated' })).toBe(false);
    expect(isPremiumRequired(null)).toBe(false);
  });
});

describe('season progress', () => {
  it('0 before the start, 1 after the end, in between by days', () => {
    expect(seasonProgress('2026-12-01', '2026-12-11', '2026-11-20')).toBe(0);
    expect(seasonProgress('2026-12-01', '2026-12-11', '2026-12-06')).toBe(0.5);
    expect(seasonProgress('2026-12-01', '2026-12-11', '2026-12-31')).toBe(1);
  });

  it('null without both dates; a one-day season is done on its day', () => {
    expect(seasonProgress(null, '2026-12-11', '2026-12-06')).toBeNull();
    expect(seasonProgress('2026-12-01', null, '2026-12-06')).toBeNull();
    expect(seasonProgress('2026-12-01', '2026-12-01', '2026-12-01')).toBe(1);
  });

  it('labels a date as "1 Dec"', () => {
    expect(progressDateLabel('2026-12-01')).toBe('1 Dec');
  });
});

describe('matches', () => {
  it('status: FT, forfeit (FF), Cancelled, or the Cyprus kickoff time', () => {
    expect(matchStatusLabel(match({ status: 'completed' }))).toBe('FT');
    expect(matchStatusLabel(match({ status: 'completed', forfeit_result: 'home_forfeited' }))).toBe('FF');
    expect(matchStatusLabel(match({ forfeit_result: 'void' }))).toBe('Cancelled');
    expect(matchStatusLabel(match({ kickoff_at: '2026-12-07T17:00:00Z' }))).toBe('19:00');
    expect(matchStatusLabel(match({ kickoff_at: null }))).toBe('');
  });

  it('date in Cyprus as 07/12/26; none when unscheduled', () => {
    expect(matchDateLabel(match({ kickoff_at: '2026-12-07T22:30:00Z' }))).toBe('08/12/26');
    expect(matchDateLabel(match({ kickoff_at: null }))).toBe('');
  });

  it('round labels', () => {
    expect(roundLabel(3)).toBe('Matchday 3');
    expect(roundLabel(null)).toBe('Not scheduled');
  });

  it('by date: one section per Cyprus day in order, Not scheduled last', () => {
    const rows = [
      match({ fixture_id: 'x', kickoff_at: null, matchday: null }),
      match({ fixture_id: 'b', kickoff_at: '2026-12-08T17:00:00Z' }),
      match({ fixture_id: 'a', kickoff_at: '2026-12-07T17:00:00Z' }),
      match({ fixture_id: 'c', kickoff_at: '2026-12-07T19:00:00Z' }),
    ];
    const sections = groupMatchesByDate(rows);
    expect(sections.map((s) => s.title)).toEqual(['Mon 7 Dec', 'Tue 8 Dec', 'Not scheduled']);
    expect(sections[0].data.map((m) => m.fixture_id)).toEqual(['a', 'c']);
    expect(sections[2].data.map((m) => m.fixture_id)).toEqual(['x']);
  });

  it('by round: Matchday n in order, Not scheduled last; one round when picked', () => {
    const rows = [
      match({ fixture_id: 'x', matchday: null, kickoff_at: null }),
      match({ fixture_id: 'b', matchday: 2 }),
      match({ fixture_id: 'a', matchday: 1 }),
    ];
    expect(groupMatchesByRound(rows).map((s) => s.title)).toEqual(['Matchday 1', 'Matchday 2', 'Not scheduled']);
    expect(groupMatchesByRound(rows, 2).map((s) => s.title)).toEqual(['Matchday 2']);
    expect(groupMatchesByRound(rows, null).map((s) => s.title)).toEqual(['Not scheduled']);
    expect(groupMatchesByRound([])).toEqual([]);
  });

  it('message button: only my captain team’s rows, and only when the chat is allowed', () => {
    const contacts = [
      { my_team_id: 'h', team_id: 'a', can_message: true },
      { my_team_id: 'h', team_id: 'm', can_message: false },
    ];
    expect(canMessageFrom(match({}), contacts)).toEqual({ myTeamId: 'h', otherTeamId: 'a' });
    expect(canMessageFrom(match({ home_team_id: 'a', away_team_id: 'h' }), contacts)).toEqual({ myTeamId: 'h', otherTeamId: 'a' });
    // A minor's team or a block: no button.
    expect(canMessageFrom(match({ away_team_id: 'm' }), contacts)).toBeNull();
    // Not my team's fixture.
    expect(canMessageFrom(match({ home_team_id: 'x', away_team_id: 'a' }), contacts)).toBeNull();
    expect(canMessageFrom(match({}), [])).toBeNull();
    // An older server without the column counts as refused.
    expect(canMessageFrom(match({}), [{ my_team_id: 'h', team_id: 'a' }])).toBeNull();
  });
});

describe('standings', () => {
  it('Short, Full and Form columns', () => {
    expect(standingsColumns('short').map((c) => c.label)).toEqual(['P', 'Diff', 'Pts']);
    expect(standingsColumns('full').map((c) => c.label)).toEqual(['P', 'W', 'D', 'L', 'GF', 'GA', 'Diff', 'Pts']);
    expect(standingsColumns('form').map((c) => c.label)).toEqual(['P', 'Diff', 'Pts']);
    expect(STANDINGS_COLUMNS.find((c) => c.label === 'Diff')!.value({ goalDiff: 3 } as never)).toBe('+3');
    expect(STANDINGS_COLUMNS.find((c) => c.label === 'Diff')!.value({ goalDiff: -2 } as never)).toBe('-2');
    expect(STANDINGS_COLUMNS.find((c) => c.label === 'Diff')!.value({ goalDiff: 0 } as never)).toBe('0');
  });
});

describe('player stats', () => {
  const p = (over: Partial<PlayerStatRow>): PlayerStatRow => ({
    profileId: 'p',
    name: 'Ana',
    avatarStyle: null,
    avatarKitColour: null,
    avatarNumber: null,
    avatarIllustration: null,
    teamId: 't',
    teamName: 'Tigers',
    rating: 7,
    matches: 3,
    goals: 1,
    assists: 0,
    motm: 0,
    cleanSheets: 0,
    goalsConcededPerMatch: 1,
    ...over,
  });

  it('sorts by a column, biggest first, except goals conceded (fewest first); nulls last', () => {
    const rows = [p({ profileId: 'a', goals: 1, goalsConcededPerMatch: 2 }), p({ profileId: 'b', goals: 4, goalsConcededPerMatch: 0.5 }), p({ profileId: 'c', rating: null, goals: 0, goalsConcededPerMatch: null })];
    expect(sortPlayerStats(rows, 'goals').map((r) => r.profileId)).toEqual(['b', 'a', 'c']);
    expect(sortPlayerStats(rows, 'goalsConcededPerMatch').map((r) => r.profileId)).toEqual(['b', 'a', 'c']);
    expect(sortPlayerStats(rows, 'rating').map((r) => r.profileId)).toEqual(['a', 'b', 'c']);
  });

  it('turns the player json into an avatar look', () => {
    expect(competitionPlayerLook(p({ avatarStyle: 'kit', avatarKitColour: 'kitRed', avatarNumber: 7 }))).toEqual({ colour: 'kitRed', number: 7 });
    expect(competitionPlayerLook(p({}))).toBeNull();
  });

  it('turns the player json into a footballer (S18b)', () => {
    const choices = { skin: 'tone4', hair: 'fro', hairColour: 'black', facialHair: 'none', secondary: 'kitSky', pattern: 'halves' };
    expect(
      competitionPlayerLook(p({ avatarStyle: 'player', avatarKitColour: 'kitBlue', avatarNumber: 5, avatarPlayer: choices }))
    ).toEqual({ player: { ...choices, primary: 'kitBlue', number: 5 } });
  });
});

describe('Team of the season', () => {
  const awards: CompetitionAwards = {
    premiumOnly: false,
    matchdays: [1, 2],
    player: null,
    team: {
      format: '5-a-side',
      matchday: null,
      shape: { keepers: 1, defenders: 1, midfielders: 2, strikers: 1 },
      players: [
        {
          profileId: 'p1',
          name: 'Ana',
          avatarStyle: null,
          avatarKitColour: null,
          avatarNumber: null,
          avatarIllustration: null,
          slot: 'fwd',
          sort: 1,
          best: true,
          teamId: 't',
          teamName: 'Tigers',
          rating: 8.6,
          matches: 3,
          goals: 4,
          assists: 1,
        },
      ],
    },
  };

  it('maps the server team onto the Team of the Week pitch', () => {
    expect(toTotwPlayers(awards.team!)).toEqual({
      shape: { format: '5-a-side', keepers: 1, defenders: 1, midfielders: 2, strikers: 1 },
      players: [
        {
          profile_id: 'p1',
          name: 'Ana',
          kit: null,
          slot: 'fwd',
          sort: 1,
          games: 3,
          goals: 4,
          assists: 1,
          clean_sheets: 0,
          average_rating: 8.6,
          player_of_the_week: true,
          team: { id: 't', name: 'Tigers' },
        },
      ],
    });
  });

  it('a player the server names no team for gets no badge', () => {
    const noTeam = { ...awards.team!, players: [{ ...awards.team!.players[0], teamId: null, teamName: null }] };
    expect(toTotwPlayers(noTeam).players[0].team).toBeNull();
  });
});

describe('power rankings', () => {
  it('maps position and its change onto the Rankings rows', () => {
    const row: CompetitionPowerRow = {
      position: 2,
      team_id: 't',
      team_name: 'Tigers',
      points: 1031.4,
      matches: 5,
      app_rank: 7,
      position_change: -1,
      last_results: ['W', 'L'],
    };
    expect(toPowerRankingRows([row])).toEqual([
      { rank: 2, team_id: 't', team_name: 'Tigers', points: 1031.4, matches: 5, last_results: ['W', 'L'], rank_change: -1 },
    ]);
  });
});

// Review on PR 543: a division the server makes ('Division ' || n) reads
// «Κατηγορία n»; any other name stays as stored.
describe('divisionName', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('English: Division 3 as it is', () => {
    expect(divisionName('Division 3')).toBe('Division 3');
  });

  it('Greek: «Κατηγορία 1», «Κατηγορία 12»', async () => {
    await i18n.changeLanguage('el');
    expect(divisionName('Division 1')).toBe('Κατηγορία 1');
    expect(divisionName('Division 12')).toBe('Κατηγορία 12');
  });

  it('a name that is not exactly "Division N" stays as stored', async () => {
    await i18n.changeLanguage('el');
    for (const name of ['Division one', 'division 1', 'Division 1 North', ' Division 1', 'Premier Division', 'Season 1']) {
      expect(divisionName(name)).toBe(name);
    }
  });
});

// Bug hunt 15 Dec, bug 20: the server names seasons 'Season ' || number; the
// app shows the name in its own language from the number it sends.
describe('seasonName', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('English: Season 3 from the number', () => {
    expect(seasonName({ name: 'Season 3', number: 3 })).toBe('Season 3');
  });

  it('Greek: «Σεζόν 1», never the stored English', async () => {
    await i18n.changeLanguage('el');
    expect(seasonName({ name: 'Season 1', number: 1 })).toBe('Σεζόν 1');
    expect(seasonName({ name: 'Season 12', number: 12 })).toBe('Σεζόν 12');
  });

  it('a season with no number keeps its own name', async () => {
    await i18n.changeLanguage('el');
    expect(seasonName({ name: 'Winter Cup', number: null })).toBe('Winter Cup');
  });
});
