// N4b-5b: a tournament's page on a Greek phone, light and dark, at 100% and
// 200% (the app's slider and the phone's text size): the header, the stage
// and sign-up cards, my squad and the entry fee, the groups, matches and the
// knockout, the registration sheet, and the empty and error states. Names are
// the server's data; since bug hunt 15 Dec (bug 9) the knockout's codes and
// placeholders ("QF1", "Winner QF1", "A1") are the app's words. English is
// pinned word for word by tests/leagues/tournament-page.test.tsx.
import '../leagues/mocks';

import { fireEvent, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';

import TournamentPage from '@/app/(tabs)/leagues/tournament/[id]';
import { loadWithFile } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import type { KnockoutSlot, Tournament, TournamentFixture } from '@/lib/match/tournament-api';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { expectGreek, words } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());

loadWithFile(Modal);

const NBSP = String.fromCharCode(160);
const g = globalThis as { mockSearchParams?: Record<string, string> };
type HookState = Record<string, unknown>;
const mockState: Record<string, HookState> = {};
const mockReload = jest.fn(() => Promise.resolve());

jest.mock('@/lib/match/use-tournament', () => ({
  useTournament: () => ({ ...mockState.tournament, reload: mockReload }),
  useTournamentStandings: () => ({ ...mockState.standings, reload: mockReload }),
  useTournamentMatches: () => ({ ...mockState.matches, reload: mockReload }),
  useTournamentKnockout: () => ({ ...mockState.knockout, reload: mockReload }),
}));
jest.mock('@/lib/match/use-competition', () => ({
  useCompetitionAwards: () => ({ status: 'ready', awards: { premiumOnly: false, matchdays: [], player: null, team: null }, reload: jest.fn() }),
  useCompetitionPowerRanking: () => ({ status: 'ready', rows: [], reload: jest.fn() }),
  useCompetitionStats: () => ({ status: 'ready', categories: [], reload: jest.fn() }),
  useCompetitionPlayerStats: () => ({ status: 'ready', rows: [], premium: false, reload: jest.fn() }),
}));
jest.mock('@/lib/match/use-competition-pins', () => ({
  useCompetitionPins: () => ({ status: 'ready', isTournamentPinned: () => true, toggleTournament: jest.fn(), toggleError: null }),
}));
jest.mock('@/lib/use-my-teams', () => ({
  useMyTeams: () => ({
    status: 'ready',
    teams: [{ role: 'captain', team: { id: 'c2', name: 'Lefkosia Lions', kit_colour: 'kitGreen', deleted_at: null } }],
    reload: jest.fn(() => Promise.resolve()),
  }),
}));
jest.mock('@/lib/match/use-efek', () => ({ useEfekTournament: () => ({ state: { status: 'ready', data: null }, reload: jest.fn() }) }));
jest.mock('@stripe/stripe-react-native', () => ({
  usePaymentSheet: () => ({ initPaymentSheet: jest.fn(), presentPaymentSheet: jest.fn() }),
}));
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  getTeamRoster: () =>
    Promise.resolve({
      data: [
        { profile_id: 'p1', username: null, full_name: 'Andreas', role: 'player', joined_at: '' },
        { profile_id: 'p2', username: null, full_name: null, role: 'player', joined_at: '' },
      ],
      error: null,
    }),
}));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/use-friends', () => ({
  ...jest.requireActual('@/lib/use-friends'),
  useProfileCard: () => ({ state: { status: 'loading' }, reload: jest.fn(), setCard: jest.fn() }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'ready', profile: { is_premium: true }, reload: jest.fn() }) }));

const player = (id: string, name: string) => ({
  profileId: id,
  name,
  avatarStyle: null,
  avatarKitColour: null,
  avatarNumber: null,
  avatarIllustration: null,
});

const mySquad = {
  teamId: 'c1',
  teamName: 'Kato United',
  kitColour: 'kitGreen',
  isCaptain: true,
  canEditSquad: true,
  canWithdraw: true,
  place: 'waiting',
  waitingPosition: 2,
  squad: [
    { ...player('p1', 'Andreas'), role: 'starter', paid: true },
    { ...player('p6', 'Marios'), role: 'sub', paid: false },
  ],
};

const tournament = (over: Partial<Tournament> = {}): Tournament =>
  ({
    id: 'T1',
    name: 'Nuevo Campo Cup',
    area: 'Limassol',
    country: 'CY',
    format: '5-a-side',
    status: 'registration',
    comingSoon: false,
    signUp: 'open',
    startDate: '2026-12-06',
    endDate: '2026-12-14',
    venueId: null,
    venueName: 'Arena',
    maxTeams: 16,
    teamsCount: 3,
    entryFeeCents: 1200,
    championTeamId: null,
    registrationDeadline: '2026-12-05T16:00:00Z',
    matchMinutes: 50,
    squadMin: 5,
    squadMax: 7,
    progress: { played: 3, total: 24 },
    featured: null,
    teams: [{ teamId: 'ta', teamName: 'Kato United' }],
    myTeams: [mySquad],
    myEntry: { canPay: true, paid: false, amountCents: 1200, deadline: '2026-12-05T16:00:00Z' },
    ...over,
  }) as unknown as Tournament;

const fixture = (over: Partial<TournamentFixture> = {}): TournamentFixture =>
  ({
    fixtureId: 'f1',
    stage: 'group',
    group: 'A',
    slot: 'A-1',
    kickoffAt: '2026-12-06T17:00:00Z',
    status: 'completed',
    homeTeamId: 'ta',
    homeTeamName: 'Kato United',
    homeKitColour: 'kitRed',
    awayTeamId: 'tb',
    awayTeamName: 'Paphos 5',
    awayKitColour: 'kitBlue',
    homeScore: 2,
    awayScore: 1,
    homePens: null,
    awayPens: null,
    decidedBy: null,
    winnerTeamId: 'ta',
    matchId: null,
    ...over,
  }) as TournamentFixture;

const slot = (name: string, stage: KnockoutSlot['stage'], homeSource: string, awaySource: string): KnockoutSlot =>
  ({ stage, slot: name, homeSource, awaySource }) as KnockoutSlot;

const SLOTS: KnockoutSlot[] = [
  slot('QF1', 'qf', 'A1', 'D2'),
  slot('QF2', 'qf', 'A2', 'B1'),
  slot('QF3', 'qf', 'B2', 'C1'),
  slot('QF4', 'qf', 'C2', 'D1'),
  slot('SF1', 'sf', 'Winner QF1', 'Winner QF3'),
  slot('SF2', 'sf', 'Winner QF2', 'Winner QF4'),
  slot('F', 'final', 'Winner SF1', 'Winner SF2'),
];

const groupRow = (teamId: string, teamName: string, pos: number) => ({
  pos,
  teamId,
  teamName,
  kitColour: 'kitRed',
  played: 3,
  won: 2,
  drawn: 0,
  lost: 1,
  goalsFor: 5,
  goalsAgainst: 3,
  goalDiff: 2,
  points: 6,
  qualifies: pos <= 2,
});

const RULES = "Teams level on points: goal difference, then goals scored, then head-to-head, then the organiser's draw.";
// The server's words: its rules line and the knockout's placeholders (N4c).
const SERVER = [RULES, /Winner (QF|SF)\d/, /^[A-D][12]$/];

beforeAll(async () => {
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  g.mockSearchParams = { id: 'T1' };
  Object.assign(mockState, {
    tournament: { status: 'ready', tournament: tournament() },
    standings: { status: 'ready', standings: { rules: RULES, groups: [{ group: 'A', rows: [groupRow('ta', 'Kato United', 1), groupRow('tb', 'Paphos 5', 3)] }] } },
    matches: { status: 'ready', matches: [fixture(), fixture({ fixtureId: 'f2', kickoffAt: null, status: 'scheduled', homeScore: null, awayScore: null, homeTeamName: null } as never)] },
    knockout: { status: 'ready', slots: SLOTS },
  });
});

const tab = (name: string) => fireEvent.press(screen.getByTestId(`competition-tab-${name}`));

describe.each(CASES)('a tournament’s page in Greek, %s, %s', (scheme, _label, slider, phoneScale) => {
  it('header, stage, sign-up, my squad and the entry fee', async () => {
    await show(<TournamentPage />, scheme, slider, phoneScale);
    expectGreek(
      [
        'Πρωταθλήματα',
        'Λεμεσός',
        'Τουρνουά 5x5',
        'Φάση ομίλων',
        'Εγγραφές ανοιχτές',
        'Φάση των νοκ άουτ',
        'Βασικός/ή',
        'Αναπληρωματικός/ή',
        `Πληρωμή 12,00${NBSP}€`,
        'Σε αναμονή · θέση 2',
        'Απόσυρε ομάδα',
        'Άλλαξε σύνθεση',
      ],
      SERVER,
    );
    expect(words()).toContain('Ξεκαρφίτσωσε: Nuevo Campo Cup');
    // A sub's pill: the short form on screen, the full word for VoiceOver (glossary, Anghelo, 9 December).
    expect(screen.getByTestId('tournament-squad-p6-role')).toHaveTextContent('Αναπλ.');
    expect(screen.getByTestId('tournament-squad-p6-role-voice').props.accessibilityLabel).toBe('Αναπληρωματικός/ή');
    expect(screen.getByTestId('tournament-squad-p1-role-voice').props.accessibilityLabel).toBe('Βασικός/ή');
    expectNotCut('Nuevo Campo Cup');
    expectNotCut('Kato United');
  });

  // Retest 14 December (item 15): the Knockout tab reads «Φάση των νοκ άουτ»
  // (Dimitris), and no tab label is cut.
  it('the tab labels, never cut', async () => {
    await show(<TournamentPage />, scheme, slider, phoneScale);
    expect(screen.getByRole('tab', { name: 'Φάση των νοκ άουτ' })).toBeTruthy();
    expect(screen.queryByText('Νοκ άουτ')).toBeNull();
    for (const label of ['Επισκόπηση', 'Αγώνες', 'Βαθμολογία', 'Φάση των νοκ άουτ', 'Στατιστικά ομάδων', 'Δυναμικότητα']) expectNotCut(label);
  });

  it('Standings: one table per group, Greek columns and Quarter-finals', async () => {
    await show(<TournamentPage />, scheme, slider, phoneScale);
    await tab('standings');
    expectGreek(['Όμιλος A', 'Ομάδα', 'Α', 'Ν', 'Ι', 'Η', 'ΔΤ', 'Β', 'Προημιτελικά', 'Κανονισμοί'], SERVER);
    expect(words().some((w) => w.includes('βαθμοί 6') && w.includes('Προημιτελικά'))).toBe(true);
  });

  it('Matches and the knockout', async () => {
    await show(<TournamentPage />, scheme, slider, phoneScale);
    await tab('matches');
    expectGreek(['Ανά ημερομηνία', 'Ανά όμιλο', 'Ανά φάση', 'Ανά ομάδα', 'Χωρίς ημερομηνία', 'Θα οριστεί', 'ΤΕΛ'], SERVER);
    await tab('knockout');
    expectGreek(['Προημιτελικά', 'Ημιτελικά', 'Τελικός', 'Προημ. 1', 'Ημιτ. 2', 'Νικήτρια Προημ. 1', 'Νικήτρια Ημιτ. 2', 'Όμιλος A #1'], [RULES]);
    expect(words().filter((w) => /Winner|[QS]Fd|^[A-D][12]$/.test(w))).toEqual([]);
  });
});

describe('a tournament’s page in Greek: sheets, empty and error states', () => {
  it('the registration sheet', async () => {
    mockState.tournament = { status: 'ready', tournament: tournament({ myTeams: [] }) };
    await show(<TournamentPage />, 'light', 2, 1);
    await fireEvent.press(screen.getByTestId('tournament-register'));
    expectGreek(['Δήλωση ομάδας', 'Δήλωσε', 'Φανέλα'], SERVER);
    expect(words().filter((w) => w.startsWith('Σύνθεση '))).toEqual([expect.stringMatching(/^Σύνθεση \d\/5–7$/)]);
    expect(await screen.findByText('Μέλος')).toBeTruthy();
    // The captain's first players come picked; pick one if none is.
    if (!screen.queryByTestId('tournament-register-role-p1')) await fireEvent.press(screen.getByTestId('tournament-register-player-p1'));
    expect(screen.getByTestId('tournament-register-role-p1')).toHaveTextContent('Βασικός/ή');
    expect(screen.getByTestId('tournament-register-role-p1-voice').props.accessibilityLabel).toBe('Βασικός/ή');
  });

  it('the withdraw sheet', async () => {
    await show(<TournamentPage />, 'dark', 1, 2);
    await fireEvent.press(screen.getByTestId('tournament-withdraw'));
    expectGreek(['Απόσυρση ομάδας'], SERVER);
  });

  it('not found, a load error, no groups and no matches', async () => {
    mockState.tournament = { status: 'error', message: 'tournament_not_found' };
    await show(<TournamentPage />, 'light', 1, 1);
    expectGreek(['Τουρνουά', 'Το τουρνουά δεν βρέθηκε', 'Πίσω στα πρωταθλήματα']);
    await screen.unmount();
    mockState.tournament = { status: 'error', message: 'offline' };
    await show(<TournamentPage />, 'dark', 1, 1);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση του τουρνουά.', 'Δοκίμασε ξανά']);
    await screen.unmount();
    mockState.tournament = { status: 'ready', tournament: tournament() };
    mockState.standings = { status: 'ready', standings: { rules: RULES, groups: [] } };
    mockState.matches = { status: 'ready', matches: [] };
    mockState.knockout = { status: 'error', message: 'offline' };
    await show(<TournamentPage />, 'light', 1, 1);
    await tab('standings');
    expectGreek(['Δεν υπάρχουν όμιλοι ακόμα', 'Δες τους αγώνες'], SERVER);
    await tab('matches');
    expectGreek(['Δεν υπάρχουν αγώνες ακόμα', 'Δες τη βαθμολογία'], SERVER);
    await tab('knockout');
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των νοκ άουτ.'], SERVER);
  });
});
