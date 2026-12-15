// S10A: the tournament page (image 13; SofaScore 07-20) on the server's
// reads. Every tab: loading, empty, error and data; registration from the
// captain's teams; the fixed knockout with AP; Coming soon even from a link.
import './mocks';

import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo, Modal, StyleSheet } from 'react-native';

import TournamentPage, { tournamentFacts } from '@/app/(tabs)/leagues/tournament/[id]';
import { stageState } from '@/components/competition/tournament/tournament-overview';
import { teamsToRegister } from '@/components/competition/tournament/registration-sheet';
import { loadWithFile } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import { teamsCountLabel, type KnockoutSlot, type Tournament, type TournamentFixture } from '@/lib/match/tournament-api';

jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());

loadWithFile(Modal);

const g = globalThis as { mockSearchParams?: Record<string, string> };

type HookState = Record<string, unknown>;
const mockState: { tournament: HookState; standings: HookState; matches: HookState; knockout: HookState } = {} as never;
const mockReload = jest.fn(() => Promise.resolve());
const mockMatchesArgs: unknown[][] = [];

jest.mock('@/lib/match/use-tournament', () => ({
  useTournament: () => ({ ...mockState.tournament, reload: mockReload }),
  useTournamentStandings: () => ({ ...mockState.standings, reload: mockReload }),
  useTournamentMatches: (...a: unknown[]) => (mockMatchesArgs.push(a), { ...mockState.matches, reload: mockReload }),
  useTournamentKnockout: () => ({ ...mockState.knockout, reload: mockReload }),
}));
const mockAwardsArgs: unknown[][] = [];
jest.mock('@/lib/match/use-competition', () => ({
  useCompetitionAwards: (...a: unknown[]) => (
    mockAwardsArgs.push(a), { status: 'ready', awards: { premiumOnly: false, matchdays: [], player: null, team: null }, reload: mockReload }
  ),
  useCompetitionPowerRanking: () => ({ status: 'ready', rows: [], reload: mockReload }),
  useCompetitionStats: () => ({ status: 'ready', categories: [], reload: mockReload }),
  useCompetitionPlayerStats: () => ({ status: 'ready', rows: [], premium: false, reload: mockReload }),
}));
const mockToggleTournament = jest.fn();
let mockPinned = false;
jest.mock('@/lib/match/use-competition-pins', () => ({
  useCompetitionPins: () => ({
    status: 'ready',
    isTournamentPinned: () => mockPinned,
    toggleTournament: (...a: unknown[]) => mockToggleTournament(...a),
    toggleError: null,
  }),
}));
let mockMyTeams: HookState;
const mockMyTeamsReload = jest.fn(() => Promise.resolve());
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ ...mockMyTeams, reload: mockMyTeamsReload }) }));
const mockRegister = jest.fn();
const mockSetSquad = jest.fn();
jest.mock('@/lib/match/tournament-api', () => ({
  ...jest.requireActual('@/lib/match/tournament-api'),
  registerTeam: (...a: unknown[]) => mockRegister(...a),
  setSquad: (...a: unknown[]) => mockSetSquad(...a),
}));
// E1: the EFEK tournament's own read (only its page uses it).
let mockEfek: Record<string, unknown> = { status: 'ready', data: null };
const mockEfekReload = jest.fn();
jest.mock('@/lib/match/use-efek', () => ({ useEfekTournament: () => ({ state: mockEfek, reload: mockEfekReload }) }));
const mockStartEntry = jest.fn();
const mockWithdraw = jest.fn();
jest.mock('@/lib/tournament-entry', () => ({
  ...jest.requireActual('@/lib/tournament-entry'),
  startEntryPayment: (...a: unknown[]) => mockStartEntry(...a),
  withdrawTeam: (...a: unknown[]) => mockWithdraw(...a),
}));
const mockInitSheet = jest.fn(() => Promise.resolve({}));
const mockPresentSheet = jest.fn(() => Promise.resolve({}));
jest.mock('@stripe/stripe-react-native', () => ({
  usePaymentSheet: () => ({ initPaymentSheet: mockInitSheet, presentPaymentSheet: mockPresentSheet }),
}));
const mockRoster = jest.fn();
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  getTeamRoster: (...a: unknown[]) => mockRoster(...a),
}));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
const mockHaptic = jest.requireMock<{ haptic: Record<'tap' | 'success' | 'error', jest.Mock> }>('@/lib/haptics').haptic;
// S20A's new-team sheet as a marker: it hands back the new team.
jest.mock('@/components/community/new-team-sheet', () => {
  const RN = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    ...jest.requireActual('@/components/community/new-team-sheet'),
    // Like the real sheet: Create team closes it, then hands back the team;
    // onDismissed once it has left the screen.
    NewTeamSheet: function MockNewTeamSheet({
      visible,
      onClose,
      onCreated,
      onDismissed,
    }: {
      visible: boolean;
      onClose: () => void;
      onCreated?: (id: string) => void;
      onDismissed?: () => void;
    }) {
      const React = jest.requireActual<typeof import('react')>('react');
      const was = React.useRef(visible);
      React.useEffect(() => {
        if (was.current && !visible) onDismissed?.();
        was.current = visible;
      }, [visible, onDismissed]);
      return visible ? (
        <RN.View>
          <RN.Pressable
            testID="mock-new-team-created"
            onPress={() => {
              onClose();
              onCreated?.('new-team');
            }}>
            <RN.Text>New team</RN.Text>
          </RN.Pressable>
          <RN.Pressable testID="mock-new-team-close" onPress={onClose}>
            <RN.Text>Close</RN.Text>
          </RN.Pressable>
        </RN.View>
      ) : null;
    },
  };
});
// S22: the profile sheet records who it was opened for (its states: components/friends/profile-sheet.test.tsx).
const mockProfileCard = jest.fn();
jest.mock('@/lib/use-friends', () => ({
  ...jest.requireActual('@/lib/use-friends'),
  useProfileCard: (who: unknown) => {
    if (who) mockProfileCard(who);
    return { state: { status: 'loading' }, reload: jest.fn(), setCard: jest.fn() };
  },
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// Awards (Panos, 11 December): the tab asks who is signed in.
jest.mock('@/lib/auth', () => ({ ...jest.requireActual('@/lib/auth'), useAuth: () => ({ user: { id: 'me' } }) }));
// Premium to play: the registration sheet asks whether I have Premium (a Premium captain here).
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: 'ready', profile: { is_premium: true }, reload: jest.fn() }),
}));

// ---- Data -------------------------------------------------------------------

const player = (id: string, name: string) => ({
  profileId: id,
  name,
  avatarStyle: null,
  avatarKitColour: null,
  avatarNumber: null,
  avatarIllustration: null,
});

const tournament = (over: Partial<Tournament> = {}): Tournament => ({
  id: 'T1',
  name: 'Nuevo Campo Cup',
  area: 'Limassol',
  country: 'CY',
  format: '5-a-side',
  status: 'registration',
  comingSoon: false,
  signUp: 'open',
  startDate: null,
  endDate: null,
  venueId: null,
  venueName: null,
  maxTeams: 16,
  teamsCount: 3,
  entryFeeCents: 1200,
  championTeamId: null,
  registrationDeadline: null,
  matchMinutes: 50,
  squadMin: 5,
  squadMax: 7,
  progress: { played: 0, total: 0 },
  featured: null,
  teams: [],
  myTeams: [],
  ...over,
});

const team = (id: string, name: string, role = 'captain', kit: string | null = 'kitGreen') => ({
  role,
  team: { id, name, kit_colour: kit, deleted_at: null },
});

const roster = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ profile_id: `p${i + 1}`, username: null, full_name: `Player ${i + 1}`, role: 'player', joined_at: '' }));

const fixture = (over: Partial<TournamentFixture> = {}): TournamentFixture => ({
  fixtureId: 'f1',
  stage: 'group',
  group: 'A',
  slot: 'A-1',
  kickoffAt: '2026-12-06T17:00:00Z',
  status: 'scheduled',
  homeTeamId: 'ta',
  homeTeamName: 'Kato United',
  homeKitColour: 'kitRed',
  awayTeamId: 'tb',
  awayTeamName: 'Paphos 5',
  awayKitColour: 'kitBlue',
  homeScore: null,
  awayScore: null,
  homePens: null,
  awayPens: null,
  decidedBy: null,
  winnerTeamId: null,
  matchId: null,
  ...over,
});

const slot = (name: string, stage: KnockoutSlot['stage'], homeSource: string, awaySource: string, over: Partial<KnockoutSlot> = {}): KnockoutSlot => ({
  stage,
  slot: name,
  homeSource,
  awaySource,
  ...over,
});

const SLOTS: KnockoutSlot[] = [
  slot('QF1', 'qf', 'A1', 'D2'),
  slot('QF2', 'qf', 'A2', 'B1'),
  slot('QF3', 'qf', 'B2', 'C1'),
  slot('QF4', 'qf', 'C2', 'D1'),
  slot('SF1', 'sf', 'Winner QF1', 'Winner QF3'),
  slot('SF2', 'sf', 'Winner QF2', 'Winner QF4'),
  slot('F', 'final', 'Winner SF1', 'Winner SF2'),
];

const groupRow = (teamId: string, teamName: string, pos: number, points: number) => ({
  pos,
  teamId,
  teamName,
  kitColour: 'kitRed',
  played: 3,
  won: points / 3,
  drawn: 0,
  lost: 3 - points / 3,
  goalsFor: 5,
  goalsAgainst: 3,
  goalDiff: 2,
  points,
  qualifies: pos <= 2,
});

const RULES = "Teams level on points: goal difference, then goals scored, then head-to-head, then the organiser's draw.";

beforeEach(() => {
  jest.clearAllMocks();
  mockMatchesArgs.length = 0;
  mockAwardsArgs.length = 0;
  g.mockSearchParams = { id: 'T1' };
  mockPinned = false;
  mockEfek = { status: 'ready', data: null };
  mockState.tournament = { status: 'ready', tournament: tournament() };
  mockState.standings = { status: 'ready', standings: { rules: RULES, groups: [] } };
  mockState.matches = { status: 'ready', matches: [] };
  mockState.knockout = { status: 'ready', slots: SLOTS };
  mockMyTeams = { status: 'ready', teams: [team('c1', 'Kato United')] };
  mockRoster.mockResolvedValue({ data: roster(6), error: null });
  mockRegister.mockResolvedValue({ error: null });
  mockSetSquad.mockResolvedValue({ error: null });
});

async function openPage() {
  await render(<TournamentPage />);
}

const tab = (name: string) => fireEvent.press(screen.getByTestId(`competition-tab-${name}`));

// ---- Tests ------------------------------------------------------------------

describe('Tournament page: states', () => {
  it('loading shows the skeleton', async () => {
    mockState.tournament = { status: 'loading' };
    await openPage();
    expect(screen.getByTestId('league-page-skeleton')).toBeTruthy();
  });

  it('not found: one line and Back to leagues', async () => {
    mockState.tournament = { status: 'error', message: 'tournament_not_found' };
    await openPage();
    expect(screen.getByText('Tournament not found')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to leagues' }));
    // Android re-check (12 December): straight to the Leagues screen, even when
    // the page was opened from Home (back went Home).
    expect(router.dismissTo).toHaveBeenCalledWith('/leagues');
    expect(router.back).not.toHaveBeenCalled();
  });

  it('an error: one line and Try again', async () => {
    mockState.tournament = { status: 'error', message: 'offline' };
    await openPage();
    expect(screen.getByText('Couldn’t load this tournament.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalled();
  });

  it('Coming soon, even from a link, opens the Coming soon screen (image 17)', async () => {
    mockState.tournament = { status: 'ready', tournament: tournament({ status: 'coming_soon', comingSoon: true }) };
    await openPage();
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/leagues/coming-soon',
      params: { kind: 'tournament', name: 'Nuevo Campo Cup', scope: 'limassol', format: '5-a-side', teams: '16' },
    });
    expect(screen.queryByTestId('competition-tab-overview')).toBeNull();
  });
});

describe('Tournament page: header', () => {
  it('name, the Limassol and 5-a-side tournament pills, the NC badge and the tournament tabs with Knockout', async () => {
    await openPage();
    expect(screen.getByText('Nuevo Campo Cup')).toBeTruthy();
    expect(screen.getAllByTestId(/^competition-facts-\d$/).map((p) => p.props.accessibilityLabel)).toEqual(['Limassol', '5-a-side tournament']);
    expect(screen.getByText('NC', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual([
      'Overview',
      'Matches',
      'Standings',
      'Player stats, Premium',
      'Knockout',
      'Team stats',
      'Power rankings',
    ]);
    expect(tournamentFacts({ area: 'island-wide', format: '7-a-side' })).toEqual(['Cyprus', '7-a-side tournament']);
  });

  it('the star pins the tournament', async () => {
    await openPage();
    await fireEvent.press(screen.getByTestId('competition-pin'));
    expect(mockToggleTournament).toHaveBeenCalledWith('T1');
  });

  it('finished (Panos, 11 December): the trophy, «Tournament · Finished», teams, format and winners pills, and Awards after Standings', async () => {
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({
        status: 'finished',
        championTeamId: 'k1',
        teamsCount: 16,
        teams: [{ teamId: 'k1', teamName: 'Kato United', kitColour: 'kitGreen', group: 'A' }] as Tournament['teams'],
      }),
    };
    await openPage();
    expect(screen.getByTestId('competition-trophy', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('NC', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('competition-status')).toHaveTextContent('Tournament · Finished');
    expect(screen.getAllByTestId(/^competition-facts-\d$/).map((p) => p.props.accessibilityLabel)).toEqual([
      '16 teams',
      '5-a-side',
      'Winners: Kato United',
    ]);
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual([
      'Overview',
      'Matches',
      'Standings',
      'Awards',
      'Player stats, Premium',
      'Knockout',
      'Team stats',
      'Power rankings',
    ]);
    await tab('awards');
    expect(screen.getByTestId('tournament-awards')).toBeTruthy();
    expect(mockAwardsArgs).toContainEqual(['T1', null]);
  });

  it('the Golden Boot opens the scorers for this tournament', async () => {
    mockState.tournament = { status: 'ready', tournament: tournament({ status: 'finished' }) };
    g.mockSearchParams = { id: 'T1', tab: 'awards' };
    await openPage();
    await fireEvent.press(screen.getByTestId('awards-golden-boot'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/tournament/scorers/[id]', params: { id: 'T1' } });
  });

  it('a finished EFEK tournament (no longer the running one) gets the same Awards tab', async () => {
    mockState.tournament = { status: 'ready', tournament: tournament({ status: 'finished', efek: true } as Partial<Tournament>) };
    mockEfek = { status: 'ready', data: null };
    g.mockSearchParams = { id: 'T1', tab: 'awards' };
    await openPage();
    expect(screen.queryByTestId('efek-tournament-page')).toBeNull();
    expect(screen.getByTestId('tournament-awards')).toBeTruthy();
  });

  it('not finished: no Awards tab, and ?tab=awards opens the Overview', async () => {
    mockState.tournament = { status: 'ready', tournament: tournament({ status: 'knockout' }) };
    g.mockSearchParams = { id: 'T1', tab: 'awards' };
    await openPage();
    expect(screen.queryByTestId('competition-tab-awards')).toBeNull();
    expect(screen.queryByTestId('tournament-awards')).toBeNull();
    expect(screen.queryByTestId('competition-status')).toBeNull();
    expect(screen.getByTestId('competition-tab-overview').props.accessibilityState).toEqual({ selected: true });
  });

  it('?tab=knockout opens the Knockout tab', async () => {
    g.mockSearchParams = { id: 'T1', tab: 'knockout' };
    await openPage();
    expect(screen.getByTestId('tournament-knockout')).toBeTruthy();
  });
});

describe('Overview', () => {
  // One sign-up status (Panos, 1 December): the server's signUp, the same
  // field Home's featured card shows. Image 13: the stage card is the stage
  // to come; the sign-up card says the status once. No "Coming soon" on an
  // open sign-up, even before the dates are set.
  it('sign-up open: the stage to come, Sign-up open once, the entry fee line, teams in and Register team', async () => {
    await openPage();
    const stage = screen.getByTestId('tournament-stage-card');
    expect(within(stage).getByText('Group stage')).toBeTruthy();
    expect(within(stage).getByText('Upcoming')).toBeTruthy();
    expect(within(screen.getByTestId('tournament-registration')).getByText('Sign-up open')).toBeTruthy();
    expect(screen.getAllByText('Sign-up open')).toHaveLength(1);
    expect(screen.queryByText(/Coming soon/)).toBeNull();
    // Android bug hunt 12 Dec (bug 33): the status and its chips no longer touch.
    const stack = screen.getByTestId('tournament-registration-stack');
    expect(Number(StyleSheet.flatten(stack.props.style).gap)).toBeGreaterThan(0);
    expect(within(stack).getByTestId('tournament-sign-up-status')).toBeTruthy();
    expect(within(stack).getByTestId('tournament-teams-count')).toBeTruthy();
    // No dates and no venue yet: no line for them.
    expect(screen.queryByTestId('tournament-dates')).toBeNull();
    expect(screen.getByTestId('tournament-entry-fee')).toHaveTextContent('€12 per player');
    expect(screen.getByTestId('tournament-teams-count')).toHaveTextContent('3 of 16 teams');
    expect(screen.getByTestId('tournament-register')).toBeTruthy();
    // No awards before the groups start.
    expect(screen.queryByTestId('competition-player-of-season')).toBeNull();
  });

  it('sign-up closed (its deadline passed): Sign-up closed, and no Register team', async () => {
    mockState.tournament = { status: 'ready', tournament: tournament({ signUp: 'closed' }) };
    await openPage();
    expect(within(screen.getByTestId('tournament-registration')).getByText('Sign-up closed')).toBeTruthy();
    expect(screen.queryByText('Sign-up open')).toBeNull();
    expect(screen.queryByTestId('tournament-register')).toBeNull();
  });

  it('the venue without dates: the venue alone', async () => {
    mockState.tournament = { status: 'ready', tournament: tournament({ venueName: 'Nuevo Campo' }) };
    await openPage();
    expect(screen.getByTestId('tournament-dates')).toHaveTextContent(/^Nuevo Campo$/);
  });

  it('dates and the venue once set', async () => {
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({ startDate: '2026-12-06', endDate: '2026-12-14', venueName: 'Nuevo Campo' }),
    };
    await openPage();
    expect(screen.getAllByTestId('tournament-dates-fact').map((p) => p.props.accessibilityLabel)).toEqual(['6–14 Dec', 'Nuevo Campo']);
    expect(within(screen.getByTestId('tournament-stage-card')).getByText('Upcoming')).toBeTruthy();
  });

  it('my team and its squad; a player opens their profile; Edit squad while the server allows it', async () => {
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({
        myTeams: [
          { teamId: 'c1', teamName: 'Kato United', kitColour: 'kitGreen', isCaptain: true, canEditSquad: true, squad: [player('p1', 'Andreas')] },
        ],
      }),
    };
    await openPage();
    expect(within(screen.getByTestId('tournament-my-squad')).getByText('Kato United')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tournament-squad-p1'));
    // S22: from a list, the player opens as the profile sheet.
    expect(mockProfileCard).toHaveBeenLastCalledWith({ profileId: 'p1' });
    expect(router.push).not.toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p1' } });
    // S22: your team opens its team page.
    await fireEvent.press(screen.getByTestId('tournament-my-team'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'c1' } });
    expect(screen.getByTestId('tournament-edit-squad')).toBeTruthy();
    expect(screen.queryByTestId('tournament-register')).toBeNull();
  });

  it('T1: registered short, my team shows the starters line until it has enough', async () => {
    const mine = (squad: ReturnType<typeof player>[]) => ({
      teamId: 'c1',
      teamName: 'Kato United',
      kitColour: 'kitGreen',
      isCaptain: true,
      canEditSquad: true,
      place: 'spot' as const,
      squad: squad.map((p) => ({ ...p, role: 'starter' as const })),
    });
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({ registrationDeadline: '2026-12-05T16:00:00Z', myTeams: [mine([player('p1', 'Andreas')])] }),
    };
    await openPage();
    expect(screen.getByTestId('tournament-my-squad-short')).toHaveTextContent(
      '1 of 5 starters. Add players before Sat 5 Dec, 18:00.',
    );
    expect(screen.getByTestId('tournament-edit-squad')).toBeTruthy();
  });

  it('T1: enough starters, or sign-up closed: no starters line', async () => {
    const five = ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => ({ ...player(id, id), role: 'starter' as const }));
    const team = { teamId: 'c1', teamName: 'Kato United', kitColour: 'kitGreen', isCaptain: true, canEditSquad: true, squad: five };
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({ registrationDeadline: '2026-12-05T16:00:00Z', myTeams: [team] }),
    };
    await openPage();
    expect(screen.queryByTestId('tournament-my-squad-short')).toBeNull();
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({
        signUp: 'closed',
        registrationDeadline: '2026-12-05T16:00:00Z',
        myTeams: [{ ...team, canEditSquad: false, squad: five.slice(0, 1) }],
      }),
    };
    await openPage();
    expect(screen.queryByTestId('tournament-my-squad-short')).toBeNull();
  });

  it('in the group stage: progress, the awards as "of the tournament", read with the tournament id', async () => {
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({ status: 'groups', progress: { played: 6, total: 24 } }),
    };
    await openPage();
    expect(within(screen.getByTestId('tournament-stage-card')).getByText('Group stage')).toBeTruthy();
    expect(screen.getByTestId('tournament-progress').props.accessibilityValue.now).toBe(25);
    expect(screen.getByText('Player of the tournament')).toBeTruthy();
    expect(mockAwardsArgs[0][0]).toBe('T1');
    expect(screen.queryByTestId('tournament-registration')).toBeNull();
  });

  it('stage states', () => {
    expect(stageState({ status: 'finished', startDate: null, endDate: null })).toBe('Finished');
    expect(stageState({ status: 'knockout', startDate: null, endDate: null })).toBe('In progress');
    expect(stageState({ status: 'registration', startDate: '2026-12-06', endDate: null })).toBe('Upcoming');
    // Sign-up open is never "Coming soon" (that's the not-yet-open status).
    expect(stageState({ status: 'registration', startDate: null, endDate: null })).toBe('Upcoming');
  });
});

describe('Registration', () => {
  // Reduce Motion: a closed sheet leaves at once, so the next one can open.
  beforeEach(() => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  });

  it('only my captained teams not yet in can register', () => {
    const mine = [team('c1', 'A'), team('p1', 'B', 'player'), { role: 'captain', team: { id: 'gone', name: 'C', deleted_at: 'x' } }, team('c2', 'D')];
    expect(
      teamsToRegister(mine as never, { myTeams: [{ teamId: 'c2' } as never] }).map((m) => m.team.id),
    ).toEqual(['c1']);
  });

  it('Register team: the team, its kit, the squad from its players, then Register sends it', async () => {
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    await screen.findByTestId('tournament-register-roster');
    expect(mockRoster).toHaveBeenCalledWith('c1');
    expect(screen.getByTestId('tournament-register-kit-green')).toBeSelected();
    // Six players, all picked (within 5–7).
    expect(screen.getByText('Squad 6/5–7')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tournament-register-kit-sky'));
    await fireEvent.press(screen.getByTestId('tournament-register-player-p6'));
    expect(screen.getByText('Squad 5/5–7')).toBeTruthy();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-register-submit'));
    });
    expect(mockRegister).toHaveBeenCalledWith('T1', 'c1', 'kitSky', ['p1', 'p2', 'p3', 'p4', 'p5'], []);
    expect(mockHaptic.success).toHaveBeenCalled();
    expect(mockReload).toHaveBeenCalled();
  });

  it('a squad outside the limits can’t be sent', async () => {
    mockRoster.mockResolvedValue({ data: roster(9), error: null });
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    await screen.findByTestId('tournament-register-roster');
    // Nine is more than 7: nobody picked to start.
    expect(screen.getByText('Squad 0/5–7')).toBeTruthy();
    expect(screen.getByTestId('tournament-register-submit')).toBeDisabled();
  });

  it('a refused registration says why in one line', async () => {
    mockRegister.mockResolvedValue({ error: { message: 'player_in_other_squad' } });
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    await screen.findByTestId('tournament-register-roster');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-register-submit'));
    });
    expect(screen.getByTestId('tournament-register-error')).toHaveTextContent('A player is already in another squad. Remove them.');
    expect(mockHaptic.error).toHaveBeenCalled();
  });

  it('the roster failing to load says so', async () => {
    mockRoster.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    await screen.findByText('Couldn’t load the players. Try again.');
  });

  it('Edit squad saves the squad', async () => {
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({
        myTeams: [
          {
            teamId: 'c1',
            teamName: 'Kato United',
            kitColour: 'kitGreen',
            isCaptain: true,
            canEditSquad: true,
            squad: ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => player(id, id)),
          },
        ],
      }),
    };
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-edit-squad'));
    await screen.findByTestId('tournament-register-roster');
    await fireEvent.press(screen.getByTestId('tournament-register-player-p6'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-register-submit'));
    });
    expect(mockSetSquad).toHaveBeenCalledWith('T1', 'c1', ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'], ['p6']);
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('no team to register: one line and Make a team, which comes back to registration', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    expect(within(screen.getByTestId('tournament-register-empty')).getByText('No team to register')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tournament-register-make-team'));
    // The new team, once made, is mine to register.
    mockMyTeamsReload.mockImplementationOnce(() => {
      mockMyTeams = { status: 'ready', teams: [team('new-team', 'Owls')] };
      return Promise.resolve();
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mock-new-team-created'));
    });
    expect(mockMyTeamsReload).toHaveBeenCalled();
    await screen.findByTestId('tournament-register-roster');
    expect(mockRoster).toHaveBeenCalledWith('new-team');
  });

  // Panos, 1 December: iOS can't show a sheet while another is leaving, so
  // each sheet opens once the other has gone (onDismissed); before, the
  // screen hung.
  it('Make a team opens New team only once the registration sheet has gone', async () => {
    // With motion: the registration sheet slides out first.
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    jest.useFakeTimers();
    try {
      mockMyTeams = { status: 'ready', teams: [] };
      await openPage();
      await fireEvent.press(screen.getByTestId('tournament-register'));
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      await fireEvent.press(screen.getByTestId('tournament-register-make-team'));
      // Still leaving: New team waits.
      expect(screen.queryByTestId('mock-new-team-created')).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.getByTestId('mock-new-team-created')).toBeTruthy();
      expect(screen.queryByTestId('tournament-register-empty')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('back to registration with the new team selected, even beside another team', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    await fireEvent.press(screen.getByTestId('tournament-register-make-team'));
    await screen.findByTestId('mock-new-team-created');
    mockMyTeamsReload.mockImplementationOnce(() => {
      mockMyTeams = { status: 'ready', teams: [team('c9', 'Lions'), team('new-team', 'Owls')] };
      return Promise.resolve();
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mock-new-team-created'));
    });
    await screen.findByTestId('tournament-register-roster');
    expect(screen.getByTestId('tournament-register-team-new-team')).toBeSelected();
    expect(screen.getByTestId('tournament-register-team-c9')).not.toBeSelected();
    expect(mockRoster).toHaveBeenLastCalledWith('new-team');
  });

  it('closing New team leaves a working page: Register team opens registration again', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    await fireEvent.press(screen.getByTestId('tournament-register-make-team'));
    await act(async () => {
      await fireEvent.press(await screen.findByTestId('mock-new-team-close'));
    });
    expect(screen.queryByTestId('mock-new-team-created')).toBeNull();
    expect(screen.queryByTestId('tournament-register-empty')).toBeNull();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    expect(await screen.findByTestId('tournament-register-empty')).toBeTruthy();
  });

  it('closing registration leaves a working page: Register team opens it again', async () => {
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    await screen.findByTestId('tournament-register-roster');
    await act(async () => {
      const close = screen.getAllByLabelText('Close');
      await fireEvent.press(close[close.length - 1]);
    });
    expect(screen.queryByTestId('tournament-register-roster')).toBeNull();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    expect(await screen.findByTestId('tournament-register-roster')).toBeTruthy();
  });
});

describe('Matches', () => {
  it('By date by default, with AP and the shootout after penalties', async () => {
    mockState.matches = {
      status: 'ready',
      matches: [
        fixture({
          fixtureId: 'q1',
          stage: 'qf',
          group: null,
          slot: 'QF1',
          status: 'completed',
          homeScore: 1,
          awayScore: 1,
          homePens: 4,
          awayPens: 3,
          winnerTeamId: 'ta',
        }),
      ],
    };
    await openPage();
    await tab('matches');
    expect(screen.getByTestId('tournament-matches-date')).toBeSelected();
    const row = screen.getByTestId('tournament-match-q1-card');
    expect(within(row).getByText('AP')).toBeTruthy();
    expect(within(screen.getByTestId('tournament-match-q1-score')).getByText('1 : 1')).toBeTruthy();
    expect(screen.getByTestId('tournament-match-pens-q1')).toHaveTextContent('AP 4 : 3');
    // VoiceOver reads the score as Community does (scoreSpeech), then the shootout.
    expect(screen.getByTestId('tournament-match-q1').props.accessibilityLabel).toContain('AP, Kato United 1, Paphos 5 1, AP 4 : 3');
  });

  it('By group and By round', async () => {
    mockState.matches = {
      status: 'ready',
      matches: [fixture({ fixtureId: 'a1' }), fixture({ fixtureId: 'b1', group: 'B' }), fixture({ fixtureId: 's1', stage: 'sf', group: null, slot: 'SF1' })],
    };
    await openPage();
    await tab('matches');
    await fireEvent.press(screen.getByTestId('tournament-matches-group'));
    expect(screen.getByText('Group A')).toBeTruthy();
    expect(screen.getByText('Group B')).toBeTruthy();
    expect(screen.queryByTestId('tournament-match-s1')).toBeNull();
    await fireEvent.press(screen.getByTestId('tournament-matches-round'));
    expect(screen.getByText('Semi-finals')).toBeTruthy();
  });

  it('a team name opens the team; a row with a match opens it', async () => {
    mockState.matches = { status: 'ready', matches: [fixture({ matchId: 'm9' })] };
    await openPage();
    await tab('matches');
    await fireEvent.press(screen.getAllByRole('link', { name: 'Open Kato United' })[0]);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'ta' } });
    await fireEvent.press(screen.getByTestId('tournament-match-f1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/match/[id]', params: { id: 'm9' } });
  });

  it('loading, error with Try again, and empty with one button', async () => {
    mockState.matches = { status: 'loading' };
    const view = await render(<TournamentPage />);
    await tab('matches');
    expect(screen.getByTestId('tournament-matches-skeleton')).toBeTruthy();
    await act(async () => view.unmount());
    mockState.matches = { status: 'error', message: 'x' };
    const again = await render(<TournamentPage />);
    await tab('matches');
    expect(screen.getByText('Couldn’t load the matches.')).toBeTruthy();
    await act(async () => again.unmount());
    mockState.matches = { status: 'ready', matches: [] };
    await render(<TournamentPage />);
    await tab('matches');
    expect(screen.getByText('No matches yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'See standings' }));
    expect(screen.getByTestId('tournament-standings')).toBeTruthy();
  });

  it('By team reads one team’s matches', async () => {
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({ teams: [{ teamId: 'ta', teamName: 'Kato United', kitColour: 'kitRed', group: 'A', groupPos: 1 }] }),
    };
    await openPage();
    await tab('matches');
    await fireEvent.press(screen.getByTestId('tournament-matches-team'));
    await fireEvent.press(screen.getByText('Kato United'));
    expect(mockMatchesArgs[mockMatchesArgs.length - 1]).toEqual(['T1', 'ta']);
  });
});

describe('Standings', () => {
  it('one table per group, the top two marked for the quarter-finals, my team highlighted, and Rules', async () => {
    mockState.standings = {
      status: 'ready',
      standings: {
        rules: RULES,
        groups: [
          { group: 'A', needsDraw: false, rows: [groupRow('c1', 'Kato United', 1, 9), groupRow('t2', 'Lions', 2, 6), groupRow('t3', 'Owls', 3, 3), groupRow('t4', 'Bulls', 4, 0)] },
          { group: 'B', needsDraw: false, rows: [] },
        ],
      },
    };
    await openPage();
    await tab('standings');
    expect(screen.getByTestId('tournament-group-A')).toBeTruthy();
    expect(screen.queryByTestId('tournament-group-B')).toBeNull();
    expect(screen.getAllByTestId('tournament-standings-qualifies')).toHaveLength(2);
    expect(screen.getByTestId('tournament-standings-row-mine').props.accessibilityLabel).toContain('Kato United');
    await fireEvent.press(screen.getByTestId('tournament-standings-rules'));
    expect(screen.getByTestId('tournament-standings-rules-text')).toHaveTextContent(RULES);
  });

  // N4c-3: the server's rulesCode picks the app's words; its English `rules`
  // (kept for app builds on phones) is not shown once the code is there.
  it('Rules shows the words for the server’s code: English word for word, Greek on a Greek phone, never cut', async () => {
    mockState.standings = {
      status: 'ready',
      standings: {
        rules: 'server text',
        rulesCode: 'tournament_tiebreaks',
        groups: [{ group: 'A', needsDraw: false, rows: [groupRow('c1', 'Kato United', 1, 9), groupRow('t2', 'Lions', 2, 6)] }],
      },
    };
    await openPage();
    await tab('standings');
    await fireEvent.press(screen.getByTestId('tournament-standings-rules'));
    expect(screen.getByTestId('tournament-standings-rules-text')).toHaveTextContent(RULES);
    expect(screen.getByTestId('tournament-standings-rules-text').props.numberOfLines).toBeUndefined();
    await act(() => i18n.changeLanguage('el'));
    try {
      expect(screen.getByTestId('tournament-standings-rules-text')).toHaveTextContent(
        'Ομάδες ισόβαθμες: διαφορά τερμάτων, μετά γκολ υπέρ, μετά τα μεταξύ τους αποτελέσματα, μετά κλήρωση της διοργάνωσης.'
      );
    } finally {
      await act(() => i18n.changeLanguage('en'));
    }
  });

  it('before the groups: one line and See matches; loading and error', async () => {
    await openPage();
    await tab('standings');
    expect(screen.getByText('No groups yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'See matches' }));
    expect(screen.getByTestId('competition-tab-matches').props.accessibilityState).toEqual({ selected: true });
  });

  it('loading and error', async () => {
    mockState.standings = { status: 'loading' };
    const view = await render(<TournamentPage />);
    await tab('standings');
    expect(screen.getByTestId('tournament-standings-skeleton')).toBeTruthy();
    await act(async () => view.unmount());
    mockState.standings = { status: 'error', message: 'x' };
    await render(<TournamentPage />);
    await tab('standings');
    expect(screen.getByText('Couldn’t load the standings.')).toBeTruthy();
  });
});

describe('Knockout', () => {
  it('the fixed quarter-finals in bracket order, then SF1 = W QF1 v W QF3 and SF2 = W QF2 v W QF4, then the final', async () => {
    await openPage();
    await tab('knockout');
    const ids = screen
      .getAllByTestId(/^tournament-knockout-(QF\d|SF\d|F)$/)
      .map((el) => el.props.testID);
    expect(ids).toEqual([
      'tournament-knockout-QF1',
      'tournament-knockout-QF3',
      'tournament-knockout-QF2',
      'tournament-knockout-QF4',
      'tournament-knockout-SF1',
      'tournament-knockout-SF2',
      'tournament-knockout-F',
    ]);
    // Bug hunt 15 Dec, bug 9: a group place reads "Group A #1" (was "A1").
    expect(screen.getByTestId('tournament-knockout-QF1-home')).toHaveTextContent('Group A #1');
    expect(screen.getByTestId('tournament-knockout-QF1-away')).toHaveTextContent('Group D #2');
    expect(screen.getByTestId('tournament-knockout-QF2-home')).toHaveTextContent('Group A #2');
    expect(screen.getByTestId('tournament-knockout-QF2-away')).toHaveTextContent('Group B #1');
    expect(screen.getByTestId('tournament-knockout-QF3-home')).toHaveTextContent('Group B #2');
    expect(screen.getByTestId('tournament-knockout-QF3-away')).toHaveTextContent('Group C #1');
    expect(screen.getByTestId('tournament-knockout-QF4-home')).toHaveTextContent('Group C #2');
    expect(screen.getByTestId('tournament-knockout-QF4-away')).toHaveTextContent('Group D #1');
    expect(screen.getByTestId('tournament-knockout-SF1-home')).toHaveTextContent('Winner QF1');
    expect(screen.getByTestId('tournament-knockout-SF1-away')).toHaveTextContent('Winner QF3');
    expect(screen.getByTestId('tournament-knockout-SF2-home')).toHaveTextContent('Winner QF2');
    expect(screen.getByTestId('tournament-knockout-SF2-away')).toHaveTextContent('Winner QF4');
  });

  it('a known team opens its page; a drawn game shows AP with the shootout; the champion when finished', async () => {
    const final = slot('F', 'final', 'Winner SF1', 'Winner SF2', {
      fixtureId: 'fF',
      status: 'completed',
      homeTeamId: 'ta',
      homeTeamName: 'Kato United',
      homeKitColour: 'kitRed',
      awayTeamId: 'tb',
      awayTeamName: 'Paphos 5',
      awayKitColour: 'kitBlue',
      homeScore: 2,
      awayScore: 2,
      homePens: 5,
      awayPens: 4,
      winnerTeamId: 'ta',
      matchId: null,
    });
    mockState.knockout = { status: 'ready', slots: [...SLOTS.slice(0, 6), final] };
    mockState.tournament = { status: 'ready', tournament: tournament({ status: 'finished', championTeamId: 'ta' }) };
    await openPage();
    await tab('knockout');
    expect(screen.getByTestId('tournament-knockout-F-status')).toHaveTextContent('AP 5 : 4');
    expect(within(screen.getByTestId('tournament-champion')).getByText('Kato United')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('tournament-knockout-F')).getByRole('link', { name: 'Open Paphos 5' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 'tb' } });
  });

  it('no champion before the close', async () => {
    await openPage();
    await tab('knockout');
    expect(screen.queryByTestId('tournament-champion')).toBeNull();
  });

  it('loading and error with Try again', async () => {
    mockState.knockout = { status: 'loading' };
    const view = await render(<TournamentPage />);
    await tab('knockout');
    expect(screen.getByTestId('tournament-knockout-skeleton')).toBeTruthy();
    await act(async () => view.unmount());
    mockState.knockout = { status: 'error', message: 'x' };
    await render(<TournamentPage />);
    await tab('knockout');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalled();
  });
});

describe('Words', () => {
  it('buttons and tabs are 1-3 words', async () => {
    await openPage();
    const labels = [
      ...screen.getAllByRole('tab').map((t) => (t.props.accessibilityLabel as string).replace(', Premium', '')),
      screen.getByTestId('tournament-register').props.accessibilityLabel as string,
    ];
    for (const label of labels) expect(label.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
  });
});

// ---- S10B: the entry fee, starters and subs, the waiting list, withdrawing ---
// (spec 13 "Tournament entry (S10B)")

const squadMember = (id: string, name: string, role: 'starter' | 'sub', paid: boolean) => ({ ...player(id, name), role, paid });

const mySquad = (over: Record<string, unknown> = {}) => ({
  teamId: 'c1',
  teamName: 'Kato United',
  kitColour: 'kitGreen',
  isCaptain: true,
  canEditSquad: true,
  canWithdraw: true,
  place: 'spot',
  waitingPosition: null,
  squad: [squadMember('p1', 'Andreas', 'starter', true), squadMember('p6', 'Marios', 'sub', false)],
  ...over,
});

describe('S10B: the squad and paying', () => {
  beforeEach(() => {
    mockStartEntry.mockReset();
    mockWithdraw.mockReset();
    mockInitSheet.mockClear();
    mockPresentSheet.mockClear();
  });

  it('each member: Starter or Sub, and a paid or unpaid tick', async () => {
    mockState.tournament = { status: 'ready', tournament: tournament({ myTeams: [mySquad()] as never }) };
    await openPage();
    expect(screen.getByTestId('tournament-squad-p1-role')).toHaveTextContent('Starter');
    expect(screen.getByTestId('tournament-squad-p6-role')).toHaveTextContent('Sub');
    expect(screen.getByTestId('tournament-squad-p1-paid').props.accessibilityLabel).toBe('Paid');
    expect(screen.getByTestId('tournament-squad-p6-paid').props.accessibilityLabel).toBe('Unpaid');
  });

  it('an unpaid member sees Pay €12.00 and the deadline in Cyprus time, both from the server', async () => {
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({
        myTeams: [mySquad()] as never,
        myEntry: { canPay: true, paid: false, amountCents: 1200, deadline: '2026-12-05T16:00:00Z' },
      } as never),
    };
    await openPage();
    expect(screen.getByTestId('tournament-pay')).toHaveTextContent('Pay €12.00');
    expect(screen.getByTestId('tournament-pay-deadline')).toHaveTextContent('By Sat 5 Dec, 18:00');
  });

  it("Pay: the server starts the payment, Stripe's sheet takes it, then the page reloads", async () => {
    mockStartEntry.mockResolvedValue({ ok: true, clientSecret: 'pi_secret', customerId: 'cus_1', amountCents: 1200 });
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({
        myTeams: [mySquad()] as never,
        myEntry: { canPay: true, paid: false, amountCents: 1200, deadline: '2026-12-05T16:00:00Z' },
      } as never),
    };
    await openPage();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-pay'));
    });
    expect(mockStartEntry).toHaveBeenCalledWith('T1');
    expect(mockInitSheet).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentClientSecret: 'pi_secret', customerId: 'cus_1' }));
    expect(mockPresentSheet).toHaveBeenCalled();
    expect(mockHaptic.success).toHaveBeenCalled();
    expect(mockReload).toHaveBeenCalled();
  });

  it('a refusal: one line, no payment sheet', async () => {
    mockStartEntry.mockResolvedValue({ ok: false, message: 'The deadline has passed.' });
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({
        myTeams: [mySquad()] as never,
        myEntry: { canPay: true, paid: false, amountCents: 1200, deadline: '2026-12-05T16:00:00Z' },
      } as never),
    };
    await openPage();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-pay'));
    });
    expect(screen.getByTestId('tournament-pay-error')).toHaveTextContent('The deadline has passed.');
    expect(mockPresentSheet).not.toHaveBeenCalled();
  });

  it('paid, or nothing to pay: no Pay button', async () => {
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({ myTeams: [mySquad()] as never, myEntry: { canPay: false, paid: true, amountCents: 1200, deadline: null } } as never),
    };
    await openPage();
    expect(screen.queryByTestId('tournament-pay')).toBeNull();
  });

  it('a waiting team shows its place in line', async () => {
    mockState.tournament = {
      status: 'ready',
      tournament: tournament({ myTeams: [mySquad({ place: 'waiting', waitingPosition: 2 })] as never }),
    };
    await openPage();
    expect(screen.getByTestId('tournament-waiting')).toHaveTextContent('Waiting · 2nd');
  });

  it('the captain withdraws his team after confirming; the page reloads', async () => {
    mockWithdraw.mockResolvedValue({ ok: true });
    mockState.tournament = { status: 'ready', tournament: tournament({ myTeams: [mySquad()] as never }) };
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-withdraw'));
    expect(mockWithdraw).not.toHaveBeenCalled();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-withdraw-confirm'));
    });
    expect(mockWithdraw).toHaveBeenCalledWith('T1', 'c1');
    expect(mockReload).toHaveBeenCalled();
  });

  it("no Withdraw when the server says it can't (after the deadline, or not the captain)", async () => {
    mockState.tournament = { status: 'ready', tournament: tournament({ myTeams: [mySquad({ canWithdraw: false })] as never }) };
    await openPage();
    expect(screen.queryByTestId('tournament-withdraw')).toBeNull();
  });
});

describe('S10B: marking subs when registering', () => {
  it('the first five picked are starters; a tap makes one a sub, and Register sends the subs', async () => {
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    await screen.findByTestId('tournament-register-roster');
    expect(screen.getByTestId('tournament-register-role-p1')).toHaveTextContent('Starter');
    expect(screen.getByTestId('tournament-register-role-p6')).toHaveTextContent('Sub');
    // Swap: p6 a starter, p5 a sub.
    await fireEvent.press(screen.getByTestId('tournament-register-role-p5'));
    await fireEvent.press(screen.getByTestId('tournament-register-role-p6'));
    expect(screen.getByTestId('tournament-register-role-p5')).toHaveTextContent('Sub');
    expect(screen.getByTestId('tournament-register-role-p6')).toHaveTextContent('Starter');
    await act(async () => {
      await fireEvent.press(screen.getByTestId('tournament-register-submit'));
    });
    expect(mockRegister).toHaveBeenCalledWith('T1', 'c1', 'kitGreen', ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'], ['p5']);
  });

  it('Register needs exactly five starters', async () => {
    await openPage();
    await fireEvent.press(screen.getByTestId('tournament-register'));
    await screen.findByTestId('tournament-register-roster');
    await fireEvent.press(screen.getByTestId('tournament-register-role-p1'));
    expect(screen.getByText('4 starters, 2 subs')).toBeTruthy();
    expect(screen.getByTestId('tournament-register-submit')).toBeDisabled();
  });
});

// Panos, 7 December: the EFEK tournament has no structure yet (no groups,
// knockout or team limit), so its page is its sign-up card and Teams signed
// up, not the 16-team tabs; and its area reads "UK", not "Uk".
describe('the EFEK tournament page', () => {
  const efekHeader = () =>
    tournament({ id: 'E1', name: 'EFEK UK', area: 'UK', format: '11-a-side', efek: true, maxTeams: null, teamsCount: 1 } as Partial<Tournament>);
  const efekData = {
    id: 'E1',
    name: 'EFEK UK',
    status: 'registration',
    comingSoon: true,
    signUpOpen: true,
    minPlayers: 11,
    maxPlayers: 18,
    myTeamId: 'team-1',
    teams: [
      { id: 'team-1', name: 'Soton FC', kitColour: 'kitRed', captainName: 'Panos', accepted: 1, waiting: 0, minPlayers: 11, maxPlayers: 18, complete: false },
    ],
  };

  it('shows the EFEK card and Teams signed up, with no 16-team tabs', async () => {
    g.mockSearchParams = { id: 'E1' };
    mockState.tournament = { status: 'ready', tournament: efekHeader() };
    mockEfek = { status: 'ready', data: efekData };
    await openPage();
    expect(screen.getByTestId('efek-tournament-page')).toBeTruthy();
    expect(screen.getByTestId('efek-card')).toBeTruthy();
    expect(screen.getByText('Soton FC')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.queryByText(/null/)).toBeNull();
    expect(screen.queryByText('Withdraw team')).toBeNull();
    expect(screen.queryByText('Edit squad')).toBeNull();
    expect(screen.getByText('UK')).toBeTruthy();
    expect(screen.queryByText('Uk')).toBeNull();
  });

  it('loading and a failed read', async () => {
    g.mockSearchParams = { id: 'E1' };
    mockState.tournament = { status: 'ready', tournament: efekHeader() };
    mockEfek = { status: 'loading' };
    const view = await render(<TournamentPage />);
    expect(screen.getByTestId('efek-tournament-skeleton')).toBeTruthy();
    await act(async () => view.unmount());
    mockEfek = { status: 'error', error: 'network' };
    await render(<TournamentPage />);
    await fireEvent.press(screen.getByText('Try again'));
    expect(mockEfekReload).toHaveBeenCalled();
  });

  it('an EFEK tournament that is no longer running opens the normal page', async () => {
    g.mockSearchParams = { id: 'E1' };
    mockState.tournament = { status: 'ready', tournament: efekHeader() };
    mockEfek = { status: 'ready', data: null };
    await openPage();
    expect(screen.queryByTestId('efek-tournament-page')).toBeNull();
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(0);
  });

  it('teams count: "of 16" with a limit, a plain count without one', () => {
    expect(teamsCountLabel({ teamsCount: 3, maxTeams: 16 })).toBe('3 of 16 teams');
    expect(teamsCountLabel({ teamsCount: 1, maxTeams: null })).toBe('1 team');
    expect(teamsCountLabel({ teamsCount: 5, maxTeams: null })).toBe('5 teams');
  });

  it('an area in capitals keeps them; a Cyprus city is written as before', () => {
    expect(tournamentFacts({ area: 'UK', format: '11-a-side' })).toEqual(['UK', '11-a-side tournament']);
    expect(tournamentFacts({ area: 'limassol', format: '5-a-side' })).toEqual(['Limassol', '5-a-side tournament']);
  });
});
