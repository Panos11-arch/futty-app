// N4b-5b: a league's page on a Greek phone, light and dark, at 100% and 200%
// (the app's slider and the phone's text size): the header, every tab, the
// empty and error states. Team and player names are sample data. English is
// pinned word for word by tests/leagues/competition-page.test.tsx.
import '../leagues/mocks';

import { fireEvent, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';

import CompetitionPage from '@/app/(tabs)/leagues/[id]';
import { loadWithFile } from '@/components/ui/test-utils';
import { space, type as typeScale } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import type { Competition, CompetitionMatch, CompetitionStandings, PlayerStatRow, StatsCategory } from '@/lib/match/competition-api';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { textWidth } from '../font-metrics';
import { expectGreek, words } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());

loadWithFile(Modal);

const g = globalThis as { mockSearchParams?: Record<string, string> };
type HookState = Record<string, unknown>;
const mockState: Record<string, HookState> = {};
const mockReload = jest.fn(() => Promise.resolve());

jest.mock('@/lib/match/use-competition', () => ({
  useCompetition: () => ({ ...mockState.competition, reload: mockReload }),
  useCompetitionStandings: () => ({ ...mockState.standings, reload: mockReload }),
  useCompetitionMatches: () => ({ ...mockState.matches, reload: mockReload }),
  useCompetitionPlayerStats: () => ({ ...mockState.playerStats, reload: mockReload }),
  useCompetitionStats: () => ({ ...mockState.stats, reload: mockReload }),
  useCompetitionAwards: () => ({ ...mockState.awards, reload: mockReload }),
  useCompetitionPowerRanking: () => ({ ...mockState.power, reload: mockReload }),
  useCaptainContacts: () => [],
}));
jest.mock('@/lib/match/use-competition-pins', () => ({
  useCompetitionPins: () => ({ status: 'ready', isPinned: () => false, toggle: jest.fn(), toggleError: null }),
}));
jest.mock('@/lib/use-leagues', () => ({
  useLeagues: () => ({
    status: 'ready',
    leagues: [{ id: 'L1', name: 'Limassol 5s', format: '5-a-side', scope: 'Limassol', stage: 'signup', parent_league_id: null }],
    reload: jest.fn(),
  }),
}));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ status: 'ready', teams: [], reload: jest.fn() }) }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'loading', reload: jest.fn() }) }));
jest.mock('@/lib/use-league-teams', () => ({ useLeagueTeams: () => ({ status: 'ready', rows: [], reload: jest.fn() }) }));
jest.mock('@/lib/leagues', () => ({
  ...jest.requireActual('@/lib/leagues'),
  registerTeamForLeague: jest.fn(),
  useSquadNotPremium: () => ({ players: [], recheck: jest.fn() }),
}));
jest.mock('@/lib/use-friends', () => ({
  ...jest.requireActual('@/lib/use-friends'),
  useProfileCard: () => ({ state: { status: 'loading' }, reload: jest.fn(), setCard: jest.fn() }),
}));
jest.mock('@/lib/supabase', () => {
  const chain = { select: () => chain, in: () => Promise.resolve({ data: [] }) };
  return { supabase: { from: () => chain } };
});

const player = (id: string, name: string) => ({
  profileId: id,
  name,
  avatarStyle: null,
  avatarKitColour: null,
  avatarNumber: null,
  avatarIllustration: null,
});

const competition: Competition = {
  id: 'L1',
  name: 'Limassol 5s',
  area: 'Limassol',
  format: '5-a-side',
  stage: 'season',
  isPinned: false,
  seasons: [
    { id: 'S1', name: 'Season 1', number: 1, startDate: '2026-12-01', finished: false },
    { id: 'S0', name: 'Season 0', number: 0, startDate: '2026-09-01', finished: true },
  ],
  season: {
    id: 'S1',
    name: 'Season 1',
    number: 1,
    stage: 'season',
    startDate: '2026-12-01',
    endDate: '2027-02-08',
    finished: false,
    tables: [{ id: 'S1', name: 'Season 1' }],
  },
  featured: {
    kind: 'upcoming',
    matchId: 'm9',
    kickoffAt: '2026-12-14T17:00:00Z',
    home: { teamId: 'tigers', name: 'Tigers', score: null },
    away: { teamId: 'lions', name: 'Lions', score: null },
  },
  titles: [{ seasonId: 'S0', name: 'Season 0', year: 2026, teamId: 'tigers', teamName: 'Tigers', holder: true }],
} as unknown as Competition;

const row = (teamId: string, teamName: string, pos: number, zone: string | null) => ({
  pos,
  teamId,
  teamName,
  played: 3,
  won: 2,
  drawn: 1,
  lost: 0,
  goalsFor: 9,
  goalsAgainst: 4,
  goalDiff: 5,
  points: 7,
  form: ['W', 'D', 'W'],
  zone,
});

const standings = {
  rules: 'Teams level on points: goal difference first.',
  tables: [{ id: 'S1', name: 'Season 1', rows: [row('tigers', 'Tigers', 1, 'promotion'), row('lions', 'Lions', 2, 'relegation')] }],
} as unknown as CompetitionStandings;

const fixture = (over: Partial<CompetitionMatch>): CompetitionMatch =>
  ({
    fixture_id: 'f1',
    table_id: 'S1',
    table_name: 'Season 1',
    matchday: 1,
    kickoff_at: '2026-12-07T17:00:00Z',
    status: 'completed',
    forfeit_result: null,
    home_team_id: 'tigers',
    home_team_name: 'Tigers',
    away_team_id: 'lions',
    away_team_name: 'Lions',
    home_score: 3,
    away_score: 1,
    match_id: 'm1',
    ...over,
  }) as CompetitionMatch;

const statRow = (id: string, name: string): PlayerStatRow =>
  ({
    ...player(id, name),
    teamId: 'tigers',
    teamName: 'Tigers',
    rating: 7.5,
    matches: 3,
    goals: 1,
    assists: 1,
    motm: 0,
    cleanSheets: 0,
    goalsConcededPerMatch: 1.33,
  }) as PlayerStatRow;

const categories: StatsCategory[] = [
  { category: 'rating', rows: [{ ...player('p1', 'Ana'), teamId: 'tigers', teamName: 'Tigers', value: 8.79 }] },
  { category: 'clean_sheets', rows: [{ ...player('p2', 'Ben'), teamId: 'lions', teamName: 'Lions', value: 2 }] },
] as StatsCategory[];

beforeAll(async () => {
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  g.mockSearchParams = { id: 'L1' };
  Object.assign(mockState, {
    competition: { status: 'ready', competition },
    standings: { status: 'ready', standings },
    matches: {
      status: 'ready',
      matches: [fixture({}), fixture({ fixture_id: 'f3', matchday: null, kickoff_at: null, status: 'unscheduled', home_score: null, away_score: null, match_id: null })],
    },
    playerStats: { status: 'ready', rows: [statRow('p1', 'Ana')], premium: false },
    stats: { status: 'ready', categories },
    awards: {
      status: 'ready',
      awards: { premiumOnly: false, matchdays: [1], player: { ...player('p1', 'Ana'), teamId: 'tigers', teamName: 'Tigers', rating: 8.6 }, team: null },
    },
    power: { status: 'ready', rows: [] },
  });
});

async function openTab(name: string) {
  await fireEvent.press(screen.getByTestId(`competition-tab-${name}`));
}

// N4b-5c translated the power rankings list and the rating badge, so no
// other step's English is allowed here any more.
const OTHER_STEPS: RegExp[] = [];

describe.each(CASES)('the Featured card in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('the heading «Επιλογή» fits on one line, never cut; VoiceOver reads «Προτεινόμενος αγώνας»', async () => {
    // Not a link here, so VoiceOver reaches the heading itself.
    mockState.competition = {
      status: 'ready',
      competition: { ...competition, featured: { ...(competition as unknown as { featured: object }).featured, matchId: null } },
    };
    await show(<CompetitionPage />, scheme, slider, phoneScale);
    const title = screen.getByTestId('competition-featured-title');
    expect(title).toHaveTextContent('Επιλογή');
    expect(title.props.accessibilityLabel).toBe('Προτεινόμενος αγώνας');
    expectNotCut('Επιλογή');
    expect(words()).toContain('Προτεινόμενος αγώνας');
    // Greek headings draw in Inter bold (decision D); the card is the screen less
    // its side padding and the card's own (375 − 2 × 16 − 2 × 16 = 311 pt).
    const scale = Math.min(2, slider * phoneScale);
    const room = 375 - 2 * space.lg - 2 * space.lg;
    expect(textWidth('Επιλογή', 'Inter_700Bold', typeScale.title.fontSize * scale)).toBeLessThanOrEqual(room);
  });
});

describe.each(CASES)('a league’s page in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('header and Overview', async () => {
    await show(<CompetitionPage />, scheme, slider, phoneScale);
    expectGreek(['Πρωταθλήματα', 'Λεμεσός', '5x5', 'Επισκόπηση', 'Βαθμολογία', 'Στατιστικά παικτών', 'Αστέρι της σεζόν', 'Τίτλοι', 'Κάτοχος τίτλου', 'Επιλογή'], OTHER_STEPS);
    // Bug hunt 15 Dec, bug 20: the server's 'Season 1' reads «Σεζόν 1».
    expect(words()).toContain('Σεζόν 1. Άλλαξε σεζόν');
    expect(screen.getByTestId('competition-season-card')).toHaveTextContent(/Σεζόν 1/);
    expect(words().filter((w) => /Season/.test(w))).toEqual([]);
    expect(words()).toContain('Καρφίτσωσε: Limassol 5s');
    expectNotCut('Limassol 5s');
    expectNotCut('Ana');
  });

  it('Standings: Greek columns, zones and rules', async () => {
    await show(<CompetitionPage />, scheme, slider, phoneScale);
    await openTab('standings');
    expectGreek(['Σύντομη', 'Πλήρης', 'Φόρμα', 'Ομάδα', 'Α', 'ΔΤ', 'Β', 'Κανονισμοί', 'Άνοδος', 'Υποβιβασμός'], [...OTHER_STEPS, standings.rules]);
    expect(words().some((w) => w.includes('βαθμοί 7'))).toBe(true);
    await fireEvent.press(screen.getByTestId('standings-view-full'));
    expectGreek(['ΓΥ', 'ΓΚ', 'Ν', 'Ι', 'Η'], [...OTHER_STEPS, standings.rules]);
    expectNotCut('Tigers');
  });

  // Review on PR 543: the server names divisions 'Division ' || n; they read
  // «Κατηγορία n». A name someone typed stays as stored.
  it('Standings with divisions: «Κατηγορία 1», «Κατηγορία 3», never "Division"', async () => {
    mockState.standings = {
      status: 'ready',
      standings: {
        ...standings,
        tables: [
          { ...standings.tables[0], id: 'D1', name: 'Division 1' },
          { ...standings.tables[0], id: 'D3', name: 'Division 3' },
          { ...standings.tables[0], id: 'DX', name: 'Kamares Premier' },
        ],
      },
    };
    await show(<CompetitionPage />, scheme, slider, phoneScale);
    await openTab('standings');
    expect(words()).toEqual(expect.arrayContaining(['Κατηγορία 1', 'Κατηγορία 3', 'Kamares Premier']));
    expect(words().filter((w) => /Division/.test(w))).toEqual([]);
    expectNotCut('Κατηγορία 1');
  });

  it('Matches: modes, rounds and Not scheduled', async () => {
    await show(<CompetitionPage />, scheme, slider, phoneScale);
    await openTab('matches');
    expectGreek(['Ανά ημερομηνία', 'Ανά αγωνιστική', 'Ανά ομάδα', 'Χωρίς ημερομηνία', 'ΤΕΛ'], OTHER_STEPS);
    await fireEvent.press(screen.getByTestId('competition-matches-round'));
    expectGreek(['Διάλεξε αγωνιστική'], OTHER_STEPS);
  });

  it('Player stats and Stats', async () => {
    await show(<CompetitionPage />, scheme, slider, phoneScale);
    await openTab('player-stats');
    expectGreek(['Σύνοψη', 'Επίθεση', 'Άμυνα', 'Όλες οι ομάδες', 'Όνομα', 'Βαθ', 'Αγ'], OTHER_STEPS);
    expect(words()).toContain('Ταξινόμηση: Αγώνες');
    await fireEvent.press(screen.getByTestId('competition-player-stats-attack'));
    expectGreek(['Αστ'], OTHER_STEPS);
    expect(words()).toContain('Ταξινόμηση: Αστέρι του αγώνα');
    await openTab('stats');
    expectGreek(['Παίκτες', 'Ομάδες', 'Εμφανίσεις', 'Μέση βαθμολογία', 'Ανέπαφη εστία', 'Δες όλα'], OTHER_STEPS);
  });

  it('Power rankings, empty', async () => {
    await show(<CompetitionPage />, scheme, slider, phoneScale);
    await openTab('power');
    expectGreek(['Δεν υπάρχουν ομάδες στην κατάταξη ακόμα', 'Δες τη βαθμολογία'], OTHER_STEPS);
  });
});

describe('a league’s page in Greek: empty and error states', () => {
  it('not found and load error', async () => {
    mockState.competition = { status: 'error', message: 'competition_not_found' };
    await show(<CompetitionPage />, 'light', 1, 1);
    expectGreek(['Πρωτάθλημα', 'Το πρωτάθλημα δεν βρέθηκε', 'Πίσω στα πρωταθλήματα']);
    await screen.unmount();
    mockState.competition = { status: 'error', message: 'offline' };
    await show(<CompetitionPage />, 'dark', 2, 1);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση του πρωταθλήματος.', 'Δοκίμασε ξανά']);
  });

  it('tabs with nothing yet, and their errors', async () => {
    mockState.standings = { status: 'ready', standings: { rules: '', tables: [] } };
    mockState.matches = { status: 'error', message: 'offline' };
    mockState.stats = { status: 'ready', categories: [] };
    mockState.playerStats = { status: 'ready', rows: [], premium: false };
    await show(<CompetitionPage />, 'light', 1, 1);
    await openTab('standings');
    expectGreek(['Δεν υπάρχει βαθμολογία ακόμα', 'Δες τους αγώνες'], OTHER_STEPS);
    await openTab('matches');
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των αγώνων.'], OTHER_STEPS);
    await openTab('stats');
    expectGreek(['Δεν υπάρχουν στατιστικά ακόμα'], OTHER_STEPS);
    await openTab('player-stats');
    expectGreek(['Δεν υπάρχουν στατιστικά παικτών ακόμα'], OTHER_STEPS);
  });
});
