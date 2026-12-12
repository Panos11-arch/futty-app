import './mocks';

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { TeamContent } from '@/app/(tabs)/team';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import { openedProfiles } from '../profile-sheet-mock';
import { CASES, expectLastCardClear, expectNotCut, expectNoSidewaysScroll, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
// S22: who the profile sheet was opened for.
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());

const team = {
  id: 't1',
  name: 'Tigers',
  city: 'Nicosia',
  created_by: 'me',
  xp: 120,
  played: 10,
  won: 5,
  drawn: 2,
  lost: 3,
  goals: 20,
  roster_size: 3,
  substitute_slots: 1,
  created_at: '',
};

let mockTeams: Record<string, unknown>;
const mockReload = jest.fn();
const mockGetRoster = jest.fn();
const mockFind = jest.fn();
const mockInvite = jest.fn();
const mockPending = jest.fn();
const mockCancelInvite = jest.fn();
const mockRemove = jest.fn();
const mockPass = jest.fn();
const mockLeave = jest.fn();
const mockDelete = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// Android bug hunt 12 Dec (bug 6): the Team tab's rings read the server's
// team_season_stats (the whole history), the same as the team page.
const SEASON = { played: 10, won: 5, drawn: 2, lost: 3, win_pct: 50, goals_for: 20, goals_against: 9, clean_sheets: 1, longest_win_run: 2, motm: 0, average_rating: null };
let mockSeason: Record<string, unknown> = { status: 'ready', stats: SEASON };
const mockSeasonReload = jest.fn();
const mockSeasonArgs: unknown[][] = [];
beforeEach(() => {
  mockSeason = { status: 'ready', stats: SEASON };
});
jest.mock('@/lib/match/use-stats', () => ({
  useTeamSeasonStats: (...args: unknown[]) => {
    mockSeasonArgs.push(args);
    return { ...mockSeason, reload: mockSeasonReload };
  },
}));
const mockSearchPlayers = jest.fn((..._a: unknown[]) => Promise.resolve({ data: [] as unknown[], error: null }));
jest.mock('@/lib/community', () => ({
  ...jest.requireActual('@/lib/community'),
  searchPlayers: (...a: unknown[]) => mockSearchPlayers(...a),
}));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ ...mockTeams, reload: mockReload }) }));
// Team level (12 December): the server's team_level for the first saved format.
const LEVEL = { status: 'ready', format: '5-a-side', level: 6.4, provisional: false };
let mockLevel: Record<string, unknown> = LEVEL;
const mockLevelReload = jest.fn();
jest.mock('@/lib/match/use-team-level', () => ({
  useTeamLevel: () => ({ state: mockLevel, reload: mockLevelReload }),
}));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ status: 'ready', profile: { username: 'cap' }, reload: jest.fn() }),
}));
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  getTeamRoster: (...args: unknown[]) => mockGetRoster(...args),
  findProfileByUsername: (...args: unknown[]) => mockFind(...args),
  inviteTeamMember: (...args: unknown[]) => mockInvite(...args),
  fetchPendingTeamInvites: (...args: unknown[]) => mockPending(...args),
  cancelTeamInvite: (...args: unknown[]) => mockCancelInvite(...args),
  removeTeamMember: (...args: unknown[]) => mockRemove(...args),
  passCaptaincy: (...args: unknown[]) => mockPass(...args),
  leaveTeam: (...args: unknown[]) => mockLeave(...args),
  deleteTeam: (...args: unknown[]) => mockDelete(...args),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'a' } }) }));
jest.mock('@/lib/invite', () => ({ shareTeamInvite: jest.fn() }));
// S20C: tested on its own (tests/opponent/looking-for-games.test.tsx).
jest.mock('@/components/match/opponent/looking-for-games-section', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { LookingForGamesSection: ({ teamId }: { teamId: string }) => <Text testID="looking-for-games-section">{teamId}</Text> };
});

const originalOS = Platform.OS;
afterEach(() => {
  Platform.OS = originalOS;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockLevel = LEVEL;
  mockGetRoster.mockResolvedValue({ data: [{ profile_id: 'a', username: 'cap', role: 'captain' }], error: null });
  mockPending.mockResolvedValue([]);
  for (const m of [mockCancelInvite, mockRemove, mockPass, mockLeave, mockDelete]) m.mockResolvedValue({ error: null });
});

const twoMembers = {
  data: [
    { profile_id: 'a', username: 'cap', full_name: 'Ana Cap', role: 'captain' },
    { profile_id: 'b', username: 'ben', full_name: 'Ben Player', role: 'player' },
  ],
  error: null,
};

async function openRoster() {
  await fireEvent.press(await screen.findByRole('button', { name: 'View team' }));
}

describe('S20A: members, captain tools, leave and delete', () => {
  it('shows the team kit badge', async () => {
    mockTeams = { status: 'ready', teams: [{ team: { ...team, kit_colour: 'kitRed' }, role: 'player' }] };
    await render(<TeamContent />);
    expect(await screen.findByTestId('team-badge')).toBeTruthy();
  });

  it('a member name opens their profile', async () => {
    mockGetRoster.mockResolvedValue(twoMembers);
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await render(<TeamContent />);
    await openRoster();
    await fireEvent.press(screen.getByRole('button', { name: 'Ben Player' }));
    // S22: from a list, the player opens as the profile sheet.
    expect(openedProfiles.at(-1)).toEqual({ profileId: 'b' });
    expect(router.push).not.toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'b' } });
  });

  it('S22: the team header opens its public team page', async () => {
    mockGetRoster.mockResolvedValue(twoMembers);
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await render(<TeamContent />);
    await openRoster();
    (router.push as jest.Mock).mockClear();
    await fireEvent.press(screen.getByTestId('team-header-open'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: team.id } });
  });

  it('a player sees no captain tools and can leave', async () => {
    mockGetRoster.mockResolvedValue(twoMembers);
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await render(<TeamContent />);
    await openRoster();
    expect(screen.queryByTestId('team-member-actions-b')).toBeNull();
    expect(mockPending).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('team-leave'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('team-leave-confirm'));
    });
    expect(mockLeave).toHaveBeenCalledWith('t1');
    expect(mockReload).toHaveBeenCalled();
  });

  it('S20C: Looking for games is for the captain only', async () => {
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await render(<TeamContent />);
    await screen.findByText('Tigers');
    expect(screen.queryByTestId('looking-for-games-section')).toBeNull();
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    await screen.rerender(<TeamContent />);
    expect((await screen.findByTestId('looking-for-games-section')).props.children).toBe('t1');
  });

  it('captain: Make captain and Remove from a member row', async () => {
    mockGetRoster.mockResolvedValue(twoMembers);
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    await render(<TeamContent />);
    await openRoster();
    expect(screen.queryByTestId('team-member-actions-a')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Options for Ben Player' }));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('team-member-make-captain'));
    });
    expect(mockPass).toHaveBeenCalledWith('t1', 'b');
    expect(mockReload).toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('team-member-actions-b'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('team-member-remove'));
    });
    expect(mockRemove).toHaveBeenCalledWith('t1', 'b');
  });

  it('captain: a refused action says why in one line', async () => {
    mockGetRoster.mockResolvedValue(twoMembers);
    mockRemove.mockResolvedValue({ error: { message: 'not_captain' } });
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    await render(<TeamContent />);
    await openRoster();
    await fireEvent.press(screen.getByTestId('team-member-actions-b'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('team-member-remove'));
    });
    expect(await screen.findByText('Only the captain can do that.')).toBeTruthy();
  });

  it('captain: Pending lists open invites and cancels one; hidden when none', async () => {
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    mockPending.mockResolvedValueOnce([{ invite_id: 'i1', profile_id: 'c', name: 'Cy Friend', role: 'player' }]);
    await render(<TeamContent />);
    expect(await screen.findByText('Pending')).toBeTruthy();
    expect(mockPending).toHaveBeenCalledWith('t1');
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Cancel invite to Cy Friend' }));
    });
    expect(mockCancelInvite).toHaveBeenCalledWith('i1');
    await waitFor(() => expect(screen.queryByText('Pending')).toBeNull());
  });

  it('captain: Pending failed to load: one line and Try again', async () => {
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    mockPending.mockRejectedValueOnce(new Error("Couldn't load. Try again."));
    await render(<TeamContent />);
    expect(await screen.findByText("Couldn't load. Try again.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('team-pending-retry'));
    await waitFor(() => expect(mockPending).toHaveBeenCalledTimes(2));
  });

  it('the last member deletes the team instead of leaving', async () => {
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    await render(<TeamContent />);
    await screen.findByRole('button', { name: 'View team' });
    expect(screen.queryByTestId('team-leave')).toBeNull();
    await fireEvent.press(screen.getByTestId('team-delete'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('team-delete-confirm'));
    });
    expect(mockDelete).toHaveBeenCalledWith('t1');
    expect(mockReload).toHaveBeenCalled();
  });

  it('a refused delete says why and keeps the team', async () => {
    mockDelete.mockResolvedValue({ error: { message: 'team_in_competition' } });
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    await render(<TeamContent />);
    await fireEvent.press(await screen.findByTestId('team-delete'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('team-delete-confirm'));
    });
    expect(await screen.findByText('This team is in a league. Try after it ends.')).toBeTruthy();
    expect(mockReload).not.toHaveBeenCalled();
  });

  it('Words: buttons are 1-3 words', async () => {
    mockGetRoster.mockResolvedValue(twoMembers);
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    await render(<TeamContent />);
    await openRoster();
    for (const label of ['Leave team', 'Hide team']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
      expect(label.split(' ').length).toBeLessThanOrEqual(3);
    }
  });
});

// Android bug hunt 12 Dec (bug 6): the Team tab showed 0 matches, wins and
// goals for a team with results. It read the old teams.played / won / goals
// counters, which only the friendly path before the match system writes. It
// now reads team_season_stats for the whole history, as the team page does:
// confirmed matches where a side is this team (a Bibs / Non-bibs pickup has
// no team, so it counts for the players, not the team).
describe('Team tab rings (bug hunt 12 Dec)', () => {
  beforeEach(() => {
    mockSeason = { status: 'ready', stats: SEASON };
    mockSeasonArgs.length = 0;
    mockSeasonReload.mockClear();
  });

  it("the rings are the server's record for the whole history, not the old counters", async () => {
    mockSeason = { status: 'ready', stats: { ...SEASON, played: 2, won: 1, drawn: 0, lost: 1, goals_for: 3, win_pct: 50 } };
    mockTeams = { status: 'ready', teams: [{ team: { ...team, played: 0, won: 0, drawn: 0, lost: 0, goals: 0 }, role: 'player' }] };
    await render(<TeamContent />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    expect(mockSeasonArgs.at(-1)).toEqual(['t1', { kind: 'all' }]);
    expect(screen.getByLabelText('Played 2')).toBeTruthy();
    expect(screen.getByLabelText('Won 1')).toBeTruthy();
    expect(screen.getByLabelText('Lost 1')).toBeTruthy();
    expect(screen.getByLabelText('Goals 3')).toBeTruthy();
    expect(screen.getByLabelText('Win rate 50%')).toBeTruthy();
  });

  it('no confirmed match yet: zeros, and no win rate', async () => {
    mockSeason = { status: 'ready', stats: null };
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await render(<TeamContent />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    expect(screen.getByLabelText('Played 0')).toBeTruthy();
    expect(screen.queryByLabelText(/^Win rate/)).toBeNull();
  });

  it('loading: a dash in each ring, in the same slot', async () => {
    mockSeason = { status: 'loading' };
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await render(<TeamContent />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    expect(screen.getByTestId('team-stat-number-Played')).toHaveTextContent('–');
    expect(screen.getByTestId('team-stat-number-Goals')).toHaveTextContent('–');
  });

  it('an error: one line with Try again, which loads them again', async () => {
    mockSeason = { status: 'error', message: 'offline' };
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await render(<TeamContent />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    expect(screen.getByText('Couldn’t load the season stats.')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('team-stats-error')).getByRole('button', { name: 'Try again' }));
    expect(mockSeasonReload).toHaveBeenCalledTimes(1);
  });
});

describe('Teams segment', () => {
  it('shows a skeleton while loading', async () => {
    mockTeams = { status: 'loading' };
    const view = await render(<TeamContent />);
    expect(screen.getByTestId('teams-skeleton')).toBeTruthy();
    expect(view.toJSON()).toMatchSnapshot();
  });

  it('shows an inline error that retries the same load', async () => {
    mockTeams = { status: 'error', message: 'offline' };
    await render(<TeamContent />);
    expect(screen.getByText('Could not load your teams.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('empty: says so and links to leagues as before', async () => {
    mockTeams = { status: 'ready', teams: [] };
    const view = await render(<TeamContent />);
    expect(view.toJSON()).toMatchSnapshot();
    await fireEvent.press(screen.getByRole('button', { name: 'Browse leagues' }));
    expect(router.push).toHaveBeenCalledWith('/leagues');
  });

  it('populated: team card, stats in tabular figures, roster on demand', async () => {
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    const view = await render(<TeamContent />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    expect(mockGetRoster).toHaveBeenCalledWith('t1');
    expect(screen.getByLabelText('Win rate 50%')).toBeTruthy();
    expect(screen.getByText('Roster (3 + 1 sub)')).toBeTruthy();
    expect(screen.queryByText('Team Premium')).toBeNull();
    expect(view.toJSON()).toMatchSnapshot();

    await fireEvent.press(screen.getByRole('button', { name: 'View team' }));
    expect(screen.getByText('Captain')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hide team' })).toBeTruthy();
  });

  it('R4c: stats are rings; roster rows are pill rows with the role in a small pill', async () => {
    const { paletteFor, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await render(<TeamContent />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    expect(within(screen.getByTestId('team-stat-Win rate')).getByTestId('stat-ring-circle')).toBeTruthy();
    expect(screen.queryAllByTestId('stat-ring-circle').length).toBeGreaterThanOrEqual(6);
    await fireEvent.press(screen.getByRole('button', { name: 'View team' }));
    const row = screen.getAllByTestId(/^team-roster-row-/)[0];
    expect(flatStyle(row)).toMatchObject({ borderRadius: radius.pill, backgroundColor: paletteFor('light').surface });
    const role = screen.getAllByTestId(/^team-roster-role-/)[0];
    expect(flatStyle(role)).toMatchObject({ borderRadius: radius.pill, backgroundColor: paletteFor('light').fill });
  });

  it('switches team with the chips', async () => {
    const lions = { ...team, id: 't2', name: 'Lions' };
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }, { team: lions, role: 'player' }] };
    await render(<TeamContent />);
    await fireEvent.press(screen.getByRole('button', { name: 'Lions' }));
    await waitFor(() => expect(mockGetRoster).toHaveBeenLastCalledWith('t2'));
  });

  it('captain: invites by username with the same calls', async () => {
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    mockFind.mockResolvedValue({ data: [{ id: 'p9', username: 'ann' }], error: null });
    mockInvite.mockResolvedValue({ error: null });
    await render(<TeamContent />);
    const field = await screen.findByLabelText('Add a player (2 slots left)');
    await fireEvent.changeText(field, ' ann ');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Invite' })[0]);
    await waitFor(() => expect(mockInvite).toHaveBeenCalledWith('t1', 'p9', 'player'));
    expect(mockFind).toHaveBeenCalledWith('ann');
    expect(screen.getByText('Invite sent to ann.')).toBeTruthy();
  });

  // Panos, 6 December: typing "s" showed the names, but dragging them
  // dragged the screen, which closed the keyboard and the list with it.
  it('captain: while names are suggested, a drag scrolls them and keeps the keyboard', async () => {
    const { clearSearchSuggestionsCache } = jest.requireActual<typeof import('@/lib/search-suggestions')>('@/lib/search-suggestions');
    clearSearchSuggestionsCache();
    mockSearchPlayers.mockResolvedValue({
      data: [{ id: 'u-st', username: 'stavros', full_name: 'Stavros Charalambous' }],
      error: null,
    });
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    await render(<TeamContent />);
    const scrollView = screen.getByTestId('team-content-scroll');
    expect(scrollView.props.keyboardDismissMode).toBe('on-drag');
    const field = await screen.findByLabelText('Add a player (2 slots left)');
    await fireEvent(field, 'focus');
    await fireEvent.changeText(field, 's');
    expect(await screen.findByText('Stavros Charalambous')).toBeTruthy();
    expect(screen.getByTestId('team-content-scroll').props.keyboardDismissMode).toBe('none');
    expect(screen.getByTestId('team-content-scroll').props.keyboardShouldPersistTaps).toBe('handled');
    mockSearchPlayers.mockResolvedValue({ data: [], error: null });
  });

  // Premium to play (Panos, 7 December): Team Premium is dropped, so a
  // captain sees no Team Premium section, on iOS or anywhere.
  it('captain on iOS: no Team Premium section, no Buy, no refund link', async () => {
    Platform.OS = 'ios';
    mockTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    await render(<TeamContent />);
    await screen.findByRole('button', { name: 'View team' });
    expect(screen.queryByText('Team Premium')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Buy' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Request a refund' })).toBeNull();
  });
});

describe('Teams segment roster retry', () => {
  it('clears the error when Try again loads the roster', async () => {
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    mockGetRoster.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    await render(<TeamContent />);
    await screen.findByText('Could not load roster.');
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('button', { name: 'View team' });
    expect(screen.queryByText('Could not load roster.')).toBeNull();
    expect(mockGetRoster).toHaveBeenCalledTimes(2);
  });
});

// R4c part B: light and dark, 100% and 200% (slider and phone).
// match-record.md point 6: XP is replaced by the level. The team level is
// the server's team_level for the team's first saved format, one decimal,
// with its format and a Provisional pill as player levels have (Anghelo,
// 12 December). The stats count team matches only, and say so.
describe('Team level and team-only stats (12 December)', () => {
  const ready = async () => {
    mockTeams = { status: 'ready', teams: [{ team: { ...team, xp: 120 }, role: 'player' }] };
    await render(<TeamContent />);
    await waitFor(() => expect(screen.getByTestId('team-header-open')).toBeTruthy());
  };

  it('a saved format: its level, one decimal, and the format; no XP ring', async () => {
    await ready();
    expect(screen.getByTestId('team-level')).toHaveTextContent('Level 6.4');
    expect(screen.getByTestId('team-level-format')).toHaveTextContent('5-a-side');
    expect(screen.queryByTestId('team-level-provisional')).toBeNull();
    expect(screen.queryByTestId('team-stat-XP')).toBeNull();
    expect(screen.queryByText('120')).toBeNull();
  });

  it('provisional: the Provisional pill player levels use', async () => {
    mockLevel = { status: 'ready', format: '7-a-side', level: 4, provisional: true };
    await ready();
    expect(screen.getByTestId('team-level')).toHaveTextContent('Level 4.0');
    expect(screen.getByTestId('team-level-format')).toHaveTextContent('7-a-side');
    expect(screen.getByTestId('team-level-provisional')).toHaveTextContent('Provisional');
  });

  it('no saved format: a dash, no pills', async () => {
    mockLevel = { status: 'ready', format: null, level: null, provisional: false };
    await ready();
    expect(screen.getByTestId('team-level')).toHaveTextContent('Level –');
    expect(screen.queryByTestId('team-level-format')).toBeNull();
    expect(screen.queryByTestId('team-level-provisional')).toBeNull();
  });

  it('loading or an error: a dash in the same slot', async () => {
    mockLevel = { status: 'loading' };
    await ready();
    expect(screen.getByTestId('team-level')).toHaveTextContent('Level –');
    await screen.unmount();
    mockLevel = { status: 'error', message: 'offline' };
    await ready();
    expect(screen.getByTestId('team-level')).toHaveTextContent('Level –');
  });

  it('a line under the stats: team matches only', async () => {
    await ready();
    expect(screen.getByTestId('team-stats-team-only')).toHaveTextContent('Team matches only');
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    try {
      await ready();
      expect(screen.getByTestId('team-stats-team-only')).toHaveTextContent('Μόνο αγώνες της ομάδας');
      expect(screen.getByTestId('team-level')).toHaveTextContent('Επίπεδο 6,4');
      expect(screen.getByTestId('team-level-format')).toHaveTextContent('5x5');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it.each(CASES)('%s, %s: the level row and the line are never cut', async (scheme, _l, slider, phone) => {
    mockLevel = { status: 'ready', format: '11-a-side', level: 6.4, provisional: true };
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await show(<TeamContent />, scheme, slider, phone);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    expectNotCut('Level 6.4');
    expectNotCut('Team matches only');
    expect(screen.getByTestId('team-level-provisional')).toBeTruthy();
    expectNoSidewaysScroll();
  });
});

describe('Teams segment at every text size (R4c)', () => {
  it.each(CASES)('%s, %s: rings, pill rows, nothing cut, room above the tab bar', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    const long = { ...team, name: 'Kato Polemidia United Football Club' };
    mockTeams = { status: 'ready', teams: [{ team: long, role: 'player' }] };
    await show(<TeamContent />, scheme, slider, phone);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    expectNotCut('Kato Polemidia United Football Club');
    expect(within(screen.getByTestId('team-stat-Win rate')).getByTestId('stat-ring-circle')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'View team' }));
    const row = screen.getAllByTestId(/^team-roster-row-/)[0];
    expect(flatStyle(row)).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.surface });
    expectLastCardClear();
    expectNoSidewaysScroll();
  });
});

// Panos's phone check (4 December): Goals and XP showed a tiny number. Every
// ring on the card is one size, set for the widest number it can show
// (99999), and every number is the normal ring number: never shrunk to fit.
// XP is gone (12 December: the level replaces it); Goals is the widest now.
describe('Teams segment: the stats card rings at every text size', () => {
  const hidden = { includeHiddenElements: true } as const;
  const LABELS = ['Played', 'Won', 'Drawn', 'Lost', 'Goals', 'Win rate'];

  async function ringSizes(goals: number, scheme: 'light' | 'dark', slider: number, phone: number, probeWidth: number) {
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    mockSeason = { status: 'ready', stats: { ...SEASON, goals_for: goals } };
    const view = await show(<TeamContent />, scheme, slider, phone);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    const probe = screen.getByTestId('team-stats-probe', hidden);
    expect(probe.props.children).toBe('99999');
    expect(flatStyle(probe)).toMatchObject({ opacity: 0, position: 'absolute' });
    expect(probe.props.accessibilityElementsHidden).toBe(true);
    expect(probe.props.importantForAccessibility).toBe('no-hide-descendants');
    await fireEvent(probe, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: probeWidth, height: 30 } } });
    const sizes = screen.getAllByTestId('stat-ring-circle').map((c) => {
      const { width, height } = flatStyle(c) as { width: number; height: number };
      expect(width).toBe(height);
      return width;
    });
    await view.unmount();
    return sizes;
  }

  it.each(CASES)('%s, %s: Goals uses the same number size as Played; nothing shrinks to fit', async (scheme, _l, slider, phone) => {
    mockTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    mockSeason = { status: 'ready', stats: { ...SEASON, goals_for: 99999 } };
    await show(<TeamContent />, scheme, slider, phone);
    await waitFor(() => expect(screen.getByRole('button', { name: 'View team' })).toBeTruthy());
    const played = flatStyle(screen.getByTestId('team-stat-number-Played'));
    for (const label of LABELS) {
      const number = screen.getByTestId(`team-stat-number-${label}`);
      expect(flatStyle(number).fontSize).toBe(played.fontSize);
      expect(number.props.adjustsFontSizeToFit).toBeUndefined();
      expect(number.props.numberOfLines).toBeUndefined();
    }
    expect(screen.getByLabelText('Goals 99999')).toBeTruthy();
  });

  it.each(CASES)('%s, %s: the rings are one size, the same for 1-digit and 5-digit goals', async (scheme, _l, slider, phone) => {
    const probeWidth = 60 * Math.max(slider, phone);
    const small = await ringSizes(7, scheme, slider, phone, probeWidth);
    const large = await ringSizes(99999, scheme, slider, phone, probeWidth);
    expect(new Set(small).size).toBe(1);
    expect(large).toEqual(small);
    expect(small[0]).toBeGreaterThan(probeWidth);
  });
});
