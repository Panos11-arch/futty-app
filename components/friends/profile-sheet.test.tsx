// S20: another player's sheet: the S19 card without the QR or Share / Scan /
// Edit, this season's stats, then Add friend / Requested / Accept / Friends
// and Message <first name>. Loading, not found, error and data states; every
// button; the words rules.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Modal, Pressable, StyleSheet, Text } from 'react-native';

import { playerUnavailable, ProfileSheet, ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { loadWithFile, withTheme } from '@/components/ui/test-utils';
import { colors, radius } from '@/constants/futty-theme';
import type { FriendStatus, ProfileCard } from '@/lib/friends';
import { i18n } from '@/lib/i18n';

import { CASES, expectNotCut, palette, show } from '../../tests/r4c/scale';
import { A11Y_CASES, expectFontFollows, showWith } from '../../tests/r8/a11y';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../../tests/r4c/scale')>('../../tests/r4c/scale').windowDimensionsMock(),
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
const mockHaptic = { tap: jest.fn(), success: jest.fn(), error: jest.fn() };
jest.mock('@/lib/haptics', () => ({
  haptic: { tap: () => mockHaptic.tap(), success: () => mockHaptic.success(), error: () => mockHaptic.error() },
}));
const mockQr = jest.fn();
jest.mock('react-native-qrcode-svg', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return function QRCodeMock(props: { value: string }) {
    mockQr(props);
    return React.createElement(View, { testID: 'qr' });
  };
});

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));

const mockApi = {
  fetchProfileCard: jest.fn(),
  sendFriendRequest: jest.fn(),
  cancelFriendRequest: jest.fn(),
  acceptFriendRequest: jest.fn(),
  declineFriendRequest: jest.fn(),
  unfriend: jest.fn(),
  openFriendConversation: jest.fn(),
};
jest.mock('@/lib/friends', () => {
  const actual = jest.requireActual<typeof import('@/lib/friends')>('@/lib/friends');
  return {
    ...actual,
    fetchProfileCard: (...a: unknown[]) => mockApi.fetchProfileCard(...a),
    sendFriendRequest: (...a: unknown[]) => mockApi.sendFriendRequest(...a),
    cancelFriendRequest: (...a: unknown[]) => mockApi.cancelFriendRequest(...a),
    acceptFriendRequest: (...a: unknown[]) => mockApi.acceptFriendRequest(...a),
    declineFriendRequest: (...a: unknown[]) => mockApi.declineFriendRequest(...a),
    unfriend: (...a: unknown[]) => mockApi.unfriend(...a),
  };
});
jest.mock('@/lib/messages', () => {
  const actual = jest.requireActual<typeof import('@/lib/messages')>('@/lib/messages');
  return { ...actual, openFriendConversation: (...a: unknown[]) => mockApi.openFriendConversation(...a) };
});
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
// R8 core: my own follows (lib/use-follows.ts), as the sheet reads them.
const mockFollows = { keys: new Set<string>(), toggle: jest.fn() };
jest.mock('@/lib/use-follows', () => ({
  useFollows: () => ({
    status: 'ready',
    isFollowing: (type: string, id: string) => mockFollows.keys.has(`${type}:${id}`),
    toggle: (...a: unknown[]) => mockFollows.toggle(...a),
    reload: jest.fn(),
  }),
}));
const mockReport = jest.fn();
jest.mock('@/lib/moderation', () => ({ reportFavouritePlayer: (...a: unknown[]) => mockReport(...a) }));
const mockStats = jest.fn();
jest.mock('@/lib/match/use-stats', () => ({ usePlayerSeasonStats: (...a: unknown[]) => mockStats(...a) }));

loadWithFile(Modal);

const CARD: ProfileCard = {
  profile_id: 'p-ben',
  username: 'ben',
  full_name: 'Ben Adult',
  first_name: 'Ben',
  avatar_style: 'initials',
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  level: 6.4,
  position: 'Forward',
  preferred_foot: 'Left',
  favourite_player: null,
  member_since: '2026-03-01',
  teams: [{ id: 't1', name: 'Kato United', city: null, can_follow: false }],
  team_count: 1,
  show_qr: false,
  friend_status: 'none',
  request_id: null,
  city: null,
  can_follow: false,
};

function cardWith(status: FriendStatus, over: Partial<ProfileCard> = {}) {
  return { card: { ...CARD, friend_status: status, ...over }, error: null };
}

async function open(props: Partial<Parameters<typeof ProfileSheet>[0]> = {}) {
  const onClose = jest.fn();
  const onChanged = jest.fn();
  const sheet = (visible: boolean) =>
    withTheme(
      <ProfileSheet visible={visible} who={{ username: 'ben' }} onClose={onClose} onChanged={onChanged} {...props} />,
    );
  const utils = await render(sheet(true));
  /** The owner hides the sheet (as after onClose); it slides away and its Modal goes. */
  const dismiss = async () => {
    await utils.rerender(sheet(false));
    await waitFor(() => expect(screen.queryByTestId('profile-sheet-sheet')).toBeNull());
  };
  return { onClose, onChanged, dismiss };
}

beforeEach(() => {
  Object.values(mockApi).forEach((f) => f.mockReset());
  Object.values(mockHaptic).forEach((f) => f.mockReset());
  mockPush.mockReset();
  mockQr.mockReset();
  mockReport.mockReset();
  mockStats.mockReset().mockReturnValue({ status: 'ready', stats: null, reload: jest.fn() });
  mockApi.fetchProfileCard.mockResolvedValue(cardWith('none'));
  mockFollows.keys = new Set();
  mockFollows.toggle.mockReset().mockResolvedValue({ error: null });
});

describe('states', () => {
  it('nothing while closed', async () => {
    await render(withTheme(<ProfileSheet visible={false} who={{ username: 'ben' }} onClose={jest.fn()} />));
    expect(screen.queryByTestId('profile-sheet-sheet')).toBeNull();
    expect(mockApi.fetchProfileCard).not.toHaveBeenCalled();
  });

  it('skeletons while loading', async () => {
    mockApi.fetchProfileCard.mockReturnValue(new Promise(() => {}));
    await open();
    expect(screen.getByTestId('profile-sheet-handle')).toBeTruthy();
    expect(screen.getByTestId('profile-sheet-skeleton')).toBeTruthy();
  });

  // S22: from a list, the server refusing (blocked, the adult-minor rule, a
  // deleted account) reads "This player isn't available." with Back.
  it('not found from a list: "This player isn\u2019t available." and Back', async () => {
    mockApi.fetchProfileCard.mockResolvedValue({ card: null, error: { message: 'player_not_found' } });
    const { onClose } = await open({ who: { profileId: 'p-ben' } });
    expect(await screen.findByText(playerUnavailable())).toBeTruthy();
    expect(playerUnavailable()).toBe('This player isn\u2019t available.');
    expect(screen.queryByText('Player not found.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Back' }).props.testID).toBe('profile-sheet-done');
    await fireEvent.press(screen.getByTestId('profile-sheet-done'));
    expect(onClose).toHaveBeenCalled();
  });

  it('not found from Scan: Scan again', async () => {
    mockApi.fetchProfileCard.mockResolvedValue({ card: null, error: { message: 'player_not_found' } });
    const onScanAgain = jest.fn();
    await open({ onScanAgain });
    expect(await screen.findByText('Player not found.')).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: 'Scan again' }));
    expect(onScanAgain).toHaveBeenCalled();
  });

  it('an error: one line and Try again', async () => {
    mockApi.fetchProfileCard.mockResolvedValueOnce({ card: null, error: { message: 'boom' } });
    await open();
    expect(await screen.findByText("This card couldn't load.")).toBeTruthy();
    mockApi.fetchProfileCard.mockResolvedValueOnce(cardWith('none'));
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('profile-card')).toBeTruthy();
  });

  it('the card, never a QR, without Share, Scan or Edit, then the season', async () => {
    mockStats.mockReturnValue({
      status: 'ready',
      stats: { games: 24, goals: 19, assists: 11, avg_rating: 7.3, wins: 14, motm: 4, totw: 3, showed_up_pct: 92 },
      reload: jest.fn(),
    });
    await open();
    expect(await screen.findByTestId('profile-card')).toBeTruthy();
    expect(screen.getByText('Ben Adult')).toBeTruthy();
    expect(screen.getByText('@ben')).toBeTruthy();
    expect(screen.queryByTestId('profile-card-qr')).toBeNull();
    expect(mockQr).not.toHaveBeenCalled();
    for (const id of ['my-card-share', 'my-card-scan', 'my-card-edit']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByText('This season')).toBeTruthy();
    expect(mockStats).toHaveBeenCalledWith('p-ben', expect.objectContaining({ kind: 'year' }));
  });

  // R4c: season-stats.tsx draws rings now; the sheet shows them in one white card, untouched here.
  it('the season as rings in one card (R4c)', async () => {
    mockStats.mockReturnValue({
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
    });
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.getByTestId('player-season-tiles-card')).toBeTruthy();
    expect(screen.getAllByTestId('stat-ring-circle')).toHaveLength(7);
    expect(screen.getByLabelText('Goals 31')).toBeTruthy();
  });

  // S22 (note 5): navigation waits for the sheet to leave the screen.
  it.each([
    ['View full profile', 'profile-sheet-full-profile'],
    ['the name', 'profile-card-open-profile'],
  ])('%s closes the sheet, then opens their profile once it has gone', async (_, testID) => {
    const { onClose, dismiss } = await open();
    await fireEvent.press(await screen.findByTestId(testID));
    expect(onClose).toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    await dismiss();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p-ben' } });
  });

  it('a team on the card closes the sheet, then opens that team once it has gone', async () => {
    const { onClose, dismiss } = await open();
    await fireEvent.press(await screen.findByTestId('profile-card-team-t1'));
    expect(onClose).toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    await dismiss();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't1' } });
  });

  it('View full profile is a 3-word button below the season', async () => {
    await open();
    const button = await screen.findByRole('button', { name: 'View full profile' });
    expect(button.props.testID).toBe('profile-sheet-full-profile');
  });

  it('closing without a tap opens nothing', async () => {
    const { dismiss } = await open();
    await screen.findByTestId('profile-card');
    await dismiss();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('looks up by id too', async () => {
    await open({ who: { profileId: 'p-ben' } });
    await screen.findByTestId('profile-card');
    expect(mockApi.fetchProfileCard).toHaveBeenCalledWith({ profileId: 'p-ben' });
  });
});

describe('the friendship', () => {
  it.each(['self', 'unavailable'] as const)('%s: no button (A5 for an adult and a minor)', async (status) => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith(status));
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryByTestId('profile-sheet-friend')).toBeNull();
    expect(screen.queryByTestId('profile-sheet-message')).toBeNull();
  });

  it('Add friend → Requested, with a haptic', async () => {
    mockApi.sendFriendRequest.mockResolvedValue({ requestId: 'r1', error: null });
    const { onChanged } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add friend' }));
    expect(mockApi.sendFriendRequest).toHaveBeenCalledWith('p-ben');
    expect(await screen.findByRole('button', { name: 'Requested' })).toBeTruthy();
    expect(mockHaptic.success).toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalled();
    expect(screen.queryByTestId('profile-sheet-message')).toBeNull();
  });

  it('Add friend refused: one line, no change', async () => {
    mockApi.sendFriendRequest.mockResolvedValue({ requestId: null, error: { message: 'blocked' } });
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add friend' }));
    expect(await screen.findByText("You can't add this player.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add friend' })).toBeTruthy();
    expect(mockHaptic.error).toHaveBeenCalled();
  });

  it('Requested: a tap cancels it', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('requested', { request_id: 'r1' }));
    mockApi.cancelFriendRequest.mockResolvedValue({ error: null });
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Requested' }));
    expect(mockApi.cancelFriendRequest).toHaveBeenCalledWith('r1');
    expect(await screen.findByRole('button', { name: 'Add friend' })).toBeTruthy();
  });

  it('They asked: Accept → Friends and Message', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('incoming', { request_id: 'r1' }));
    mockApi.acceptFriendRequest.mockResolvedValue({ conversationId: 'c1', error: null });
    await open();
    expect(await screen.findByRole('button', { name: 'Decline' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Accept' }));
    expect(mockApi.acceptFriendRequest).toHaveBeenCalledWith('r1');
    expect(await screen.findByRole('button', { name: 'Friends' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Message Ben' })).toBeTruthy();
    expect(mockHaptic.success).toHaveBeenCalled();
  });

  // Android bug hunt 12 Dec (bug 20): Accept and Decline stood alone, with
  // nothing saying what they answer. A line above them says it.
  it('They asked: a line says it is a friend request, above Accept and Decline; gone once answered', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('incoming', { request_id: 'r1' }));
    mockApi.acceptFriendRequest.mockResolvedValue({ conversationId: 'c1', error: null });
    await open();
    expect(await screen.findByTestId('profile-sheet-request-line')).toHaveTextContent('Sent you a friend request');
    await fireEvent.press(screen.getByRole('button', { name: 'Accept' }));
    await screen.findByRole('button', { name: 'Friends' });
    expect(screen.queryByTestId('profile-sheet-request-line')).toBeNull();
  });

  it('no request line for anyone who did not ask', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('requested', { request_id: 'r1' }));
    await open();
    await screen.findByRole('button', { name: 'Requested' });
    expect(screen.queryByTestId('profile-sheet-request-line')).toBeNull();
  });

  it('They asked: Decline → Add friend', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('incoming', { request_id: 'r1' }));
    mockApi.declineFriendRequest.mockResolvedValue({ error: null });
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Decline' }));
    expect(mockApi.declineFriendRequest).toHaveBeenCalledWith('r1');
    expect(await screen.findByRole('button', { name: 'Add friend' })).toBeTruthy();
  });

  it('a request already gone: one line', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('incoming', { request_id: null }));
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Accept' }));
    expect(await screen.findByText('This request is gone. Pull to refresh.')).toBeTruthy();
    expect(mockApi.acceptFriendRequest).not.toHaveBeenCalled();
  });

  it('Friends: Unfriend asks first; Keep friend keeps it', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('friends'));
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Friends' }));
    expect(screen.getByRole('button', { name: 'Unfriend' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep friend' }));
    expect(screen.getByRole('button', { name: 'Friends' })).toBeTruthy();
    expect(mockApi.unfriend).not.toHaveBeenCalled();
  });

  it('Friends: Unfriend → Add friend', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('friends'));
    mockApi.unfriend.mockResolvedValue({ error: null });
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Friends' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Unfriend' }));
    expect(mockApi.unfriend).toHaveBeenCalledWith('p-ben');
    expect(await screen.findByRole('button', { name: 'Add friend' })).toBeTruthy();
  });

  it('Message <first name> opens the friend chat', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('friends'));
    mockApi.openFriendConversation.mockResolvedValue({ conversationId: 'c1', error: null });
    const { onClose, dismiss } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Message Ben' }));
    expect(mockApi.openFriendConversation).toHaveBeenCalledWith('p-ben');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockPush).not.toHaveBeenCalled();
    await dismiss();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/messages/[id]', params: { id: 'c1' } });
  });

  it('Message refused: one line', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('friends'));
    mockApi.openFriendConversation.mockResolvedValue({ conversationId: null, error: { message: 'not_friends' } });
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Message Ben' }));
    expect(await screen.findByText('Add them as a friend to message them.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each(['none', 'requested', 'incoming', 'friends'] as const)('%s: buttons are 1-3 words', async (status) => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith(status, { request_id: 'r1' }));
    await open();
    await screen.findByTestId('profile-sheet-friend');
    const labels = ['profile-sheet-friend', 'profile-sheet-decline', 'profile-sheet-message']
      .map((id) => screen.queryByTestId(id)?.props.accessibilityLabel as string | undefined)
      .filter((l): l is string => !!l);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(label.split(' ').length).toBeLessThanOrEqual(3);
  });
});

// S19 decided the favourite player's Report button comes with S20.
describe('reporting their favourite player', () => {
  it('Report sends a favourite_player report with the reason', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { favourite_player: 'Someone rude' }));
    mockReport.mockResolvedValue({ error: null });
    await open();
    await fireEvent.press(await screen.findByTestId('profile-sheet-report'));
    await fireEvent.changeText(screen.getByTestId('report-reason'), 'Offensive');
    await fireEvent.press(screen.getByTestId('report-send'));
    await waitFor(() => expect(mockReport).toHaveBeenCalledWith('me', 'p-ben', 'Offensive'));
  });

  it('a failed report: one line', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { favourite_player: 'Someone rude' }));
    mockReport.mockResolvedValue({ error: { message: 'denied' } });
    await open();
    await fireEvent.press(await screen.findByTestId('profile-sheet-report'));
    await fireEvent.changeText(screen.getByTestId('report-reason'), 'Offensive');
    await fireEvent.press(screen.getByTestId('report-send'));
    expect(await screen.findByText('Could not send. Try again.')).toBeTruthy();
  });

  it('no favourite player, or your own card: no Report', async () => {
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryByTestId('profile-sheet-report')).toBeNull();
  });

  it('your own card: no Report', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('self', { favourite_player: 'Iniesta' }));
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryByTestId('profile-sheet-report')).toBeNull();
  });
});

// S22: one sheet per screen; every player tap in it goes through useOpenPlayer.
describe('ProfileSheetHost and useOpenPlayer', () => {
  function Opener({ id }: { id: string | null }) {
    const openPlayer = useOpenPlayer();
    return (
      <Pressable testID="opener" accessibilityRole="button" onPress={() => openPlayer(id)}>
        <Text>open</Text>
      </Pressable>
    );
  }

  it('inside a host: opens the profile sheet for that player, no navigation', async () => {
    await render(withTheme(<ProfileSheetHost><Opener id="p-ben" /></ProfileSheetHost>));
    expect(screen.queryByTestId('profile-sheet-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('opener'));
    expect(await screen.findByTestId('profile-card')).toBeTruthy();
    expect(mockApi.fetchProfileCard).toHaveBeenCalledWith({ profileId: 'p-ben' });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('inside a host: Back on an unavailable player closes the sheet', async () => {
    mockApi.fetchProfileCard.mockResolvedValue({ card: null, error: { message: 'player_not_found' } });
    await render(withTheme(<ProfileSheetHost><Opener id="p-gone" /></ProfileSheetHost>));
    await fireEvent.press(screen.getByTestId('opener'));
    expect(await screen.findByText(playerUnavailable())).toBeTruthy();
    await fireEvent.press(screen.getByTestId('profile-sheet-done'));
    await waitFor(() => expect(screen.queryByTestId('profile-sheet-sheet')).toBeNull());
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('inside a host: View full profile navigates after the sheet has gone', async () => {
    await render(withTheme(<ProfileSheetHost><Opener id="p-ben" /></ProfileSheetHost>));
    await fireEvent.press(screen.getByTestId('opener'));
    await fireEvent.press(await screen.findByTestId('profile-sheet-full-profile'));
    await waitFor(() => expect(screen.queryByTestId('profile-sheet-sheet')).toBeNull());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p-ben' } });
  });

  it('without a host: pushes the player page', async () => {
    await render(withTheme(<Opener id="p-ben" />));
    await fireEvent.press(screen.getByTestId('opener'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/player-profile', params: { profileId: 'p-ben' } });
  });

  it('no id (a guest, a pickup side, a former player): does nothing', async () => {
    await render(withTheme(<ProfileSheetHost><Opener id={null} /></ProfileSheetHost>));
    await fireEvent.press(screen.getByTestId('opener'));
    expect(screen.queryByTestId('profile-sheet-sheet')).toBeNull();
    expect(mockApi.fetchProfileCard).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

// R8 (Futty Redesign 2, R8.jpeg used as image 22): one night hero with the
// circle in a green ring, the name, the facts as translucent pills and the
// friendship buttons as pills; "This season" as rings; "Teams" as pill rows.
// No Follow and no city: the sheet doesn't offer Follow today and the card
// has no city for players or teams.
describe('R8 look', () => {
  const LONG = 'Konstantinos Papadopoulos-Christodoulides the Third';
  const STATS = {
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
  };

  it('one night hero (radius 28): the circle in a green ring, the name, a pill per fact', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { favourite_player: 'Iniesta' }));
    await open();
    const hero = await screen.findByTestId('profile-card');
    expect(StyleSheet.flatten(hero.props.style)).toMatchObject({ backgroundColor: colors.night, borderRadius: radius.hero });
    expect(StyleSheet.flatten(screen.getByTestId('profile-card-ring').props.style)).toMatchObject({ borderColor: colors.green });
    const pills = screen.getAllByTestId(/^profile-card-fact-/).map((p) => p.props.accessibilityLabel as string);
    expect(pills).toEqual(['@ben', 'Forward', 'Strong foot, Left', 'Favourite player, Iniesta', 'Member since, March 2026']);
    for (const pill of screen.getAllByTestId(/^profile-card-fact-/)) {
      expect(StyleSheet.flatten(pill.props.style).backgroundColor).toBe(colors.onNightPill);
    }
    const level = screen.getByTestId('profile-card-level');
    expect(level.props.accessibilityLabel).toBe('Level 6.4');
    expect(StyleSheet.flatten(level.props.style).backgroundColor).toBe(colors.onNightPill);
    expect(StyleSheet.flatten(screen.getByText('Level 6.4').props.style).color).toBe(colors.green);
    // No Follow and no city (not offered on the sheet today; no city on the card).
    expect(screen.queryByRole('button', { name: /Follow/ })).toBeNull();
  });

  it('no level yet (or one the server keeps from this viewer): no Level pill', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { level: null }));
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryByTestId('profile-card-level')).toBeNull();
    expect(screen.queryByText(/^Level /)).toBeNull();
  });

  it('only the facts the card has', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(
      cardWith('none', { username: null, position: null, preferred_foot: null, member_since: null, level: null }),
    );
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryAllByTestId(/^profile-card-fact-/)).toHaveLength(0);
  });

  it.each([
    ['none', ['Add friend'], 'green'],
    ['requested', ['Requested'], 'surface'],
    ['incoming', ['Accept', 'Decline'], 'green'],
    ['friends', ['Friends', 'Message Ben'], 'surface'],
  ] as const)('%s: the buttons are pills in the hero, sized to their words', async (status, labels, mainFill) => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith(status, { request_id: 'r1' }));
    await open();
    await screen.findByTestId('profile-sheet-friend');
    for (const label of labels) {
      const style = StyleSheet.flatten(screen.getByRole('button', { name: label }).props.style);
      expect(style.borderRadius).toBe(radius.pill);
      expect(style.alignSelf).not.toBe('stretch');
    }
    const main = StyleSheet.flatten(screen.getByTestId('profile-sheet-friend').props.style);
    expect(main.backgroundColor).toBe(mainFill === 'green' ? colors.green : colors.surface);
    expect(within(screen.getByTestId('profile-card')).getByTestId('profile-sheet-friend')).toBeTruthy();
  });

  it.each(['self', 'unavailable'] as const)('%s: no friendship buttons in the hero', async (status) => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith(status));
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryByTestId('profile-sheet-friend')).toBeNull();
  });

  it('This season: rings only for the stats the app has (all of today’s), none when there are none', async () => {
    mockStats.mockReturnValue({ status: 'ready', stats: STATS, reload: jest.fn() });
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.getAllByTestId('stat-ring-circle')).toHaveLength(7);
    for (const label of ['Games 24', 'Goals 31', 'Assists 7', 'Avg rating 7.9']) expect(screen.getByLabelText(label)).toBeTruthy();
    mockStats.mockReturnValue({ status: 'ready', stats: null, reload: jest.fn() });
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryAllByTestId('stat-ring-circle')).toHaveLength(0);
    expect(screen.getByText('No confirmed matches this season yet')).toBeTruthy();
  });

  it('Teams: a pill row per team with a circle and a circle chevron; it opens the team after the sheet has gone', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(
      cardWith('none', { teams: [{ id: 't1', name: 'Kato United', city: null, can_follow: false }, { id: 't2', name: 'Lions', city: null, can_follow: false }], team_count: 4 }),
    );
    const { onClose, dismiss } = await open();
    expect(await screen.findByText('Teams')).toBeTruthy();
    const row = screen.getByTestId('profile-card-team-t2');
    expect(row.props.accessibilityLabel).toBe('Lions, open team');
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({ borderRadius: radius.pill, backgroundColor: colors.surface });
    expect(screen.getByTestId('profile-card-team-t2-chevron')).toBeTruthy();
    expect(screen.getByText('+2')).toBeTruthy();
    await fireEvent.press(row);
    expect(onClose).toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    await dismiss();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't2' } });
  });

  it('no teams: no Teams section', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { teams: [], team_count: 0 }));
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryByText('Teams')).toBeNull();
  });

  it.each(CASES)('%s, %s: the name, pills and teams wrap, never cut; the hero is night', async (scheme, _l, slider, phone) => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('friends', { full_name: LONG, teams: [{ id: 't1', name: LONG, city: null, can_follow: false }], team_count: 1 }));
    await show(<ProfileSheet visible who={{ username: 'ben' }} onClose={jest.fn()} />, scheme, slider, phone);
    await screen.findByTestId('profile-card');
    for (const t of ['@ben', 'Forward', 'Level 6.4']) expectNotCut(t);
    expectNotCut(LONG);
    expect(screen.getByTestId('profile-card-name').props.adjustsFontSizeToFit).toBeFalsy();
    expect(StyleSheet.flatten(screen.getByTestId('profile-card').props.style).backgroundColor).toBe(palette(scheme).night);
    // A button label stays on one line.
    expect(screen.getByRole('button', { name: 'Message Ben' })).toBeTruthy();
  });

  it.each(A11Y_CASES)('%s: the hero follows it, and a team still opens once the sheet has gone', async (name, settings) => {
    const onClose = jest.fn();
    const sheet = (visible: boolean) => <ProfileSheet visible={visible} who={{ username: 'ben' }} onClose={onClose} />;
    const utils = await showWith(sheet(true), settings);
    await screen.findByTestId('profile-card');
    for (const t of ['Ben Adult', '@ben', 'Kato United']) expectFontFollows(t, name);
    expectNotCut('Ben Adult');
    await fireEvent.press(screen.getByTestId('profile-card-team-t1'));
    expect(onClose).toHaveBeenCalled();
    const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
    await utils.rerender(<TestThemeProvider settings={settings}>{sheet(false)}</TestThemeProvider>);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't1' } }));
  });
});

// R8 core (Panos, 7 December 2026): the city and Follow, as the server says.
describe('R8 core: city and Follow', () => {
  const LONG = 'Konstantinos Papadopoulos-Christodoulides the Third';
  const TEAMS = [
    { id: 't1', name: 'Kato United', city: null, can_follow: true },
    { id: 't2', name: 'Lions', city: 'Nicosia', can_follow: true },
  ];

  afterEach(async () => {
    // Back to English once the sheet has gone, so nothing re-renders outside act.
    await screen.unmount();
    await i18n.changeLanguage('en');
  });

  it('the city is one fact pill, after @username', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { city: 'Limassol' }));
    await open();
    await screen.findByTestId('profile-card');
    const pill = screen.getByTestId('profile-card-fact-city');
    expect(pill.props.accessibilityLabel).toBe('Limassol');
    const keys = screen.getAllByTestId(/^profile-card-fact-/).map((n) => n.props.testID);
    expect(keys.indexOf('profile-card-fact-city')).toBe(keys.indexOf('profile-card-fact-username') + 1);
    expect(screen.queryByText(/·/)).toBeNull();
  });

  it('no city (unset, or an under-18 seen by someone else): no pill', async () => {
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryByTestId('profile-card-fact-city')).toBeNull();
  });

  it('Follow when the server allows it; a tap follows the player', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { can_follow: true }));
    await open();
    const follow = await screen.findByTestId('profile-sheet-follow');
    expect(within(follow).getByText('Follow')).toBeTruthy();
    expect(follow.props.accessibilityHint).toBe('Follow Ben Adult');
    // Inside the night hero, with the friendship buttons.
    expect(within(screen.getByTestId('profile-card')).getByTestId('profile-sheet-follow')).toBeTruthy();
    await fireEvent.press(follow);
    expect(mockFollows.toggle).toHaveBeenCalledWith('player', 'p-ben');
  });

  it('Following when I already follow them', async () => {
    mockFollows.keys = new Set(['player:p-ben']);
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('friends', { can_follow: true }));
    await open();
    const follow = await screen.findByTestId('profile-sheet-follow');
    expect(within(follow).getByText('Following')).toBeTruthy();
    expect(follow.props.accessibilityHint).toBe('Stop following Ben Adult');
  });

  it('can_follow false (my own card, an adult and an under-18): no Follow', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('self', { can_follow: false, teams: TEAMS.map((t) => ({ ...t, can_follow: false })) }));
    await open();
    await screen.findByTestId('profile-card');
    expect(screen.queryByTestId('profile-sheet-follow')).toBeNull();
    expect(screen.queryByText('Follow')).toBeNull();
    expect(screen.queryByTestId('profile-card-team-t2-follow')).toBeNull();
  });

  it('a refused follow: the existing line, on its light pill in the hero', async () => {
    mockFollows.toggle.mockResolvedValue({ error: { message: 'age_pair_refused' } });
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { can_follow: true }));
    await open();
    await fireEvent.press(await screen.findByTestId('profile-sheet-follow'));
    const line = await screen.findByTestId('profile-sheet-follow-error');
    expect(line.props.children).toBe("You can't follow this player.");
    expect(StyleSheet.flatten(line.props.style).backgroundColor).toBe(colors.dangerLight);
    mockFollows.toggle.mockResolvedValue({ error: { message: 'boom' } });
    await fireEvent.press(screen.getByTestId('profile-sheet-follow'));
    expect(await screen.findByText("Couldn't follow. Try again.")).toBeTruthy();
  });

  it('a team: its city as a grey pill, and Follow that follows the team without opening it', async () => {
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { teams: TEAMS, team_count: 2 }));
    const { onClose } = await open();
    const row = await screen.findByTestId('profile-card-team-t2');
    expect(row.props.accessibilityLabel).toBe('Lions, Nicosia, open team');
    expect(screen.getByTestId('profile-card-team-t1').props.accessibilityLabel).toBe('Kato United, open team');
    const pill = screen.getByTestId('profile-card-team-t2-city');
    expect(within(pill).getByText('Nicosia')).toBeTruthy();
    expect(StyleSheet.flatten(pill.props.style)).toMatchObject({ borderRadius: radius.pill, backgroundColor: colors.fill });
    expect(screen.queryByTestId('profile-card-team-t1-city')).toBeNull();
    await fireEvent.press(screen.getByTestId('profile-card-team-t2-follow'));
    expect(mockFollows.toggle).toHaveBeenCalledWith('team', 't2');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a team I follow reads Following', async () => {
    mockFollows.keys = new Set(['team:t2']);
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { teams: TEAMS, team_count: 2 }));
    await open();
    const follow = await screen.findByTestId('profile-card-team-t2-follow');
    expect(within(follow).getByText('Following')).toBeTruthy();
    expect(within(screen.getByTestId('profile-card-team-t1-follow')).getByText('Follow')).toBeTruthy();
  });

  it('in Greek: the team row says so', async () => {
    await i18n.changeLanguage('el');
    mockApi.fetchProfileCard.mockResolvedValue(cardWith('none', { teams: TEAMS, team_count: 2 }));
    await open();
    expect((await screen.findByTestId('profile-card-team-t2')).props.accessibilityLabel).toBe('Lions, Λευκωσία, άνοιγμα ομάδας');
    expect(screen.getByTestId('profile-card-team-t1').props.accessibilityLabel).toBe('Kato United, άνοιγμα ομάδας');
  });

  it.each(CASES)('%s, %s: city and names never cut; a team’s Follow moves under its name at large text', async (scheme, _l, slider, phone) => {
    mockApi.fetchProfileCard.mockResolvedValue(
      cardWith('none', {
        full_name: LONG,
        city: 'Agios Athanasios',
        can_follow: true,
        teams: [{ id: 't1', name: LONG, city: 'Paralimni', can_follow: true }],
        team_count: 1,
      }),
    );
    await show(<ProfileSheet visible who={{ username: 'ben' }} onClose={jest.fn()} />, scheme, slider, phone);
    await screen.findByTestId('profile-card');
    for (const t of ['Agios Athanasios', 'Paralimni', LONG]) expectNotCut(t);
    expect(screen.getByTestId('profile-sheet-follow')).toBeTruthy();
    const large = slider * phone >= 1.2;
    expect(!!screen.queryByTestId('profile-card-team-t1-follow-under')).toBe(large);
    expect(screen.getByTestId('profile-card-team-t1-follow')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('profile-card-team-t1-city').props.style).backgroundColor).toBe(palette(scheme).fill);
  });
});
