// S10A admin screens (Account → Tournaments, Futty admins only): the list,
// create and edit, and running a tournament (sign-up, groups, kick-offs,
// results with penalties, the organiser's draw, close). Every call goes to
// its admin_* function with the right arguments; refusals show one line.
import '../leagues/mocks';

import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Modal } from 'react-native';

import AdminTournamentScreen, { mainAction, needsResult } from '@/app/admin/tournaments/[id]';
import EditTournamentScreen from '@/app/admin/tournaments/[id]/edit';
import AdminTournamentsScreen from '@/app/admin/tournaments';
import NewTournamentScreen from '@/app/admin/tournaments/new';
import { groupsComplete, placeTeam } from '@/components/competition/tournament/admin-groups-sheet';
import { loadWithFile } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import type { AdminSquads, AdminSquadTeam, Tournament, TournamentFixture, TournamentHeader } from '@/lib/match/tournament-api';

loadWithFile(Modal);

const g = globalThis as { mockSearchParams?: Record<string, string> };

type HookState = Record<string, unknown>;
const mockState: { list: HookState; tournament: HookState; matches: HookState; standings: HookState; squads: HookState } = {} as never;
const mockReload = jest.fn(() => Promise.resolve());
jest.mock('@/lib/match/use-tournament', () => ({
  useTournaments: () => ({ ...mockState.list, reload: mockReload }),
  useTournament: () => ({ ...mockState.tournament, reload: mockReload }),
  useTournamentMatches: () => ({ ...mockState.matches, reload: mockReload }),
  useTournamentStandings: () => ({ ...mockState.standings, reload: mockReload }),
  useAdminTournamentSquads: () => ({ ...mockState.squads, reload: mockReload }),
}));
const mockApi: Record<string, jest.Mock> = {
  adminCreateTournament: jest.fn(),
  adminUpdateTournament: jest.fn(),
  adminOpenRegistration: jest.fn(),
  adminDrawGroups: jest.fn(),
  adminSetGroups: jest.fn(),
  adminSetFixtureTime: jest.fn(),
  adminSetResult: jest.fn(),
  adminSetDrawOrder: jest.fn(),
  adminCloseTournament: jest.fn(),
  adminSetSquad: jest.fn(),
};
jest.mock('@/lib/match/tournament-api', () => {
  const actual = jest.requireActual('@/lib/match/tournament-api');
  const wrap = (name: string) => (...a: unknown[]) => mockApi[name](...a);
  return {
    ...actual,
    adminCreateTournament: wrap('adminCreateTournament'),
    adminUpdateTournament: wrap('adminUpdateTournament'),
    adminOpenRegistration: wrap('adminOpenRegistration'),
    adminDrawGroups: wrap('adminDrawGroups'),
    adminSetGroups: wrap('adminSetGroups'),
    adminSetFixtureTime: wrap('adminSetFixtureTime'),
    adminSetResult: wrap('adminSetResult'),
    adminSetDrawOrder: wrap('adminSetDrawOrder'),
    adminCloseTournament: wrap('adminCloseTournament'),
    adminSetSquad: wrap('adminSetSquad'),
  };
});
jest.mock('@/lib/use-venues', () => ({
  useVenues: () => ({ status: 'ready', venues: [{ id: 'v1', name: 'Nuevo Campo', city: 'Limassol', surface: null, is_live: true }] }),
}));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const header = (over: Partial<TournamentHeader> = {}): TournamentHeader => ({
  id: 'T1',
  name: 'Nuevo Campo Cup',
  area: 'Limassol',
  country: 'CY',
  format: '5-a-side',
  status: 'coming_soon',
  comingSoon: true,
  signUp: 'not_open',
  startDate: null,
  endDate: null,
  venueId: null,
  venueName: null,
  maxTeams: 16,
  teamsCount: 0,
  entryFeeCents: 1200,
  championTeamId: null,
  ...over,
});

const fixture = (over: Partial<TournamentFixture> = {}): TournamentFixture => ({
  fixtureId: 'f1',
  stage: 'group',
  group: 'A',
  slot: 'A-1',
  kickoffAt: null,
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

const teams = Array.from({ length: 16 }, (_, i) => ({
  teamId: `t${i + 1}`,
  teamName: `Team ${i + 1}`,
  kitColour: 'kitRed',
  group: null,
  groupPos: null,
}));

beforeEach(() => {
  jest.clearAllMocks();
  g.mockSearchParams = { id: 'T1' };
  mockState.list = { status: 'ready', tournaments: [header()] };
  mockState.tournament = { status: 'ready', tournament: header() as Tournament };
  mockState.matches = { status: 'ready', matches: [] };
  mockState.standings = { status: 'ready', standings: { rules: '', groups: [] } };
  mockState.squads = { status: 'ready', squads: { squadMin: 5, squadMax: 7, teams: [] } };
  for (const fn of Object.values(mockApi)) fn.mockResolvedValue({ error: null });
  mockApi.adminCreateTournament.mockResolvedValue({ id: 'NEW', error: null });
});

const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const pressAsync = (id: string) =>
  act(async () => {
    await fireEvent.press(screen.getByTestId(id));
  });

describe('Tournaments list', () => {
  it('lists each with its stage, "Coming soon" and teams in; a row opens it; Create', async () => {
    await render(<AdminTournamentsScreen />);
    // No dates: the status once, never "Coming soon · Coming soon" (WORDS-GREEK-GAMES).
    expect(screen.getByText('Coming soon · 0 of 16 teams')).toBeTruthy();
    await press('admin-tournament-T1');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/admin/tournaments/[id]', params: { id: 'T1' } });
    await press('admin-tournaments-create');
    expect(router.push).toHaveBeenCalledWith('/admin/tournaments/new');
  });

  it('with dates: the status, the dates and the teams', async () => {
    mockState.list = {
      status: 'ready',
      tournaments: [header({ status: 'registration', signUp: 'open', startDate: '2026-12-06', endDate: '2026-12-14', teamsCount: 3 })],
    };
    await render(<AdminTournamentsScreen />);
    expect(screen.getByTestId('admin-tournament-T1')).toHaveTextContent(/ · 6–14 Dec · 3 of 16 teams/);
  });

  it('in Greek, a coming-soon tournament without dates shows «Έρχεται σύντομα» once', async () => {
    await i18n.changeLanguage('el');
    try {
      await render(<AdminTournamentsScreen />);
      const row = screen.getByTestId('admin-tournament-T1');
      expect(row).toHaveTextContent(/Έρχεται σύντομα/);
      expect(row).not.toHaveTextContent(/Έρχεται σύντομα · Έρχεται σύντομα/);
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('loading, error with Try again, and empty with Create', async () => {
    mockState.list = { status: 'loading' };
    const view = await render(<AdminTournamentsScreen />);
    expect(screen.getByTestId('admin-tournaments-skeleton')).toBeTruthy();
    await act(async () => view.unmount());
    mockState.list = { status: 'error', message: 'x' };
    const again = await render(<AdminTournamentsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalled();
    await act(async () => again.unmount());
    mockState.list = { status: 'ready', tournaments: [] };
    await render(<AdminTournamentsScreen />);
    expect(screen.getByText('No tournaments yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Create' }));
    expect(router.push).toHaveBeenCalledWith('/admin/tournaments/new');
  });
});

describe('Create', () => {
  it('without dates (Coming soon): sends the server fields, then opens it', async () => {
    await render(<NewTournamentScreen />);
    await fireEvent.changeText(screen.getByTestId('admin-tournament-name'), 'Nuevo Campo Cup');
    await press('admin-tournament-area-limassol');
    await press('admin-tournament-venue-v1');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-fee'), '12');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-minutes'), '50');
    await pressAsync('admin-tournament-save');
    expect(mockApi.adminCreateTournament).toHaveBeenCalledWith({
      name: 'Nuevo Campo Cup',
      area: 'Limassol',
      venueId: 'v1',
      format: '5-a-side',
      startDate: null,
      endDate: null,
      registrationDeadline: null,
      squadSubs: 2,
      entryFeeCents: 1200,
      matchMinutes: 50,
    });
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/admin/tournaments/[id]', params: { id: 'NEW' } });
  });

  // Android bug hunt 12 Dec (bug 11, Anghelo): EFEK times show in UK time to
  // players, but the admin form still takes Cyprus time (how they're stored
  // doesn't change), so its date and time fields say so. Admin stays English.
  it('the date and time fields say "Cyprus time"', async () => {
    await render(<NewTournamentScreen />);
    for (const id of ['admin-tournament-start', 'admin-tournament-end', 'admin-tournament-deadline-day', 'admin-tournament-deadline-time']) {
      expect(screen.getByTestId(id).props.accessibilityLabel ?? '').toMatch(/\(Cyprus time\)$/);
    }
    expect(screen.getByText('Deadline time (Cyprus time)')).toBeTruthy();
  });

  it('a bad field says what to fix and sends nothing; a refusal says why', async () => {
    await render(<NewTournamentScreen />);
    await pressAsync('admin-tournament-save');
    expect(screen.getByTestId('admin-tournament-error')).toHaveTextContent('Add a name and an area.');
    expect(mockApi.adminCreateTournament).not.toHaveBeenCalled();
    mockApi.adminCreateTournament.mockResolvedValue({ id: null, error: { message: 'not_admin' } });
    await fireEvent.changeText(screen.getByTestId('admin-tournament-name'), 'Cup');
    await press('admin-tournament-area-nicosia');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-fee'), '5');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-minutes'), '40');
    await pressAsync('admin-tournament-save');
    expect(screen.getByTestId('admin-tournament-error')).toHaveTextContent('Only Futty admins can do this.');
  });
});

describe('Create the EFEK tournament (E1 decision 1)', () => {
  it('no EFEK switch: 0 to 2 subs and no team limit option', async () => {
    await render(<NewTournamentScreen />);
    expect(screen.getByTestId('admin-tournament-subs-2')).toBeTruthy();
    expect(screen.queryByTestId('admin-tournament-subs-3')).toBeNull();
    expect(screen.queryByTestId('admin-tournament-no-team-limit')).toBeNull();
  });

  it('the switch sets the UK, 7 subs and No team limit, and sends efek with country GB (Panos, 7 December)', async () => {
    await render(<NewTournamentScreen />);
    await press('admin-tournament-efek');
    // The area is the UK: the Cyprus cities aren't offered for EFEK.
    expect(screen.getByTestId('admin-tournament-area-uk').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId('admin-tournament-area-limassol')).toBeNull();
    expect(screen.getByTestId('admin-tournament-subs-7').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('admin-tournament-no-team-limit').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.changeText(screen.getByTestId('admin-tournament-name'), 'EFEK tournament');
    await press('admin-tournament-format-11-a-side');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-fee'), '0');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-minutes'), '50');
    await pressAsync('admin-tournament-save');
    expect(mockApi.adminCreateTournament).toHaveBeenCalledWith(
      expect.objectContaining({
        efek: true,
        area: 'UK',
        country: 'GB',
        maxTeams: null,
        squadSubs: 7,
        format: '11-a-side',
        entryFeeCents: 0,
      }),
    );
  });

  it('switched off again: the Cyprus areas, at most 2 subs and no team limit option', async () => {
    await render(<NewTournamentScreen />);
    await press('admin-tournament-efek');
    await press('admin-tournament-subs-6');
    await press('admin-tournament-efek');
    expect(screen.queryByTestId('admin-tournament-subs-6')).toBeNull();
    expect(screen.getByTestId('admin-tournament-subs-2').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.queryByTestId('admin-tournament-area-uk')).toBeNull();
    expect(screen.getByTestId('admin-tournament-area-limassol').props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.queryByTestId('admin-tournament-no-team-limit')).toBeNull();
  });

  it('an error line goes away as soon as a field changes', async () => {
    await render(<NewTournamentScreen />);
    await pressAsync('admin-tournament-save');
    expect(screen.getByTestId('admin-tournament-error')).toHaveTextContent('Add a name and an area.');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-name'), 'Nuevo Campo Cup');
    expect(screen.queryByTestId('admin-tournament-error')).toBeNull();
  });

  it('a second running EFEK tournament is refused in one line', async () => {
    mockApi.adminCreateTournament.mockResolvedValue({ id: null, error: { message: 'efek_running' } });
    await render(<NewTournamentScreen />);
    await press('admin-tournament-efek');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-name'), 'EFEK 2');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-fee'), '0');
    await fireEvent.changeText(screen.getByTestId('admin-tournament-minutes'), '50');
    await pressAsync('admin-tournament-save');
    expect(screen.getByTestId('admin-tournament-error')).toHaveTextContent('An EFEK tournament is already running.');
  });

  it('editing: no EFEK switch', async () => {
    await render(<EditTournamentScreen />);
    expect(screen.queryByTestId('admin-tournament-efek')).toBeNull();
  });
});

describe('Edit details', () => {
  it('sends only what changed, then goes back', async () => {
    await render(<EditTournamentScreen />);
    await fireEvent.changeText(screen.getByTestId('admin-tournament-start'), '2026-12-06');
    await pressAsync('admin-tournament-save');
    expect(mockApi.adminUpdateTournament).toHaveBeenCalledWith('T1', { startDate: '2026-12-06' });
    expect(router.back).toHaveBeenCalled();
  });

  it('loading and error', async () => {
    mockState.tournament = { status: 'loading' };
    const view = await render(<EditTournamentScreen />);
    expect(screen.queryByTestId('admin-tournament-form')).toBeNull();
    await act(async () => view.unmount());
    mockState.tournament = { status: 'error', message: 'x' };
    await render(<EditTournamentScreen />);
    expect(screen.getByText('Couldn’t load this tournament.')).toBeTruthy();
  });

  it('a refused edit says why and stays', async () => {
    mockApi.adminUpdateTournament.mockResolvedValue({ error: { message: 'format_locked' } });
    await render(<EditTournamentScreen />);
    await press('admin-tournament-format-7-a-side');
    await pressAsync('admin-tournament-save');
    expect(screen.getByTestId('admin-tournament-error')).toHaveTextContent('Teams have signed up, so the format can’t change.');
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe('Run a tournament', () => {
  it('one main action per stage', () => {
    const t = (status: Tournament['status']) => ({ ...header(), status }) as Tournament;
    expect(mainAction(t('coming_soon'), [])?.label).toBe('Open sign-up');
    expect(mainAction(t('registration'), [])?.label).toBe('Draw groups');
    expect(mainAction(t('groups'), [])).toBeNull();
    expect(mainAction(t('knockout'), [fixture({ stage: 'final', status: 'scheduled' })])).toBeNull();
    expect(mainAction(t('knockout'), [fixture({ stage: 'final', status: 'completed' })])?.label).toBe('Close');
    expect(mainAction(t('finished'), [])).toBeNull();
  });

  it('a match needs a result once its kick-off has passed', () => {
    const now = new Date('2026-12-06T20:00:00Z');
    expect(needsResult(fixture({ kickoffAt: '2026-12-06T17:00:00Z' }), now)).toBe(true);
    expect(needsResult(fixture({ kickoffAt: '2026-12-07T17:00:00Z' }), now)).toBe(false);
    expect(needsResult(fixture({ kickoffAt: '2026-12-06T17:00:00Z', status: 'completed' }), now)).toBe(false);
    expect(needsResult(fixture({ kickoffAt: '2026-12-06T17:00:00Z', homeTeamId: null }), now)).toBe(false);
    expect(needsResult(fixture(), now)).toBe(false);
  });

  it('Open sign-up', async () => {
    await render(<AdminTournamentScreen />);
    await pressAsync('admin-open-registration');
    expect(mockApi.adminOpenRegistration).toHaveBeenCalledWith('T1');
    expect(mockReload).toHaveBeenCalled();
    await press('admin-edit-details');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/admin/tournaments/[id]/edit', params: { id: 'T1' } });
  });

  it('Draw groups; a refusal says why', async () => {
    mockState.tournament = { status: 'ready', tournament: { ...header({ status: 'registration', comingSoon: false, signUp: 'open', teamsCount: 12 }), teams } };
    mockApi.adminDrawGroups.mockResolvedValue({ error: { message: 'teams_missing' } });
    await render(<AdminTournamentScreen />);
    await pressAsync('admin-draw-groups');
    expect(mockApi.adminDrawGroups).toHaveBeenCalledWith('T1');
    expect(screen.getByTestId('admin-tournament-error')).toHaveTextContent('The groups need all 16 teams. Wait for sign-ups.');
  });

  it('Set groups: four per group, in the order picked', async () => {
    mockState.tournament = { status: 'ready', tournament: { ...header({ status: 'registration', comingSoon: false, signUp: 'open', teamsCount: 16 }), teams } };
    await render(<AdminTournamentScreen />);
    await press('admin-set-groups');
    expect(screen.getByTestId('admin-groups-save')).toBeDisabled();
    const letters = ['A', 'B', 'C', 'D'];
    for (let i = 0; i < 16; i++) await press(`admin-groups-t${i + 1}-${letters[Math.floor(i / 4)]}`);
    await pressAsync('admin-groups-save');
    expect(mockApi.adminSetGroups).toHaveBeenCalledWith('T1', {
      A: ['t1', 't2', 't3', 't4'],
      B: ['t5', 't6', 't7', 't8'],
      C: ['t9', 't10', 't11', 't12'],
      D: ['t13', 't14', 't15', 't16'],
    });
  });

  it('placing teams: moves between groups, never five in one', () => {
    let groups = { A: ['1', '2', '3', '4'], B: [], C: [], D: [] } as Record<'A' | 'B' | 'C' | 'D', string[]>;
    expect(placeTeam(groups, '5', 'A')).toBe(groups);
    groups = placeTeam(groups, '1', 'B');
    expect(groups).toEqual({ A: ['2', '3', '4'], B: ['1'], C: [], D: [] });
    expect(placeTeam(groups, '1', 'B')).toEqual({ A: ['2', '3', '4'], B: [], C: [], D: [] });
    expect(groupsComplete(groups)).toBe(false);
  });

  it('a group level on everything: the organiser’s draw, highest first', async () => {
    mockState.tournament = { status: 'ready', tournament: header({ status: 'groups', comingSoon: false }) as Tournament };
    const row = (teamId: string, teamName: string) => ({
      pos: 1, teamId, teamName, kitColour: 'kitRed', played: 3, won: 1, drawn: 1, lost: 1, goalsFor: 3, goalsAgainst: 3, goalDiff: 0, points: 4, qualifies: true,
    });
    mockState.standings = {
      status: 'ready',
      standings: { rules: '', groups: [{ group: 'B', needsDraw: true, rows: [row('x', 'Owls'), row('y', 'Bulls')] }] },
    };
    await render(<AdminTournamentScreen />);
    await press('admin-needs-draw-B');
    expect(screen.getByTestId('admin-draw-save')).toBeDisabled();
    await press('admin-draw-y');
    await press('admin-draw-x');
    await pressAsync('admin-draw-save');
    expect(mockApi.adminSetDrawOrder).toHaveBeenCalledWith('T1', 'B', ['y', 'x']);
  });

  it('a match: set its kick-off in Cyprus time; a bad time says so', async () => {
    mockState.tournament = { status: 'ready', tournament: header({ status: 'groups', comingSoon: false }) as Tournament };
    mockState.matches = { status: 'ready', matches: [fixture()] };
    await render(<AdminTournamentScreen />);
    expect(screen.getByText('Group stage')).toBeTruthy();
    await press('admin-fixture-f1');
    await fireEvent.changeText(screen.getByTestId('admin-fixture-day'), '2026-12-06');
    await fireEvent.changeText(screen.getByTestId('admin-fixture-time'), '7pm');
    await pressAsync('admin-fixture-set-time');
    expect(screen.getByTestId('admin-fixture-error')).toHaveTextContent('Pick a valid kick-off time.');
    await fireEvent.changeText(screen.getByTestId('admin-fixture-time'), '19:00');
    await pressAsync('admin-fixture-set-time');
    expect(mockApi.adminSetFixtureTime).toHaveBeenCalledWith('f1', '2026-12-06T17:00:00.000Z');
  });

  it('a played group match needs a result: the score, no penalties', async () => {
    mockState.tournament = { status: 'ready', tournament: header({ status: 'groups', comingSoon: false }) as Tournament };
    mockState.matches = { status: 'ready', matches: [fixture({ kickoffAt: '2026-01-01T17:00:00Z' })] };
    await render(<AdminTournamentScreen />);
    expect(screen.getByText('Needs a result')).toBeTruthy();
    await press('admin-fixture-pending-f1');
    await press('admin-fixture-home-plus');
    await press('admin-fixture-away-plus');
    expect(screen.queryByTestId('admin-fixture-home-pens-plus')).toBeNull();
    await pressAsync('admin-fixture-save-result');
    expect(mockApi.adminSetResult).toHaveBeenCalledWith('f1', 1, 1, null);
  });

  it('a level knockout result needs the shootout; refusals show one line', async () => {
    mockState.tournament = { status: 'ready', tournament: header({ status: 'knockout', comingSoon: false }) as Tournament };
    mockState.matches = { status: 'ready', matches: [fixture({ fixtureId: 'q1', stage: 'qf', group: null, slot: 'QF1' })] };
    mockApi.adminSetResult.mockResolvedValueOnce({ error: { message: 'next_round_played' } });
    await render(<AdminTournamentScreen />);
    await press('admin-fixture-q1');
    await press('admin-fixture-home-pens-plus');
    await press('admin-fixture-home-pens-plus');
    await press('admin-fixture-home-pens-plus');
    await press('admin-fixture-away-pens-plus');
    await pressAsync('admin-fixture-save-result');
    expect(mockApi.adminSetResult).toHaveBeenCalledWith('q1', 0, 0, { home: 3, away: 1 });
    expect(screen.getByTestId('admin-fixture-error')).toHaveTextContent('The next round has started. This can’t change now.');
  });

  it('Close once the final is played', async () => {
    mockState.tournament = { status: 'ready', tournament: header({ status: 'knockout', comingSoon: false }) as Tournament };
    mockState.matches = {
      status: 'ready',
      matches: [fixture({ fixtureId: 'fin', stage: 'final', group: null, slot: 'F', status: 'completed', homeScore: 2, awayScore: 1 })],
    };
    await render(<AdminTournamentScreen />);
    expect(within(screen.getByTestId('admin-fixture-fin')).getByText(/F · .*2 : 1/)).toBeTruthy();
    expect(within(screen.getByTestId('admin-fixture-fin')).queryByText(/2–1/)).toBeNull();
    await pressAsync('admin-close');
    expect(mockApi.adminCloseTournament).toHaveBeenCalledWith('T1');
  });

  it('a match decided on penalties reads "1 : 1" and "AP 4 : 3"', async () => {
    mockState.tournament = { status: 'ready', tournament: header({ status: 'knockout', comingSoon: false }) as Tournament };
    mockState.matches = {
      status: 'ready',
      matches: [
        fixture({ fixtureId: 'fin', stage: 'final', group: null, slot: 'F', status: 'completed', homeScore: 1, awayScore: 1, homePens: 4, awayPens: 3 }),
      ],
    };
    await render(<AdminTournamentScreen />);
    expect(within(screen.getByTestId('admin-fixture-fin')).getByText(/F · .*1 : 1 · AP 4 : 3/)).toBeTruthy();
  });

  it('loading and error', async () => {
    mockState.tournament = { status: 'loading' };
    const view = await render(<AdminTournamentScreen />);
    expect(screen.getByTestId('admin-tournament-skeleton')).toBeTruthy();
    await act(async () => view.unmount());
    mockState.tournament = { status: 'error', message: 'x' };
    await render(<AdminTournamentScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalled();
  });
});

describe('Squads', () => {
  const player = (id: string, name: string) => ({
    profileId: id,
    name,
    avatarStyle: null,
    avatarKitColour: null,
    avatarNumber: null,
    avatarIllustration: null,
  });
  const lions = (over: Partial<AdminSquadTeam> = {}): AdminSquadTeam => ({
    teamId: 'ta',
    teamName: 'Kato United',
    kitColour: 'kitRed',
    squad: ['p1', 'p2', 'p3', 'p4', 'p5'].map((id, i) => player(id, `Player ${i + 1}`)),
    candidates: [player('p6', 'Player 6'), player('p7', 'Player 7'), player('p8', 'Player 8')],
    changes: [
      { player: player('p5', 'Player 5'), change: 'added', byAdmin: true, changedBy: player('ad', 'Panos'), changedAt: '2026-12-06T17:05:00Z' },
      { player: player('p9', 'Player 9'), change: 'removed', byAdmin: false, changedBy: player('p1', 'Player 1'), changedAt: '2026-12-01T08:00:00Z' },
    ],
    ...over,
  });
  const squads = (teams: AdminSquadTeam[]): AdminSquads => ({ squadMin: 5, squadMax: 7, teams });
  const running = (status: Tournament['status'] = 'groups') => {
    mockState.tournament = { status: 'ready', tournament: header({ status, comingSoon: false, teamsCount: 2 }) as Tournament };
  };
  const ids = (container: ReturnType<typeof screen.getByTestId>, prefix: string) =>
    within(container)
      .queryAllByTestId(new RegExp(`^${prefix}`))
      .map((n) => (n.props.testID as string).slice(prefix.length));

  it('one row per team with its count against min and max; tap opens its sheet', async () => {
    running();
    mockState.squads = {
      status: 'ready',
      squads: squads([lions(), lions({ teamId: 'tb', teamName: 'Paphos 5', kitColour: 'kitBlue', squad: [player('q1', 'Q 1')] })]),
    };
    await render(<AdminTournamentScreen />);
    const section = screen.getByTestId('admin-squads');
    expect(within(section).getByText('Squads')).toBeTruthy();
    expect(within(screen.getByTestId('admin-squad-team-ta')).getByText('5 of 5–7')).toBeTruthy();
    expect(within(screen.getByTestId('admin-squad-team-tb')).getByText('1 of 5–7')).toBeTruthy();
    await press('admin-squad-team-ta');
    const sheet = screen.getByTestId('admin-squad-sheet');
    expect(within(sheet).getByText('Squad 5 of 5–7')).toBeTruthy();
    expect(ids(sheet, 'admin-squad-player-')).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    expect(ids(sheet, 'admin-squad-candidate-')).toEqual(['p6', 'p7', 'p8']);
  });

  it('loading, error with Try again, empty, and hidden before sign-up opens', async () => {
    running();
    mockState.squads = { status: 'loading' };
    let view = await render(<AdminTournamentScreen />);
    expect(screen.getByTestId('admin-squads-skeleton')).toBeTruthy();
    await act(async () => view.unmount());

    mockState.squads = { status: 'error', message: 'offline' };
    view = await render(<AdminTournamentScreen />);
    expect(screen.getByTestId('admin-squads-error')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('admin-squads-error')).getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalled();
    await act(async () => view.unmount());

    mockState.squads = { status: 'ready', squads: squads([]) };
    view = await render(<AdminTournamentScreen />);
    expect(screen.getByTestId('admin-squads-empty')).toHaveTextContent('No teams yet.');
    await act(async () => view.unmount());

    mockState.tournament = { status: 'ready', tournament: header() as Tournament };
    await render(<AdminTournamentScreen />);
    expect(screen.queryByTestId('admin-squads')).toBeNull();
  });

  it('hidden for a non-admin (the server says not_admin)', async () => {
    running();
    mockState.squads = { status: 'error', message: 'not_admin' };
    await render(<AdminTournamentScreen />);
    expect(screen.queryByTestId('admin-squads')).toBeNull();
    expect(screen.queryByTestId('admin-squads-error')).toBeNull();
  });

  it('remove and add move players; the counter follows; Save only within min and max and when changed', async () => {
    running();
    mockState.squads = { status: 'ready', squads: squads([lions()]) };
    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    const save = () => screen.getByTestId('admin-squad-save');
    // Unchanged: nothing to save.
    expect(save()).toBeDisabled();
    // Remove one: 4 is below the minimum.
    await press('admin-squad-player-p5');
    const sheet = screen.getByTestId('admin-squad-sheet');
    expect(within(sheet).getByText('Squad 4 of 5–7')).toBeTruthy();
    expect(ids(sheet, 'admin-squad-candidate-')).toEqual(['p5', 'p6', 'p7', 'p8']);
    expect(save()).toBeDisabled();
    // Add three: 7, the maximum.
    await press('admin-squad-candidate-p6');
    await press('admin-squad-candidate-p7');
    await press('admin-squad-candidate-p8');
    expect(within(sheet).getByText('Squad 7 of 5–7')).toBeTruthy();
    expect(save()).not.toBeDisabled();
    // One more would be 8: above the maximum.
    await press('admin-squad-candidate-p5');
    expect(within(sheet).getByText('Squad 8 of 5–7')).toBeTruthy();
    expect(save()).toBeDisabled();
  });

  it('Save squad sends the squad to admin_set_squad, then reloads and closes', async () => {
    running();
    mockState.squads = { status: 'ready', squads: squads([lions()]) };
    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    await press('admin-squad-player-p5');
    await press('admin-squad-candidate-p6');
    await pressAsync('admin-squad-save');
    // p6 takes p5's place as a starter: no subs.
    expect(mockApi.adminSetSquad).toHaveBeenCalledWith('T1', 'ta', ['p1', 'p2', 'p3', 'p4', 'p6'], []);
    expect(mockReload).toHaveBeenCalled();
    // Closed: the sheet slides away with no team in it.
    expect(screen.queryByTestId('admin-squad-player-p1')).toBeNull();
  });

  it("S10B: each member's Starter or Sub from the server; a tap swaps it; Save needs the format's starters", async () => {
    running();
    const marked = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id, i) => ({
      ...player(id, `Player ${i + 1}`),
      role: id === 'p6' ? ('sub' as const) : ('starter' as const),
    }));
    mockState.squads = {
      status: 'ready',
      squads: squads([lions({ squad: marked, candidates: [player('p7', 'Player 7')] })]),
    };
    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    const role = (id: string) => screen.getByTestId(`admin-squad-role-${id}`);
    expect(role('p1')).toHaveTextContent('Starter');
    expect(role('p6')).toHaveTextContent('Sub');
    expect(screen.queryByTestId('admin-squad-roles')).toBeNull();

    // p1 to Sub: 4 starters, not the 5 the format needs.
    await press('admin-squad-role-p1');
    expect(role('p1')).toHaveTextContent('Sub');
    expect(screen.getByTestId('admin-squad-roles')).toHaveTextContent('4 starters, 2 subs: pick 5 starters');
    expect(screen.getByTestId('admin-squad-save')).toBeDisabled();
    // p6 to Starter: 5 again, a change worth saving.
    await press('admin-squad-role-p6');
    expect(screen.queryByTestId('admin-squad-roles')).toBeNull();
    expect(screen.getByTestId('admin-squad-save')).not.toBeDisabled();
    // An added player with the starters complete is a sub.
    await press('admin-squad-candidate-p7');
    expect(role('p7')).toHaveTextContent('Sub');

    await pressAsync('admin-squad-save');
    expect(mockApi.adminSetSquad).toHaveBeenCalledWith('T1', 'ta', ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'], ['p1', 'p7']);
  });

  it('T1: the roles line in the right grammar: "0 subs", "1 sub"', async () => {
    running();
    const marked = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id, i) => ({
      ...player(id, `Player ${i + 1}`),
      role: id === 'p6' ? ('sub' as const) : ('starter' as const),
    }));
    mockState.squads = {
      status: 'ready',
      squads: squads([lions({ squad: marked, candidates: [player('p7', 'Player 7')] })]),
    };
    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    // p6 to Starter: 6 starters, no sub.
    await press('admin-squad-role-p6');
    expect(screen.getByTestId('admin-squad-roles')).toHaveTextContent('6 starters, 0 subs: pick 5 starters');
    // p7 joins as a sub: 6 starters, 1 sub.
    await press('admin-squad-candidate-p7');
    expect(screen.getByTestId('admin-squad-roles')).toHaveTextContent('6 starters, 1 sub: pick 5 starters');
  });

  it('S10B: a squad from before roles has its members after the starters as subs; swapping roles back is no change', async () => {
    running();
    const seven = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'].map((id, i) => player(id, `Player ${i + 1}`));
    mockState.squads = { status: 'ready', squads: squads([lions({ squad: seven, candidates: [] })]) };
    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    expect(screen.getByTestId('admin-squad-role-p5')).toHaveTextContent('Starter');
    expect(screen.getByTestId('admin-squad-role-p6')).toHaveTextContent('Sub');
    expect(screen.getByTestId('admin-squad-role-p7')).toHaveTextContent('Sub');
    expect(screen.getByTestId('admin-squad-save')).toBeDisabled();
    await press('admin-squad-role-p5');
    await press('admin-squad-role-p6');
    expect(screen.getByTestId('admin-squad-save')).not.toBeDisabled();
    await press('admin-squad-role-p6');
    await press('admin-squad-role-p5');
    expect(screen.getByTestId('admin-squad-save')).toBeDisabled();
  });

  it.each([
    ['player_in_other_squad', 'A player is already in another squad. Remove them.'],
    ['squad_size', 'Pick the right number of players for the squad.'],
    ['invalid_status', 'Not possible at this stage of the tournament.'],
    ['not_admin', 'Only Futty admins can do this.'],
  ])('a refused save (%s) shows one line and stays open', async (code, words) => {
    running();
    mockState.squads = { status: 'ready', squads: squads([lions()]) };
    mockApi.adminSetSquad.mockResolvedValue({ error: { message: code } });
    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    await press('admin-squad-candidate-p6');
    await pressAsync('admin-squad-save');
    expect(screen.getByTestId('admin-squad-error')).toHaveTextContent(words);
    expect(screen.getByTestId('admin-squad-sheet')).toBeTruthy();
  });

  it('the change log: newest first, with what, who and when; hidden when empty', async () => {
    running();
    mockState.squads = { status: 'ready', squads: squads([lions(), lions({ teamId: 'tb', teamName: 'Paphos 5', changes: [] })]) };
    const view = await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    const log = screen.getByTestId('admin-squad-log');
    expect(within(log).getByText('Changes')).toBeTruthy();
    const titles = within(log).getAllByText(/^(Added|Removed) /).map((n) => n.props.children);
    expect(titles).toEqual(['Added Player 5', 'Removed Player 9']);
    expect(within(log).getByText('Admin Panos · 06/12/26 19:05')).toBeTruthy();
    expect(within(log).getByText('Captain Player 1 · 01/12/26 10:00')).toBeTruthy();
    await act(async () => view.unmount());

    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-tb');
    expect(screen.queryByTestId('admin-squad-log')).toBeNull();
  });

  it('no one left to add: one line', async () => {
    running();
    mockState.squads = { status: 'ready', squads: squads([lions({ candidates: [] })]) };
    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    expect(screen.getByTestId('admin-squad-no-candidates')).toHaveTextContent('No players to add.');
  });

  it('a finished tournament: read-only, the squad and the log, no add, remove or Save', async () => {
    running('finished');
    mockState.squads = { status: 'ready', squads: squads([lions()]) };
    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    const sheet = screen.getByTestId('admin-squad-sheet');
    expect(within(sheet).getByText('Squad 5 of 5–7')).toBeTruthy();
    expect(within(sheet).getByText('Player 1')).toBeTruthy();
    // S10B: each member's role, as text only.
    expect(within(screen.getByTestId('admin-squad-readonly-p1')).getByText('Starter')).toBeTruthy();
    expect(ids(sheet, 'admin-squad-role-')).toEqual([]);
    expect(screen.getByTestId('admin-squad-log')).toBeTruthy();
    expect(screen.queryByTestId('admin-squad-save')).toBeNull();
    expect(ids(sheet, 'admin-squad-candidate-')).toEqual([]);
    expect(within(sheet).queryByText('Add players')).toBeNull();
    // The squad rows aren't buttons: tapping does nothing.
    expect(ids(sheet, 'admin-squad-player-')).toEqual([]);
    await fireEvent.press(within(sheet).getByText('Player 1'));
    expect(within(sheet).getByText('Squad 5 of 5–7')).toBeTruthy();
    expect(mockApi.adminSetSquad).not.toHaveBeenCalled();
  });

  it('words: headings of 1 to 3 words, the button starts with a verb', async () => {
    running();
    mockState.squads = { status: 'ready', squads: squads([lions()]) };
    await render(<AdminTournamentScreen />);
    await press('admin-squad-team-ta');
    for (const h of screen.getAllByRole('header')) {
      const text = String(h.props.children).replace(/\d+( of \d+(–\d+)?)?/, '').trim();
      expect(text.split(/\s+/).length).toBeLessThanOrEqual(3);
    }
    expect(screen.getByTestId('admin-squad-save')).toHaveTextContent('Save squad');
  });
});
