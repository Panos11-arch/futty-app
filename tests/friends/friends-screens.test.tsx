// S20: Community → Friends (app/friends.tsx), Scan (app/scan.tsx) and the
// futty.app/p/<username> link (app/p/[username].tsx): loading, empty, error
// and data states, every button and where it goes.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Linking, StyleSheet } from 'react-native';

import FriendsScreen, { friendSections } from '@/app/friends';
import PlayerLinkScreen from '@/app/p/[username]';
import ScanScreen, { CAMERA_DENIED, NOT_A_CARD } from '@/app/scan';
import { withTheme } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import type { FriendRow } from '@/lib/friends';

import { CASES, expectNotCut, palette, show } from '../r4c/scale';
import { A11Y_CASES, expectFontFollows, showWith } from '../r8/a11y';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View: RNView } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: RNView, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
const mockHaptic = { tap: jest.fn(), success: jest.fn(), error: jest.fn() };
jest.mock('@/lib/haptics', () => ({
  haptic: { tap: () => mockHaptic.tap(), success: () => mockHaptic.success(), error: () => mockHaptic.error() },
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams ?? {},
}));
const mockShareInvite = jest.fn();
jest.mock('@/lib/invite-links', () => ({
  ...jest.requireActual('@/lib/invite-links'),
  shareFuttyInvite: () => mockShareInvite(),
}));
let mockUser: { id: string } | null = { id: 'me' };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));

// The player sheet is tested on its own; here, what it was asked to show.
const mockSheet = jest.fn();
jest.mock('@/components/friends/profile-sheet', () => ({
  ProfileSheet: (props: { visible: boolean; who: unknown; onClose: () => void; onScanAgain?: () => void }) => {
    mockSheet(props);
    const { View: RNView, Text: RNText, Pressable } = jest.requireActual<typeof import('react-native')>('react-native');
    if (!props.visible) return null;
    return (
      <RNView testID="mock-sheet">
        <RNText>{JSON.stringify(props.who)}</RNText>
        <Pressable accessibilityRole="button" accessibilityLabel="Close sheet" onPress={props.onClose} />
        {props.onScanAgain ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Sheet scan again" onPress={props.onScanAgain} />
        ) : null}
      </RNView>
    );
  },
}));

type FriendsHook = ReturnType<typeof import('@/lib/use-friends').useFriends>;
let mockFriends: FriendsHook;
jest.mock('@/lib/use-friends', () => ({ useFriends: () => mockFriends }));
const mockOpenChat = jest.fn();
jest.mock('@/lib/messages', () => {
  const actual = jest.requireActual<typeof import('@/lib/messages')>('@/lib/messages');
  return { ...actual, openFriendConversation: (...a: unknown[]) => mockOpenChat(...a) };
});

// The camera: permission and a way to deliver a scan.
let mockPermission: { granted: boolean; status: string; canAskAgain: boolean } | null = null;
const mockRequest = jest.fn();
let mockScan: ((e: { data: string }) => void) | undefined;
jest.mock('expo-camera', () => ({
  useCameraPermissions: () => [mockPermission, mockRequest],
  CameraView: (props: { onBarcodeScanned?: (e: { data: string }) => void; children?: ReactNode }) => {
    mockScan = props.onBarcodeScanned;
    return null;
  },
}));

function row(over: Partial<FriendRow>): FriendRow {
  return {
    kind: 'friend',
    request_id: null,
    profile_id: 'p-ana',
    name: 'Ana Adult',
    first_name: 'Ana',
    avatar_style: null,
    avatar_kit_colour: null,
    avatar_number: null,
    avatar_illustration: null,
    level: 6.4,
    ...over,
  };
}
const cara = row({ kind: 'request', request_id: 'r1', profile_id: 'p-cara', name: 'Cara Third', first_name: 'Cara', level: null });
const ana = row({});

function hook(over: Partial<FriendsHook> = {}): FriendsHook {
  return {
    state: { status: 'ready', rows: [cara, ana] },
    refreshing: false,
    reload: jest.fn(async () => {}),
    refresh: jest.fn(async () => {}),
    accept: jest.fn(async () => ({ error: null, conversationId: 'c1' })),
    decline: jest.fn(async () => null),
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'me' };
  mockFriends = hook();
  mockPermission = { granted: true, status: 'granted', canAskAgain: true };
  mockScan = undefined;
  (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = {};
});

describe('friendSections', () => {
  it('requests first, then friends; empty sections hidden', () => {
    expect(friendSections([ana, cara]).map((s) => [s.title, s.data.length])).toEqual([
      ['Requests', 1],
      ['Friends', 1],
    ]);
    expect(friendSections([ana]).map((s) => s.title)).toEqual(['Friends']);
    expect(friendSections([])).toEqual([]);
  });
});

describe('Friends screen', () => {
  it('skeletons while loading', async () => {
    mockFriends = hook({ state: { status: 'loading' } });
    await render(withTheme(<FriendsScreen />));
    expect(screen.getByTestId('friends-skeleton')).toBeTruthy();
  });

  it('an error: one line and Try again', async () => {
    mockFriends = hook({ state: { status: 'error', message: "Friends couldn't load." } });
    await render(withTheme(<FriendsScreen />));
    expect(screen.getByText("Friends couldn't load.")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockFriends.reload).toHaveBeenCalled();
  });

  it('empty: one line and Scan a card', async () => {
    mockFriends = hook({ state: { status: 'ready', rows: [] } });
    await render(withTheme(<FriendsScreen />));
    expect(screen.getByText('No friends yet.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Scan a card' }));
    expect(router.push).toHaveBeenCalledWith('/scan');
    expect(screen.getByTestId('friends-scan')).toBeTruthy();
  });

  it('community polish: Invite friends beside Scan a card shares my invite link', async () => {
    mockFriends = hook({ state: { status: 'ready', rows: [] } });
    mockShareInvite.mockResolvedValueOnce({ error: null });
    await render(withTheme(<FriendsScreen />));
    await act(async () => {
      fireEvent.press(screen.getByTestId('friends-invite'));
    });
    expect(mockShareInvite).toHaveBeenCalledTimes(1);
    expect(mockHaptic.tap).toHaveBeenCalled();
    expect(screen.queryByText('Couldn’t make your invite link. Try again.')).toBeNull();
  });

  it('Invite friends: no link says so in one line', async () => {
    mockFriends = hook({ state: { status: 'ready', rows: [] } });
    mockShareInvite.mockResolvedValueOnce({ error: 'Couldn’t make your invite link. Try again.' });
    await render(withTheme(<FriendsScreen />));
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Invite friends' }));
    });
    expect(await screen.findByText('Couldn’t make your invite link. Try again.')).toBeTruthy();
  });

  it('requests first (Accept / Decline), then friends (Message)', async () => {
    await render(withTheme(<FriendsScreen />));
    expect(screen.getByTestId('friends-section-requests')).toBeTruthy();
    expect(screen.getByTestId('friends-section-friends')).toBeTruthy();
    expect(screen.getByTestId('friends-accept-p-cara')).toBeTruthy();
    expect(screen.getByTestId('friends-decline-p-cara')).toBeTruthy();
    expect(screen.getByTestId('friends-message-p-ana')).toBeTruthy();
    expect(screen.queryByTestId('friends-message-p-cara')).toBeNull();
    expect(screen.getByText('Level 6.4')).toBeTruthy();
  });

  it('R3: sections say how many; the level is a pill; Message is a labelled circle', async () => {
    await render(withTheme(<FriendsScreen />));
    expect(screen.getByText('Requests · 1')).toBeTruthy();
    expect(screen.getByText('Friends · 1')).toBeTruthy();
    expect(screen.getAllByTestId('status-pill')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Message Ana' }).props.testID).toBe('friends-message-p-ana');
  });

  it('R3: Message waits for the chat, then can be pressed again', async () => {
    let finish: (v: { conversationId: string; error: null }) => void = () => {};
    mockOpenChat.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await render(withTheme(<FriendsScreen />));
    await fireEvent.press(screen.getByTestId('friends-message-p-ana'));
    expect(screen.getByTestId('friends-message-p-ana').props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => finish({ conversationId: 'c1', error: null }));
    expect(screen.getByTestId('friends-message-p-ana').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it.each([
    ['p-ana', 'Ana Adult'],
    ['p-cara', 'Cara Third'],
  ])('R3: the avatar and the name of %s open their profile', async (id, name) => {
    await render(withTheme(<FriendsScreen />));
    const main = () => within(screen.getByTestId(`friends-open-${id}`));
    await fireEvent.press(main().getByText(name));
    expect(screen.getByText(JSON.stringify({ profileId: id }))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close sheet' }));
    await fireEvent.press(main().getByRole('image'));
    expect(screen.getByText(JSON.stringify({ profileId: id }))).toBeTruthy();
  });

  it('Accept, with a haptic', async () => {
    await render(withTheme(<FriendsScreen />));
    await fireEvent.press(screen.getByTestId('friends-accept-p-cara'));
    expect(mockFriends.accept).toHaveBeenCalledWith(cara);
    await waitFor(() => expect(mockHaptic.success).toHaveBeenCalled());
  });

  it('Accept refused: one line on the row', async () => {
    mockFriends = hook({ accept: jest.fn(async () => ({ error: "You can't add this player.", conversationId: null })) });
    await render(withTheme(<FriendsScreen />));
    await fireEvent.press(screen.getByTestId('friends-accept-p-cara'));
    expect(await screen.findByTestId('friends-problem-p-cara')).toBeTruthy();
    expect(screen.getByText("You can't add this player.")).toBeTruthy();
  });

  it('Decline', async () => {
    await render(withTheme(<FriendsScreen />));
    await fireEvent.press(screen.getByTestId('friends-decline-p-cara'));
    expect(mockFriends.decline).toHaveBeenCalledWith(cara);
  });

  it('Decline refused: one line on the row', async () => {
    mockFriends = hook({ decline: jest.fn(async () => 'This request is gone. Pull to refresh.') });
    await render(withTheme(<FriendsScreen />));
    await fireEvent.press(screen.getByTestId('friends-decline-p-cara'));
    expect(await screen.findByText('This request is gone. Pull to refresh.')).toBeTruthy();
  });

  it('Message opens the friend chat', async () => {
    mockOpenChat.mockResolvedValue({ conversationId: 'c1', error: null });
    await render(withTheme(<FriendsScreen />));
    await fireEvent.press(screen.getByTestId('friends-message-p-ana'));
    expect(mockOpenChat).toHaveBeenCalledWith('p-ana');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/messages/[id]', params: { id: 'c1' } }));
  });

  it('Message refused: one line on the row', async () => {
    mockOpenChat.mockResolvedValue({ conversationId: null, error: { message: 'not_friends' } });
    await render(withTheme(<FriendsScreen />));
    await fireEvent.press(screen.getByTestId('friends-message-p-ana'));
    expect(await screen.findByText('Add them as a friend to message them.')).toBeTruthy();
  });

  it('a row opens the player sheet; closing it hides it', async () => {
    await render(withTheme(<FriendsScreen />));
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Ana Adult, Level 6.4' }));
    expect(screen.getByTestId('mock-sheet')).toBeTruthy();
    expect(screen.getByText(JSON.stringify({ profileId: 'p-ana' }))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close sheet' }));
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
  });

  it('pull to refresh', async () => {
    await render(withTheme(<FriendsScreen />));
    const list = screen.getByTestId('friends-list');
    await act(async () => list.props.refreshControl.props.onRefresh());
    expect(mockFriends.refresh).toHaveBeenCalled();
  });
});

describe('Scan', () => {
  it('asks for the camera first', async () => {
    mockPermission = null;
    await render(withTheme(<ScanScreen />));
    await fireEvent.press(screen.getByRole('button', { name: 'Allow camera' }));
    expect(mockRequest).toHaveBeenCalled();
  });

  it('camera refused for good: one line and Open settings', async () => {
    mockPermission = { granted: false, status: 'denied', canAskAgain: false };
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await render(withTheme(<ScanScreen />));
    expect(screen.getByText(CAMERA_DENIED)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Open settings' }));
    expect(open).toHaveBeenCalled();
  });

  it("a Futty card opens the player's sheet", async () => {
    await render(withTheme(<ScanScreen />));
    expect(screen.getByTestId('scan-camera')).toBeTruthy();
    await act(async () => mockScan?.({ data: 'https://futty.app/p/ben_7' }));
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/p/[username]', params: { username: 'ben_7' } });
    expect(mockHaptic.tap).toHaveBeenCalled();
  });

  it('anything else: one line, then Scan again', async () => {
    await render(withTheme(<ScanScreen />));
    await act(async () => mockScan?.({ data: 'https://example.com' }));
    expect(screen.getByText(NOT_A_CARD)).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
    expect(mockScan).toBeUndefined(); // one scan at a time
    await fireEvent.press(screen.getByRole('button', { name: 'Scan again' }));
    expect(screen.queryByText(NOT_A_CARD)).toBeNull();
    expect(mockScan).toBeDefined();
  });

  it('Cancel goes back', async () => {
    await render(withTheme(<ScanScreen />));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(router.back).toHaveBeenCalled();
  });

  it('the refusal is one line of at most 10 words', () => {
    for (const line of [NOT_A_CARD, CAMERA_DENIED]) expect(line.split(' ').length).toBeLessThanOrEqual(10);
  });
});

describe('futty.app/p/<username>', () => {
  it('shows the player sheet for the username', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { username: 'ben_7' };
    await render(withTheme(<PlayerLinkScreen />));
    expect(screen.getByText(JSON.stringify({ username: 'ben_7' }))).toBeTruthy();
  });

  it('an odd username asks the server for nobody (not found)', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { username: 'a.b' };
    await render(withTheme(<PlayerLinkScreen />));
    expect(screen.getByText(JSON.stringify({ username: '' }))).toBeTruthy();
  });

  it('closing goes back, or Home when the link opened the app', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { username: 'ben_7' };
    await render(withTheme(<PlayerLinkScreen />));
    await fireEvent.press(screen.getByRole('button', { name: 'Close sheet' }));
    expect(router.back).toHaveBeenCalled();
    (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Close sheet' }));
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('Scan again from a not-found sheet', async () => {
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { username: 'ben_7' };
    await render(withTheme(<PlayerLinkScreen />));
    await fireEvent.press(screen.getByRole('button', { name: 'Sheet scan again' }));
    expect(router.replace).toHaveBeenCalledWith('/scan');
  });

  it('signed out: Sign in', async () => {
    mockUser = null;
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { username: 'ben_7' };
    await render(withTheme(<PlayerLinkScreen />));
    expect(screen.queryByTestId('mock-sheet')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(router.replace).toHaveBeenCalledWith('/sign-in');
  });
});


// R8 (Futty Redesign 2, look only): Scan's camera in an inset frame with
// the hero radius and its buttons as pills sized to their words; the
// signed-out link screen's Sign in as the one main pill. Words, testIDs and
// what each does are unchanged (above).
describe('R8 look: Scan and the player link', () => {
  const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

  it('Scan: the camera frame is inset with the hero radius; Scan again is a pill sized to its words', async () => {
    mockPermission = { granted: true, status: 'granted', canAskAgain: true };
    await render(withTheme(<ScanScreen />));
    expect(flat('scan-camera')).toMatchObject({ borderRadius: radius.hero, overflow: 'hidden' });
    await act(async () => mockScan?.({ data: 'https://example.com' }));
    const again = flat('scan-again');
    expect(again.borderRadius).toBe(radius.pill);
    expect(again.alignSelf).not.toBe('stretch');
  });

  it.each(['Allow camera', 'Open settings'])('Scan: %s is a pill sized to its words', async (label) => {
    mockPermission = label === 'Allow camera' ? null : { granted: false, status: 'denied', canAskAgain: false };
    await render(withTheme(<ScanScreen />));
    const style = StyleSheet.flatten(screen.getByRole('button', { name: label }).props.style);
    expect(style.borderRadius).toBe(radius.pill);
    expect(style.alignSelf).not.toBe('stretch');
  });

  it.each(CASES)('Scan, %s, %s: the refusal line is never cut', async (scheme, _l, slider, phone) => {
    mockPermission = { granted: false, status: 'denied', canAskAgain: false };
    await show(<ScanScreen />, scheme, slider, phone);
    expectNotCut(CAMERA_DENIED);
    expect(StyleSheet.flatten(screen.getByTestId('scan-screen').props.style).backgroundColor).toBe(palette(scheme).canvas);
  });

  it.each(A11Y_CASES)('Scan, %s: follows it and still scans again', async (name, settings) => {
    mockPermission = { granted: true, status: 'granted', canAskAgain: true };
    await showWith(<ScanScreen />, settings);
    await act(async () => mockScan?.({ data: 'https://example.com' }));
    expectFontFollows(NOT_A_CARD, name);
    expectNotCut(NOT_A_CARD);
    await fireEvent.press(screen.getByRole('button', { name: 'Scan again' }));
    expect(mockScan).toBeDefined();
  });

  it.each(CASES)('signed out, %s, %s: Sign in is the one main 52 pt pill; the line never cut', async (scheme, _l, slider, phone) => {
    mockUser = null;
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { username: 'ben_7' };
    await show(<PlayerLinkScreen />, scheme, slider, phone);
    const signIn = StyleSheet.flatten(screen.getByRole('button', { name: 'Sign in' }).props.style);
    expect(signIn).toMatchObject({ minHeight: 52, borderRadius: radius.pill });
    expectNotCut('Sign in to see this player.');
    mockUser = { id: 'me' };
  });

  it.each(A11Y_CASES)('signed out, %s: follows it', async (name, settings) => {
    mockUser = null;
    (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = { username: 'ben_7' };
    await showWith(<PlayerLinkScreen />, settings);
    expectFontFollows('Sign in to see this player.', name);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(router.replace).toHaveBeenCalledWith('/sign-in');
    mockUser = { id: 'me' };
  });
});
