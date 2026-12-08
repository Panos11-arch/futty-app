// R8 core (Panos, 7 December 2026) on futty.app/p/<username>: the page shows
// the real profile sheet, so the city and Follow / Following come as the
// server says (player_profile_card's city and can_follow). Signed out, the
// page shows only Sign in: no profile, no Follow.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Modal, StyleSheet } from 'react-native';

import PlayerLinkScreen from '@/app/p/[username]';
import { loadWithFile, withTheme } from '@/components/ui/test-utils';
import type { ProfileCard } from '@/lib/friends';
import { i18n } from '@/lib/i18n';

import { CASES, expectNotCut, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-premium-player', () => ({ usePremiumPlayer: () => false }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }), SafeAreaView: View };
});
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ username: 'ben' }),
}));
const mockUser: { current: { id: string } | null } = { current: { id: 'me' } };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser.current }) }));
const mockFetchCard = jest.fn();
jest.mock('@/lib/friends', () => {
  const actual = jest.requireActual<typeof import('@/lib/friends')>('@/lib/friends');
  return { ...actual, fetchProfileCard: (...a: unknown[]) => mockFetchCard(...a) };
});
const mockFollows = { keys: new Set<string>(), toggle: jest.fn() };
jest.mock('@/lib/use-follows', () => ({
  useFollows: () => ({
    status: 'ready',
    isFollowing: (type: string, id: string) => mockFollows.keys.has(`${type}:${id}`),
    toggle: (...a: unknown[]) => mockFollows.toggle(...a),
    reload: jest.fn(),
  }),
}));
jest.mock('@/lib/match/use-stats', () => ({
  usePlayerSeasonStats: () => ({ status: 'ready', stats: null, reload: jest.fn() }),
}));
jest.mock('@/lib/moderation', () => ({ reportFavouritePlayer: jest.fn() }));

loadWithFile(Modal);

const LONG = 'Konstantinos Papadopoulos-Christodoulides the Third';

const CARD: ProfileCard = {
  profile_id: 'p-ben',
  username: 'ben',
  full_name: 'Ben Adult',
  first_name: 'Ben',
  avatar_style: 'initials',
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  level: null,
  position: 'Forward',
  preferred_foot: null,
  favourite_player: null,
  member_since: null,
  teams: [{ id: 't1', name: 'Kato United', city: 'Limassol', can_follow: true }],
  team_count: 1,
  show_qr: false,
  friend_status: 'none',
  request_id: null,
  city: 'Larnaca',
  can_follow: true,
};

function withCard(over: Partial<ProfileCard> = {}) {
  mockFetchCard.mockResolvedValue({ card: { ...CARD, ...over }, error: null });
}

beforeEach(() => {
  mockUser.current = { id: 'me' };
  mockFetchCard.mockReset();
  mockFollows.keys = new Set();
  mockFollows.toggle.mockReset().mockResolvedValue({ error: null });
  withCard();
});

describe('futty.app/p/<username>: city and Follow (R8 core)', () => {
  // Back to English once the page has gone, so nothing re-renders outside act.
  afterEach(async () => {
    await screen.unmount();
    await i18n.changeLanguage('en');
  });

  it('the player’s city pill, Follow for the player and for the team', async () => {
    await render(withTheme(<PlayerLinkScreen />));
    expect(await screen.findByTestId('profile-card-fact-city')).toBeTruthy();
    expect(screen.getByTestId('profile-card-fact-city').props.accessibilityLabel).toBe('Larnaca');
    expect(within(screen.getByTestId('profile-card-team-t1-city')).getByText('Limassol')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('profile-sheet-follow'));
    expect(mockFollows.toggle).toHaveBeenCalledWith('player', 'p-ben');
    await fireEvent.press(screen.getByTestId('profile-card-team-t1-follow'));
    expect(mockFollows.toggle).toHaveBeenCalledWith('team', 't1');
  });

  it('Following for a player and a team I follow', async () => {
    mockFollows.keys = new Set(['player:p-ben', 'team:t1']);
    await render(withTheme(<PlayerLinkScreen />));
    expect(within(await screen.findByTestId('profile-sheet-follow')).getByText('Following')).toBeTruthy();
    expect(within(screen.getByTestId('profile-card-team-t1-follow')).getByText('Following')).toBeTruthy();
  });

  it('no city and can_follow false: no city pill, no Follow', async () => {
    withCard({ city: null, can_follow: false, teams: [{ id: 't1', name: 'Kato United', city: null, can_follow: false }] });
    await render(withTheme(<PlayerLinkScreen />));
    await screen.findByTestId('profile-card');
    expect(screen.queryByTestId('profile-card-fact-city')).toBeNull();
    expect(screen.queryByTestId('profile-card-team-t1-city')).toBeNull();
    expect(screen.queryByTestId('profile-sheet-follow')).toBeNull();
    expect(screen.queryByTestId('profile-card-team-t1-follow')).toBeNull();
  });

  it('a refused follow: the existing line', async () => {
    mockFollows.toggle.mockResolvedValue({ error: { message: 'age_pair_refused' } });
    await render(withTheme(<PlayerLinkScreen />));
    await fireEvent.press(await screen.findByTestId('profile-sheet-follow'));
    expect((await screen.findByTestId('profile-sheet-follow-error')).props.children).toBe("You can't follow this player.");
  });

  it('signed out: Sign in only, no profile and no Follow', async () => {
    mockUser.current = null;
    await render(withTheme(<PlayerLinkScreen />));
    expect(screen.getByTestId('player-link-sign-in')).toBeTruthy();
    expect(screen.queryByTestId('profile-sheet-follow')).toBeNull();
    expect(mockFetchCard).not.toHaveBeenCalled();
  });

  // N4b-3b: Edit profile's four cities are saved in English and shown in the
  // player's language; names stay the player's own.
  it('in Greek: the team row and the city in Greek; the name is the player’s own', async () => {
    await i18n.changeLanguage('el');
    await render(withTheme(<PlayerLinkScreen />));
    expect((await screen.findByTestId('profile-card-team-t1')).props.accessibilityLabel).toBe(
      'Kato United, Λεμεσός, άνοιγμα ομάδας',
    );
    expect(screen.getByTestId('profile-card-fact-city').props.accessibilityLabel).toBe('Λάρνακα');
  });

  it.each(CASES)('%s, %s: names and cities never cut; the pills are grey', async (scheme, _l, slider, phone) => {
    withCard({ full_name: LONG, city: 'Agios Athanasios', teams: [{ id: 't1', name: LONG, city: 'Paralimni', can_follow: true }] });
    await show(<PlayerLinkScreen />, scheme, slider, phone);
    await screen.findByTestId('profile-card');
    for (const t of [LONG, 'Agios Athanasios', 'Paralimni']) expectNotCut(t);
    expect(StyleSheet.flatten(screen.getByTestId('profile-card-team-t1-city').props.style).backgroundColor).toBe(palette(scheme).fill);
    expect(StyleSheet.flatten(screen.getByTestId('profile-card-fact-city').props.style).backgroundColor).toBe(palette(scheme).onNightPill);
    expect(screen.getByTestId('profile-sheet-follow')).toBeTruthy();
  });
});
