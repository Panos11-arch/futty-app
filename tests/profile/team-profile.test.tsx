import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Modal } from 'react-native';

import { loadWithFile } from '@/components/ui/test-utils';

import TeamProfileScreen from '@/app/team-profile';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import { testIdsInOrder } from '../ads/test-ids';
import { CASES, expectLastCardClear, expectNotCut, expectNoSidewaysScroll, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const team = {
  id: 'tigers',
  name: 'Tigers',
  city: 'Nicosia',
  created_by: 'x',
  xp: 0,
  played: 10,
  won: 5,
  drawn: 2,
  lost: 3,
  goals: 20,
  roster_size: 7,
  substitute_slots: 2,
  created_at: '',
};
const lions = { ...team, id: 'lions', name: 'Lions' };
const pumas = { ...team, id: 'pumas', name: 'Pumas' };
let mockTeamRow: Record<string, unknown> = team;
const ANN = { profile_id: 'a', username: 'ann', full_name: null, role: 'captain', avatar_style: 'initials', avatar_kit_colour: null, avatar_number: null };
const BEA = { profile_id: 'b', username: 'bea', full_name: 'Bea Kyprianou', role: 'player', avatar_style: 'kit', avatar_kit_colour: 'kitGreen', avatar_number: 7 };
const CY = { profile_id: 'c', username: 'cy', full_name: 'Cy Player', role: 'player', avatar_style: 'initials', avatar_kit_colour: null, avatar_number: null };
let mockRoster: Record<string, unknown>[] = [ANN, BEA];
const mockFetchCard = jest.fn();
const mockCompetitions = jest.fn();

let mockMyTeams: Record<string, unknown>;
const mockHeadToHeadCalls: unknown[][] = [];
const mockToggle = jest.fn();

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useLocalSearchParams: () => ({ teamId: 'tigers' }) }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@/lib/supabase', () => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () => Promise.resolve({ data: mockTeamRow, error: null }),
  };
  return { supabase: { from: () => query } };
});
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  fetchTeamCompetitions: (...a: unknown[]) => mockCompetitions(...a),
  getTeamRoster: () => Promise.resolve({ data: mockRoster, error: null }),
}));
// S22: a player row opens the profile sheet (its own states: components/friends/profile-sheet.test.tsx).
jest.mock('@/lib/friends', () => ({
  ...jest.requireActual('@/lib/friends'),
  fetchProfileCard: (...a: unknown[]) => mockFetchCard(...a),
}));
jest.mock('@/lib/use-premium-player', () => ({ usePremiumPlayer: () => false }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => mockMyTeams }));
// G4a: the shared banner as a marker (its own rules: components/ads/ad-banner.test.tsx).
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());
jest.mock('@/lib/use-follows', () => ({
  useFollows: () => ({ status: 'ready', isFollowing: () => false, toggle: mockToggle, reload: jest.fn() }),
}));
jest.mock('@/lib/match/use-profile-matches', () => ({
  useTeamForm: () => ({ status: 'ready', form: ['W', 'L_forfeit', 'D'], reload: jest.fn() }),
  useHeadToHead: (...args: unknown[]) => {
    mockHeadToHeadCalls.push(args);
    return {
      status: 'ready',
      record: { team_id: args[0], opponent_team_id: args[1], played: 4, won: 2, drawn: 1, lost: 1, goals_for: 9, goals_against: 7, last_3: [] },
      reload: jest.fn(),
    };
  },
}));
const mockSeasonCalls: unknown[][] = [];
const mockPowerCalls: string[] = [];
let mockPower: Record<string, unknown> = { status: 'ready', rows: [], reload: jest.fn() };
let mockRecentRows: Record<string, unknown>[] = [];
jest.mock('@/lib/match/use-stats', () => ({
  useTeamSeasonStats: (...args: unknown[]) => {
    mockSeasonCalls.push(args);
    return {
      status: 'ready',
      stats: {
        played: 8,
        won: 5,
        drawn: 1,
        lost: 2,
        win_pct: 63,
        goals_for: 11,
        goals_against: 6,
        clean_sheets: 2,
        longest_win_run: 3,
        motm: 1,
        average_rating: 7,
      },
      reload: jest.fn(),
    };
  },
  useTeamRecentMatches: () => ({ status: 'ready', rows: mockRecentRows, reload: jest.fn() }),
  useTeamPowerRanking: (teamId: string) => {
    mockPowerCalls.push(teamId);
    return mockPower;
  },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

beforeEach(() => {
  mockHeadToHeadCalls.length = 0;
  mockPowerCalls.length = 0;
  mockRecentRows = [];
  mockPower = { status: 'ready', rows: [], reload: jest.fn() };
  mockToggle.mockReset().mockResolvedValue({ error: null });
  mockTeamRow = team;
  mockCompetitions.mockReset().mockResolvedValue([]);
  mockRoster = [ANN, BEA];
  mockFetchCard.mockReset().mockReturnValue(new Promise(() => {}));
  mockSeasonCalls.length = 0;
});

loadWithFile(Modal);

async function renderReady() {
  await render(<TeamProfileScreen />);
  await waitFor(() => expect(screen.getByText('Tigers')).toBeTruthy());
}

describe('Team profile', () => {
  it('A12: the roster shows each player’s kit avatar, and initials for the rest', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await render(<TeamProfileScreen />);
    expect(await screen.findByLabelText('Bea Kyprianou, shirt 7')).toBeTruthy();
    expect(screen.getAllByTestId('avatar-kit')).toHaveLength(1);
    expect(screen.getByLabelText('ann')).toBeTruthy();
  });

  it('shows the team’s form in the server’s order', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await renderReady();
    expect(screen.getAllByTestId('form-chip').map((c) => c.props.accessibilityLabel)).toEqual([
      'won',
      'lost by forfeit',
      'drew',
    ]);
  });

  it('A7: the season from team_season_stats, not the old counters; this year, then all time', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await renderReady();
    expect(screen.getByLabelText('Win rate 63%')).toBeTruthy();
    expect(screen.getByLabelText('Best run 3 wins')).toBeTruthy();
    expect(screen.queryByLabelText('Win rate 50%')).toBeNull();
    expect(mockSeasonCalls.at(-1)).toEqual(['tigers', { kind: 'year', year: expect.any(Number) }]);
    await fireEvent.press(screen.getByText('All time'));
    expect(mockSeasonCalls.at(-1)).toEqual(['tigers', { kind: 'all' }]);
    expect(screen.getByText('No confirmed matches yet')).toBeTruthy();
  });

  it('a viewer outside the team can follow it', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await renderReady();
    await fireEvent.press(screen.getByText('Follow'));
    expect(mockToggle).toHaveBeenCalledWith('team', 'tigers');
  });

  it('R4c: one night hero with the badge, the facts as translucent pills, the power ranking and Follow', async () => {
    const { paletteFor, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
    mockMyTeams = { status: 'ready', teams: [] };
    mockPower = { status: 'ready', rows: [{ format: '5-a-side', rank: 3, points: 1012.4, matches: 5 }], reload: jest.fn() };
    await renderReady();
    const hero = screen.getByTestId('team-profile-hero');
    expect(flatStyle(hero)).toMatchObject({ borderRadius: radius.hero, backgroundColor: paletteFor('light').night });
    expect(within(hero).getByTestId('team-profile-facts-0').props.accessibilityLabel).toBe('Nicosia');
    expect(flatStyle(within(hero).getByTestId('team-profile-facts-0')).backgroundColor).toBe(paletteFor('light').onNightPill);
    expect(within(hero).getByTestId('team-power-ranking-5')).toBeTruthy();
    expect(within(hero).getByTestId('follow-button')).toBeTruthy();
    expect(within(hero).getByText('Tigers').props.numberOfLines).toBeUndefined();
  });

  it('a member of the team gets no follow button', async () => {
    mockMyTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await renderReady();
    expect(screen.queryByTestId('follow-button')).toBeNull();
  });

  it('Manage team: a member opens team management for this team', async () => {
    const { router } = jest.requireMock<{ router: { push: jest.Mock } }>('expo-router');
    router.push.mockClear();
    mockMyTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await renderReady();
    await fireEvent.press(screen.getByRole('button', { name: 'Manage team' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/team', params: { teamId: 'tigers' } });
  });

  it('Manage team: a captain sees it too', async () => {
    mockMyTeams = { status: 'ready', teams: [{ team, role: 'captain' }] };
    await renderReady();
    expect(screen.getByTestId('team-profile-manage')).toBeTruthy();
  });

  it('Manage team: never for a viewer outside the team, a member of another team, or before my teams load', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await renderReady();
    expect(screen.queryByTestId('team-profile-manage')).toBeNull();
    await screen.unmount();

    mockMyTeams = { status: 'ready', teams: [{ team: lions, role: 'captain' }] };
    await renderReady();
    expect(screen.queryByTestId('team-profile-manage')).toBeNull();
    await screen.unmount();

    mockMyTeams = { status: 'loading' };
    await renderReady();
    expect(screen.queryByTestId('team-profile-manage')).toBeNull();
  });

  it('no head-to-head unless the viewer captains another team', async () => {
    mockMyTeams = { status: 'ready', teams: [{ team: lions, role: 'player' }] };
    await renderReady();
    expect(screen.queryByTestId('team-head-to-head')).toBeNull();
  });

  it('a captain of another team sees the head-to-head, from their team’s side', async () => {
    mockMyTeams = { status: 'ready', teams: [{ team: lions, role: 'captain' }] };
    await renderReady();
    expect(screen.getByTestId('team-head-to-head')).toBeTruthy();
    expect(mockHeadToHeadCalls.at(-1)).toEqual(['lions', 'tigers']);
    expect(screen.getByTestId('h2h-goals')).toHaveTextContent(/^9 : 7/);
  });

  it('a captain of two teams picks which one', async () => {
    mockMyTeams = { status: 'ready', teams: [{ team: lions, role: 'captain' }, { team: pumas, role: 'captain' }] };
    await renderReady();
    await fireEvent.press(screen.getByText('Pumas'));
    expect(mockHeadToHeadCalls.at(-1)).toEqual(['pumas', 'tigers']);
  });

  it('S15: its power ranking position in each format where it is listed; a row opens that ranking', async () => {
    const { router } = jest.requireMock<{ router: { push: jest.Mock } }>('expo-router');
    router.push.mockClear();
    mockMyTeams = { status: 'ready', teams: [] };
    mockPower = {
      status: 'ready',
      rows: [
        { format: '5-a-side', rank: 3, points: 1012.4, matches: 5 },
        { format: '9-a-side', rank: 1, points: 1046.6, matches: 4 },
      ],
      reload: jest.fn(),
    };
    await renderReady();
    expect(mockPowerCalls).toContain('tigers');
    // Retest 14 December: each pill names the ranking itself, so «#3 · 1012»
    // can't be read as a second team level; no separate caption.
    expect(screen.queryByText('Power ranking')).toBeNull();
    expect(screen.getByText('Power ranking 5-a-side: #3 · 1012 points')).toBeTruthy();
    expect(screen.getByText('Power ranking 9-a-side: #1 · 1047 points')).toBeTruthy();
    expect(screen.getByLabelText('Power ranking 5-a-side: position 3, 1012 points')).toBeTruthy();
    expect(screen.getByLabelText('Power ranking 9-a-side: position 1, 1047 points')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('team-power-ranking-9'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/rankings', params: { view: 'power', format: '9-a-side' } });
  });

  it('retest 14 December: one point is singular, on screen and spoken', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    mockPower = { status: 'ready', rows: [{ format: '7-a-side', rank: 2, points: 1, matches: 1 }], reload: jest.fn() };
    await renderReady();
    expect(screen.getByText('Power ranking 7-a-side: #2 · 1 point')).toBeTruthy();
    expect(screen.getByLabelText('Power ranking 7-a-side: position 2, 1 point')).toBeTruthy();
  });

  describe.each(CASES)('retest 14 December: the labelled power pill, %s, %s', (scheme, _label, slider, phoneScale) => {
    it('is one label in one pill, never cut', async () => {
      mockMyTeams = { status: 'ready', teams: [] };
      mockPower = { status: 'ready', rows: [{ format: '5-a-side', rank: 4, points: 980, matches: 5 }], reload: jest.fn() };
      await show(<TeamProfileScreen />, scheme, slider, phoneScale);
      const pill = await screen.findByTestId('team-power-ranking-5');
      expect(within(pill).getByText('Power ranking 5-a-side: #4 · 980 points')).toBeTruthy();
      expectNotCut('Power ranking 5-a-side: #4 · 980 points');
    });
  });

  it('S15: no power ranking section when the team is listed nowhere', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await renderReady();
    expect(screen.queryByTestId('team-power-ranking')).toBeNull();
  });

  it('S15: the power ranking can fail on its own, with Try again', async () => {
    const reload = jest.fn();
    mockMyTeams = { status: 'ready', teams: [] };
    mockPower = { status: 'error', message: 'boom', reload };
    await renderReady();
    await fireEvent.press(screen.getByText('Try again'));
    expect(reload).toHaveBeenCalled();
  });

  it('G4a: another team’s page ends with a banner ad', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await renderReady();
    const ids = testIdsInOrder();
    expect(ids).toContain('team-profile-ad');
    expect(ids[ids.length - 1]).toBe('team-profile-ad');
  });

  it('S20A: the team badge in its kit colour', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    mockTeamRow = { ...team, kit_colour: 'kitSky' };
    await renderReady();
    expect(screen.getByTestId('team-badge')).toBeTruthy();
  });

  it('S20A/S22: a member opens the profile sheet, not a new page', async () => {
    const { router } = jest.requireMock<{ router: { push: jest.Mock } }>('expo-router');
    router.push.mockClear();
    mockMyTeams = { status: 'ready', teams: [] };
    await renderReady();
    await fireEvent.press(screen.getByRole('button', { name: 'Bea Kyprianou, Player' }));
    expect(await screen.findByTestId('profile-sheet-sheet')).toBeTruthy();
    expect(mockFetchCard).toHaveBeenCalledWith({ profileId: 'b' });
    expect(router.push).not.toHaveBeenCalled();
  });

  it('S20A: Leagues lists where it plays; a row opens the competition', async () => {
    const { router } = jest.requireMock<{ router: { push: jest.Mock } }>('expo-router');
    router.push.mockClear();
    mockMyTeams = { status: 'ready', teams: [] };
    mockCompetitions.mockResolvedValue([
      { league_id: 'l1', name: 'Nicosia 5s', format: '5-a-side', running: true },
      { league_id: 'l2', name: 'Paphos 7s', format: '7-a-side', running: false },
    ]);
    await renderReady();
    expect(await screen.findByText('Leagues')).toBeTruthy();
    expect(mockCompetitions).toHaveBeenCalledWith('tigers');
    await fireEvent.press(screen.getByTestId('team-league-l1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/[id]', params: { id: 'l1' } });
    expect(screen.getByText('Paphos 7s')).toBeTruthy();
  });

  it('S20A: no Leagues section when it plays in none', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    await renderReady();
    await waitFor(() => expect(mockCompetitions).toHaveBeenCalled());
    expect(screen.queryByText('Leagues')).toBeNull();
  });

  it('S20A: Leagues can fail on its own, with Try again', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    mockCompetitions.mockRejectedValueOnce(new Error("Couldn't load. Try again."));
    await renderReady();
    expect(await screen.findByText("Couldn't load. Try again.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('team-leagues-retry'));
    await waitFor(() => expect(mockCompetitions).toHaveBeenCalledTimes(2));
  });

  it('S20A: a deleted team shows its history read-only, with no Follow', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    mockTeamRow = { ...team, deleted_at: '2026-11-27T10:00:00Z' };
    await renderReady();
    expect(screen.getByText('Deleted team')).toBeTruthy();
    expect(screen.queryByTestId('follow-button')).toBeNull();
    expect(screen.getByText('Recent matches')).toBeTruthy();
    expect(mockCompetitions).not.toHaveBeenCalled();
  });

  it('G4a: never on a team the viewer plays for, nor before that is known', async () => {
    mockMyTeams = { status: 'ready', teams: [{ team, role: 'player' }] };
    await renderReady();
    expect(screen.queryByTestId('team-profile-ad')).toBeNull();
    mockMyTeams = { status: 'loading' };
    await renderReady();
    expect(screen.queryByTestId('team-profile-ad')).toBeNull();
  });

  describe('S22', () => {
    it('the captain first with a Captain badge, then players in the server’s order', async () => {
      mockMyTeams = { status: 'ready', teams: [] };
      mockRoster = [BEA, ANN, CY];
      await renderReady();
      const rows = testIdsInOrder().filter((id) => id.startsWith('team-member-'));
      expect(rows).toEqual(['team-member-a', 'team-member-b', 'team-member-c']);
      expect(screen.getAllByTestId('team-profile-captain-badge')).toHaveLength(1);
      expect(screen.getByText('Captain')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'ann, Captain' })).toBeTruthy();
    });

    it('no captain: just players, no badge', async () => {
      mockMyTeams = { status: 'ready', teams: [] };
      mockRoster = [BEA, CY];
      await renderReady();
      expect(screen.queryByTestId('team-profile-captain-badge')).toBeNull();
      expect(testIdsInOrder().filter((id) => id.startsWith('team-member-'))).toEqual(['team-member-b', 'team-member-c']);
    });

    it('the record: P, W, D and L for the picked season, shown once', async () => {
      mockMyTeams = { status: 'ready', teams: [] };
      await renderReady();
      expect(screen.getByTestId('team-profile-record')).toBeTruthy();
      expect(screen.getByLabelText('Played 8')).toBeTruthy();
      expect(screen.getByLabelText('Won 5')).toBeTruthy();
      expect(screen.getByLabelText('Drawn 1')).toBeTruthy();
      expect(screen.getByLabelText('Lost 2')).toBeTruthy();
      for (const letter of ['P', 'W', 'D', 'L']) expect(screen.getAllByText(letter).length).toBeGreaterThan(0);
      // Never the same fact twice: the season tiles drop Played and W-D-L here.
      expect(screen.queryByLabelText('W-D-L 5-1-2')).toBeNull();
      expect(screen.getAllByLabelText('Played 8')).toHaveLength(1);
    });

    it('players, record, form, then leagues, in that order', async () => {
      mockMyTeams = { status: 'ready', teams: [] };
      mockCompetitions.mockResolvedValue([{ league_id: 'l1', name: 'Nicosia 5s', format: '5-a-side', running: true }]);
      await renderReady();
      await waitFor(() => expect(screen.getByTestId('team-leagues')).toBeTruthy());
      const ids = testIdsInOrder();
      const order = ['team-member-a', 'team-profile-record', 'form-chip', 'team-leagues', 'team-season'].map((id) =>
        ids.indexOf(id),
      );
      expect(order.every((i) => i >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
  });
});

// R4c part B: light and dark, 100% and 200% (slider and phone).
describe('Team profile at every text size (R4c)', () => {
  it.each(CASES)('%s, %s: one night hero, pill rows, nothing cut', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    mockMyTeams = { status: 'ready', teams: [] };
    mockTeamRow = { ...team, name: 'Kato Polemidia United Football Club' };
    await show(<TeamProfileScreen />, scheme, slider, phone);
    await waitFor(() => expect(screen.getByTestId('team-profile-hero')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('team-profile-hero'))).toMatchObject({ borderRadius: radius.hero, backgroundColor: p.night });
    expectNotCut('Kato Polemidia United Football Club');
    expect(within(screen.getByTestId('team-profile-hero')).getByTestId('follow-button')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('team-member-a'))).toMatchObject({ borderRadius: radius.pill, backgroundColor: p.surface });
    expect(screen.getByTestId('team-member-b').props.accessibilityLabel).toBe('Bea Kyprianou, Player');
    expectLastCardClear();
    expectNoSidewaysScroll();
    mockTeamRow = team;
  });
});

// Panos's phone check (4 December).
describe('Team profile: phone check fixes', () => {
  const hidden = { includeHiddenElements: true } as const;
  const recent = {
    profile_id: 'tigers',
    match_id: 'm1',
    kickoff_at: '2026-11-07T17:00:00.000Z',
    kickoff_local: '2026-11-07T19:00:00',
    venue_id: 'v1',
    venue_name: 'Kolonaki',
    kind: 'named',
    side: 'a',
    label: 'E2E Android 2 FC',
    opponent_label: 'Tigers',
    team_id: 't2',
    opponent_team_id: 'tigers',
    goals_for: 2,
    goals_against: 1,
    result: 'W',
    forfeit_side: null,
    forfeit_reason: null,
  };

  it.each(CASES)('%s, %s: Recent matches names wrap only between words, around the score pill', async (scheme, _l, slider, phone) => {
    mockMyTeams = { status: 'ready', teams: [] };
    mockRecentRows = [recent];
    await show(<TeamProfileScreen />, scheme, slider, phone);
    const probeA = await screen.findByTestId('score-line-probe-a', hidden);
    await fireEvent(probeA, 'textLayout', { nativeEvent: { lines: [{ text: 'E2E Androi' }, { text: 'd 2 FC' }] } });
    await fireEvent(screen.getByTestId('score-line-probe-b', hidden), 'textLayout', { nativeEvent: { lines: [{ text: 'Tigers' }] } });
    const stacked = screen.getByTestId('score-line-stacked');
    expect((stacked.children as { props: { testID?: string } }[]).map((c) => c.props.testID)).toEqual([
      'score-line-name-a',
      'score-line-pill',
      'score-line-name-b',
    ]);
    expectNotCut('E2E Android 2 FC');
    expect(within(stacked).getByText('E2E Android 2 FC')).toBeTruthy();
    expect(within(stacked).getByText('2 : 1')).toBeTruthy();
  });

  it('the power-ranking pill centres its text, as the other hero pills do', async () => {
    mockMyTeams = { status: 'ready', teams: [] };
    mockPower = { status: 'ready', rows: [{ format: '5-a-side', rank: 4, points: 980, matches: 5 }], reload: jest.fn() };
    await renderReady();
    expect(flatStyle(screen.getByTestId('team-power-ranking-5'))).toMatchObject({
      alignItems: 'center',
      alignContent: 'center',
      justifyContent: 'center',
    });
  });
});
