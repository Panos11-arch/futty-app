import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { i18n } from '@/lib/i18n';

import PlayerProfileScreen from '@/app/player-profile';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import { testIdsInOrder } from '../ads/test-ids';
import { CASES, expectLastCardClear, expectNotCut, expectNoSidewaysScroll, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

const mockFetchCard = jest.fn();
const mockFetchTeams = jest.fn();
let mockForm: Record<string, unknown>;
let mockRecent: Record<string, unknown>;
let mockTeammates: Record<string, unknown>;
const mockAuth = { user: { id: 'me' } };
let mockProfileId = 'p1';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ profileId: mockProfileId }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// G4a: the shared banner as a marker (its own rules: components/ads/ad-banner.test.tsx).
jest.mock('@/components/ads/ad-banner', () => jest.requireActual('../ads/test-ids').adBannerMarker());
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/use-premium-player', () => ({ usePremiumPlayer: () => false }));
// S22: the page asks the server for the card first (player_profile_card
// applies blocks and the adult-minor rule), then the player's teams.
jest.mock('@/lib/friends', () => ({
  ...jest.requireActual('@/lib/friends'),
  fetchProfileCard: (...a: unknown[]) => mockFetchCard(...a),
}));
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  fetchPlayerTeams: (...a: unknown[]) => mockFetchTeams(...a),
}));
// S21: their dream teams (the row's own states: components/dream-team/dream-teams-row.test.tsx).
let mockDreamSummary: Record<string, unknown> = { status: 'ready', summary: [] };
const mockDreamCalls: unknown[] = [];
jest.mock('@/lib/use-dream-team', () => ({
  useDreamTeamSummary: (id: unknown) => {
    mockDreamCalls.push(id);
    return { ...mockDreamSummary, reload: jest.fn() };
  },
}));
jest.mock('@/lib/match/use-profile-matches', () => ({
  usePlayerForm: () => mockForm,
  usePlayerRecentMatches: () => mockRecent,
  useMyTeammates: () => mockTeammates,
}));
const mockSeasonCalls: unknown[][] = [];
jest.mock('@/lib/match/use-stats', () => ({
  usePlayerSeasonStats: (...args: unknown[]) => {
    mockSeasonCalls.push(args);
    return {
      status: 'ready',
      stats: {
        appearances: 24,
        won: 15,
        drawn: 3,
        lost: 6,
        win_pct: 63,
        goals: 31,
        assists: 7,
        motm: 6,
        average_rating: 7.94,
        rated_matches: 20,
        level_start: null,
        level_end: null,
      },
      reload: jest.fn(),
    };
  },
}));
let mockStreakBadges: Record<string, unknown>;
const mockStreakCalls: unknown[][] = [];
jest.mock('@/lib/stats/use-streak', () => ({
  usePlayerStreakBadges: (...args: unknown[]) => {
    mockStreakCalls.push(args);
    return mockStreakBadges;
  },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const reload = jest.fn();

function card(id: string, over: Record<string, unknown> = {}) {
  return {
    card: {
      profile_id: id,
      username: 'bob',
      full_name: 'Bob Player',
      first_name: 'Bob',
      avatar_style: 'initials',
      avatar_kit_colour: null,
      avatar_number: null,
      avatar_illustration: null,
      avatar_player: null,
      level: 6.4,
      position: 'Winger',
      preferred_foot: 'Left',
      favourite_player: null,
      member_since: '2026-03-01',
      teams: [{ id: 't1', name: 'Kato United' }],
      team_count: 1,
      show_qr: false,
      friend_status: id === 'me' ? 'self' : 'none',
      request_id: null,
      ...over,
    },
    error: null,
  };
}

beforeEach(() => {
  mockProfileId = 'p1';
  mockFetchCard.mockReset().mockImplementation(({ profileId }: { profileId: string }) => Promise.resolve(card(profileId)));
  mockFetchTeams.mockReset().mockResolvedValue([
    { id: 't1', name: 'Kato United', kit_colour: 'kitSky', role: 'captain' },
    { id: 't2', name: 'Sunday Friends', kit_colour: null, role: 'player' },
  ]);
  (router.push as jest.Mock).mockClear();
  mockForm = { status: 'ready', form: ['L_forfeit', 'W', 'W', 'D', 'L'], reload };
  mockRecent = { status: 'ready', rows: [], reload };
  mockTeammates = { status: 'ready', teammates: [], reload };
  mockStreakCalls.length = 0;
  mockSeasonCalls.length = 0;
  mockDreamCalls.length = 0;
  mockDreamSummary = { status: 'ready', summary: [] };
  mockStreakBadges = {
    status: 'ready',
    badges: {
      inColour: false,
      badges: [{ badge: 'bronze', label: 'Bronze', weeks: 2, awardedAt: '2026-11-16T07:00:00+00:00' }],
    },
    reload,
  };
});

describe('Player profile', () => {
  it('shows the form in the server’s order, the forfeit chip included', async () => {
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
    expect(screen.getAllByTestId('form-chip').map((c) => c.props.accessibilityLabel)).toEqual([
      'lost by forfeit',
      'won',
      'won',
      'drew',
      'lost',
    ]);
    expect(screen.getByText('Recent matches')).toBeTruthy();
  });

  it('A7: the season stats, this year then all time, and a way to the leaderboards', async () => {
    const { router } = jest.requireMock<{ router: { push: jest.Mock } }>('expo-router');
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Season')).toBeTruthy());
    expect(screen.getByLabelText('Goals 31')).toBeTruthy();
    expect(screen.getByLabelText('Avg rating 7.9')).toBeTruthy();
    expect(mockSeasonCalls.at(-1)).toEqual(['p1', { kind: 'year', year: expect.any(Number) }]);
    await fireEvent.press(screen.getByText('All time'));
    expect(mockSeasonCalls.at(-1)).toEqual(['p1', { kind: 'all' }]);
    await fireEvent.press(screen.getByText('View leaderboards'));
    expect(router.push).toHaveBeenCalledWith('/match/leaderboards');
  });

  it('another player’s profile has no "Top teammates"', async () => {
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
    expect(screen.queryByText('Top teammates')).toBeNull();
  });

  it('the viewer’s own profile has it', async () => {
    mockProfileId = 'me';
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Top teammates')).toBeTruthy());
  });

  it('form error state', async () => {
    mockForm = { status: 'error', message: 'boom', reload };
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText("Couldn't load form")).toBeTruthy());
  });

  it('a profile that fails to load: an inline error with retry', async () => {
    mockFetchCard.mockResolvedValueOnce({ card: null, error: { message: 'boom' } });
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Couldn’t load this player.')).toBeTruthy());
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
    expect(mockFetchCard).toHaveBeenCalledTimes(2);
  });

  it('A11: another player’s streak badges, greyed while they aren’t Premium', async () => {
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Streak badges')).toBeTruthy());
    expect(mockStreakCalls).toContainEqual(['p1']);
    expect(screen.getByTestId('streak-badge-bronze-greyed')).toBeTruthy();
  });

  it('A11: a Premium player’s badges in colour', async () => {
    mockStreakBadges = {
      status: 'ready',
      badges: {
        inColour: true,
        badges: [{ badge: 'bronze', label: 'Bronze', weeks: 2, awardedAt: '2026-11-16T07:00:00+00:00' }],
      },
      reload,
    };
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByTestId('streak-badge-bronze-colour')).toBeTruthy());
  });

  it('A11: no badge row on the viewer’s own profile (their Streak card is on the Profile tab)', async () => {
    mockProfileId = 'me';
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
    expect(screen.queryByText('Streak badges')).toBeNull();
    expect(mockStreakCalls).toEqual([]);
  });

  it('G4a: another player’s profile ends with a banner ad', async () => {
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
    const ids = testIdsInOrder();
    expect(ids).toContain('player-profile-ad');
    expect(ids[ids.length - 1]).toBe('player-profile-ad');
  });

  it('S7b: Report and Block on another player’s profile', async () => {
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('player-profile-menu'));
    expect(screen.getByTestId('player-profile-menu-report')).toBeTruthy();
    expect(screen.getByTestId('player-profile-menu-block')).toBeTruthy();
    expect(screen.queryByTestId('player-profile-menu-delete')).toBeNull();
  });

  it('S7b: no Report or Block on the viewer’s own profile', async () => {
    mockProfileId = 'me';
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
    expect(screen.queryByTestId('player-profile-menu')).toBeNull();
  });

  it('G4a: never on the viewer’s own profile', async () => {
    mockProfileId = 'me';
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
    expect(screen.queryByTestId('player-profile-ad')).toBeNull();
  });

  it('G4a: no banner ad while loading or when the profile fails', async () => {
    mockFetchCard.mockReturnValueOnce(new Promise(() => {}));
    await render(<PlayerProfileScreen />);
    expect(screen.getByTestId('player-profile-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('player-profile-ad')).toBeNull();
    mockFetchCard.mockResolvedValueOnce({ card: null, error: { message: 'boom' } });
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Try again')).toBeTruthy());
    expect(screen.queryByTestId('player-profile-ad')).toBeNull();
  });
  it('S21: their saved dream teams open with their id; the row hides when they have none', async () => {
    mockDreamSummary = {
      status: 'ready',
      summary: [
        { format: 5, saved: false, formation: null, starters: 0 },
        { format: 7, saved: true, formation: '2-3-1', starters: 7 },
      ],
    };
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Dream teams')).toBeTruthy());
    expect(mockDreamCalls).toContain('p1');
    await fireEvent.press(screen.getByTestId('profile-dream-team-7'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/dream-team/[format]', params: { format: '7', profileId: 'p1' } });
    expect(screen.getByTestId('profile-dream-team-5').props.accessibilityState).toMatchObject({ disabled: true });
    // The banner ad stays last.
    const ids = testIdsInOrder();
    expect(ids[ids.length - 1]).toBe('player-profile-ad');
  });

  it('S21: no Dream teams row for a player without any', async () => {
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
    expect(screen.queryByText('Dream teams')).toBeNull();
  });

  // S22: the server decides who can be seen (blocks, the adult-minor rule,
  // deleted accounts); the app never works it out.
  describe('S22', () => {
    it('refused by the server: one line and Back, and nothing else loads', async () => {
      mockFetchCard.mockResolvedValue({ card: null, error: { message: 'player_not_found' } });
      await render(<PlayerProfileScreen />);
      expect(await screen.findByText('This player isn’t available.')).toBeTruthy();
      expect(screen.getByTestId('player-profile-unavailable')).toBeTruthy();
      expect(mockFetchCard).toHaveBeenCalledWith({ profileId: 'p1' });
      expect(mockFetchTeams).not.toHaveBeenCalled();
      expect(mockSeasonCalls).toEqual([]);
      expect(mockStreakCalls).toEqual([]);
      expect(screen.queryByTestId('player-profile-menu')).toBeNull();
      expect(screen.queryByTestId('player-profile-ad')).toBeNull();
      expect(screen.queryByText('Try again')).toBeNull();
      const back = screen.getByRole('button', { name: 'Back' });
      expect(back.props.testID).toBe('player-profile-back');
      await fireEvent.press(back);
      expect(router.back).toHaveBeenCalled();
    });

    it('the card with no QR, then the friend button, season, teams, dream teams, form, recent matches', async () => {
      mockDreamSummary = { status: 'ready', summary: [{ format: 7, saved: true, formation: '2-3-1', starters: 7 }] };
      await render(<PlayerProfileScreen />);
      await waitFor(() => expect(screen.getByTestId('player-profile-teams')).toBeTruthy());
      expect(screen.getByTestId('player-profile-card')).toBeTruthy();
      expect(screen.getByText('Bob Player')).toBeTruthy();
      expect(screen.queryByTestId('player-profile-card-qr')).toBeNull();
      // On this page the name isn't a button: it is this page.
      expect(screen.queryByTestId('player-profile-card-open-profile')).toBeNull();
      const ids = testIdsInOrder();
      const order = [
        'player-profile-card',
        'player-profile-friend',
        'player-season',
        'player-profile-teams',
        'profile-dream-team-7',
        'form-chip',
        'player-profile-ad',
      ].map((id) => ids.indexOf(id));
      expect(order.every((i) => i >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      expect(screen.getByText('Recent matches')).toBeTruthy();
      expect(mockFetchTeams).toHaveBeenCalledWith('p1');
    });

    it('each team opens its team page', async () => {
      await render(<PlayerProfileScreen />);
      await fireEvent.press(await screen.findByTestId('player-profile-team-t2'));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't2' } });
      expect(screen.getByRole('button', { name: 'Kato United, Captain' })).toBeTruthy();
    });

    it('R4c: the night hero with the ringed avatar and the card as translucent pills', async () => {
      const { paletteFor, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
      const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
      await render(<PlayerProfileScreen />);
      expect(flatStyle(screen.getByTestId('player-profile-card'))).toMatchObject({
        borderRadius: radius.hero,
        backgroundColor: paletteFor('light').night,
      });
      const facts = screen.getAllByTestId(/^player-profile-card-fact-\d+$/).map((p) => p.props.accessibilityLabel);
      expect(facts).toEqual(['@bob', 'Winger', 'Left foot', 'Level 6.4', 'Member since March 2026']);
      expect(flatStyle(screen.getByTestId('player-profile-card-fact-0')).backgroundColor).toBe(paletteFor('light').onNightPill);
      expect(screen.getByText('Bob Player').props.numberOfLines).toBeUndefined();
      expect(screen.getByRole('button', { name: 'Kato United, open team' })).toBeTruthy();
    });

    it('a team on the card opens its team page', async () => {
      await render(<PlayerProfileScreen />);
      await fireEvent.press(await screen.findByTestId('player-profile-card-team-t1'));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't1' } });
    });

    it('no teams: the section is hidden; a failed load: one line and Try again', async () => {
      mockFetchTeams.mockResolvedValueOnce([]);
      const first = await render(<PlayerProfileScreen />);
      await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
      expect(screen.queryByTestId('player-profile-teams')).toBeNull();
      await first.unmount();
      mockFetchTeams.mockRejectedValueOnce(new Error("Couldn't load. Try again."));
      await render(<PlayerProfileScreen />);
      expect(await screen.findByText("Couldn't load. Try again.")).toBeTruthy();
      await fireEvent.press(screen.getByTestId('player-profile-teams-retry'));
      expect(await screen.findByTestId('player-profile-team-t1')).toBeTruthy();
    });

    it('the friend button (Add friend) sends a request', async () => {
      await render(<PlayerProfileScreen />);
      expect(await screen.findByRole('button', { name: 'Add friend' })).toBeTruthy();
    });

    it('your own page: no friend button', async () => {
      mockProfileId = 'me';
      await render(<PlayerProfileScreen />);
      await waitFor(() => expect(screen.getByText('Form')).toBeTruthy());
      expect(screen.queryByTestId('player-profile-friend')).toBeNull();
    });
  });
});

// R4c part B: light and dark, 100% and 200% (slider and phone).
describe('Player profile at every text size (R4c)', () => {
  it.each(CASES)('%s, %s: the night hero, rings in a white card, nothing cut', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    mockFetchCard.mockImplementation(({ profileId }: { profileId: string }) =>
      Promise.resolve(card(profileId, { full_name: 'Christodoulos Papachristodoulou', favourite_player: 'Anorthosis Legend' })),
    );
    await show(<PlayerProfileScreen />, scheme, slider, phone);
    await waitFor(() => expect(screen.getByTestId('player-profile-teams')).toBeTruthy());
    expect(flatStyle(screen.getByTestId('player-profile-card'))).toMatchObject({ borderRadius: radius.hero, backgroundColor: p.night });
    expectNotCut('Christodoulos Papachristodoulou');
    expect(screen.getByLabelText('Favourite player Anorthosis Legend')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('player-season-tiles-card'))).toMatchObject({ borderRadius: radius.card, backgroundColor: p.surface });
    expect(screen.getAllByTestId('stat-ring-circle').length).toBeGreaterThanOrEqual(7);
    expect(flatStyle(screen.getByTestId('player-profile-team-t1'))).toMatchObject({ borderRadius: radius.pill });
    expectLastCardClear();
    expectNoSidewaysScroll();
  });

  // The longest favourite player the server allows (40 characters) stays one
  // pill that wraps inside the hero: no line limit, no "…", ordinary spaces
  // so lines break between words, and a pill that never grows past its row.
  it.each(CASES)('%s, %s: a long Favourite player pill wraps and is never cut', async (scheme, _l, slider, phone) => {
    const longest = 'Christodoulos Papachristodoulou Andreou';
    expect(longest.length).toBeLessThanOrEqual(40);
    mockFetchCard.mockImplementation(({ profileId }: { profileId: string }) =>
      Promise.resolve(card(profileId, { favourite_player: longest })),
    );
    await show(<PlayerProfileScreen />, scheme, slider, phone);
    const label = `Favourite player ${longest}`;
    const text = await screen.findByText(label);
    expectNotCut(label);
    expect(label).not.toMatch(/ /);
    expect(flatStyle(text).flexShrink).toBe(1);
    const pill = screen.getByLabelText(label);
    expect(flatStyle(pill)).toMatchObject({ maxWidth: '100%', borderRadius: radius.pill });
    expect(flatStyle(screen.getByTestId('player-profile-card-details'))).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
  });
});

// N4b-3b: the page in Greek. Position and foot are saved in English and shown
// in Greek; team roles in Greek; the name and team names are the player's own.
describe('Player profile in Greek (N4b-3b)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('el');
    mockFetchCard.mockImplementation(({ profileId }: { profileId: string }) =>
      Promise.resolve(card(profileId, { position: 'Defender', preferred_foot: 'Both', favourite_player: 'Marta', member_since: '2026-05-04' })),
    );
  });
  afterAll(async () => {
    await i18n.changeLanguage('en');
  });

  it('the facts, the teams and their roles in Greek', async () => {
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByTestId('player-profile-card')).toBeTruthy());
    const facts = screen.getAllByTestId(/^player-profile-card-fact-\d+$/).map((p) => p.props.accessibilityLabel);
    expect(facts).toEqual(['@bob', 'Άμυνα', 'Και τα δύο πόδια', expect.stringMatching(/^Επίπεδο 6[,.]4$/), 'Αγαπημένο ίνδαλμα: Marta', 'Μέλος από Μάιο 2026']);
    expect(screen.getByTestId('player-profile-card-team-t1').props.accessibilityLabel).toBe('Kato United, άνοιγμα ομάδας');
    expect(await screen.findByRole('button', { name: 'Kato United, Αρχηγός' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sunday Friends, Μέλος' })).toBeTruthy();
    expect(screen.getByText('Ομάδες')).toBeTruthy();
  });

  it('one foot: «Αριστερό πόδι»', async () => {
    mockFetchCard.mockImplementation(({ profileId }: { profileId: string }) => Promise.resolve(card(profileId, { position: 'Goalkeeper' })));
    await render(<PlayerProfileScreen />);
    await waitFor(() => expect(screen.getByTestId('player-profile-card')).toBeTruthy());
    const facts = screen.getAllByTestId(/^player-profile-card-fact-\d+$/).map((p) => p.props.accessibilityLabel);
    expect(facts.slice(0, 3)).toEqual(['@bob', 'Τέρμα', 'Αριστερό πόδι']);
  });

  it('a player the server refuses: the Greek line and Back', async () => {
    mockFetchCard.mockResolvedValue({ card: null, error: { message: 'player_not_found' } });
    await render(<PlayerProfileScreen />);
    expect(await screen.findByText('Αυτό το προφίλ δεν είναι διαθέσιμο.')).toBeTruthy();
    expect(screen.getByText('Πίσω')).toBeTruthy();
  });
});
