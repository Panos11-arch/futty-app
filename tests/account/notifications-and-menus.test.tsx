import './mocks';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert, type AlertButton, Modal, Share } from 'react-native';

import AccountMenuScreen from '@/app/account/index';
import PrivacySettingsScreen from '@/app/account/settings/privacy';
import SecuritySettingsScreen from '@/app/account/settings/security';
import NotificationsScreen, { groupByDay } from '@/app/notifications';
import { DocFAQ } from '@/components/doc-screen';
import HelpScreen from '@/app/account/help';
import { loadWithFile } from '@/components/ui/test-utils';

import { openedProfiles } from '../profile-sheet-mock';

loadWithFile(Modal);

let mockNotifications: Record<string, unknown>;
let mockProfile: Record<string, unknown>;
let mockInviteStatuses = new Map<string, string>();
const mockNotificationsReload = jest.fn();
const mockMarkRead = jest.fn();
const mockAccept = jest.fn();
const mockDecline = jest.fn();
const mockSetAppLock = jest.fn();
const mockUpdateProfile = jest.fn();
const mockSignOut = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/use-notifications', () => ({
  useNotifications: () => ({ ...mockNotifications, reload: mockNotificationsReload }),
}));
jest.mock('@/lib/notifications', () => ({
  ...jest.requireActual('@/lib/notifications'),
  markNotificationRead: (...args: unknown[]) => mockMarkRead(...args),
}));
jest.mock('@/lib/invites', () => ({
  acceptInvite: (...args: unknown[]) => mockAccept(...args),
  declineInvite: (...args: unknown[]) => mockDecline(...args),
  describeInviteError: (e: { message: string }) => e.message,
  inviteStatuses: () => Promise.resolve(mockInviteStatuses),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' }, signOut: mockSignOut }) }));
let mockUnread = 0;
jest.mock('@/lib/use-messages', () => ({ useUnreadMessages: () => mockUnread }));
jest.mock('@/lib/use-profile', () => ({
  useProfile: () => ({ ...mockProfile, reload: jest.fn() }),
  updateProfile: (...args: unknown[]) => mockUpdateProfile(...args),
}));
jest.mock('@/lib/app-lock', () => ({
  useAppLock: () => ({ supported: true, enabled: false, label: 'Face ID', setEnabled: mockSetAppLock }),
}));
jest.mock('@/lib/futty-ai', () => ({ FUTTY_AI_HREF: '/futty-ai' }));
let mockCard: unknown = { status: 'ready', card: { username: 'ann', show_qr: true } };
jest.mock('@/lib/player-card', () => ({ fetchMyPlayerCard: () => Promise.resolve(mockCard) }));
// S10A: the admin screen's row, for Futty admins only.
let mockAdmin = false;
jest.mock('@/lib/match/use-tournament', () => ({ useIsAppAdmin: () => ({ admin: mockAdmin, reload: jest.fn() }) }));

const note = (id: string, created_at: string, over: Record<string, unknown> = {}) => ({
  id,
  type: 'booking_cancelled',
  title: `Title ${id}`,
  body: `Body ${id}`,
  data: {},
  read_at: null,
  created_at,
  ...over,
});

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-11-17T10:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllMocks();
  mockInviteStatuses = new Map();
  mockMarkRead.mockResolvedValue({ error: null });
});

describe('groupByDay', () => {
  it('uses the Cyprus calendar day, whatever the phone’s zone', () => {
    // 22:30 UTC on the 16th is already 00:30 on the 17th in Cyprus.
    const now = new Date('2026-11-17T10:00:00Z');
    const groups = groupByDay(
      [note('a', '2026-11-16T22:30:00Z'), note('b', '2026-11-16T21:30:00Z'), note('c', '2026-11-10T09:00:00Z')],
      now
    );
    expect(groups.map((g) => [g.title, g.items.map((n) => n.id)])).toEqual([
      ['Today', ['a']],
      ['Earlier', ['b', 'c']],
    ]);
  });

  it('leaves out an empty group', () => {
    expect(groupByDay([note('c', '2026-11-10T09:00:00Z')], new Date('2026-11-17T10:00:00Z')).map((g) => g.title)).toEqual([
      'Earlier',
    ]);
  });
});

describe('Notifications', () => {
  it('loading', async () => {
    mockNotifications = { status: 'loading' };
    await render(<NotificationsScreen />);
    expect(screen.getByTestId('notifications-skeleton')).toBeTruthy();
  });

  it('error retries the same load', async () => {
    mockNotifications = { status: 'error', message: 'offline' };
    await render(<NotificationsScreen />);
    mockNotificationsReload.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockNotificationsReload).toHaveBeenCalledTimes(1);
  });

  it('empty', async () => {
    mockNotifications = { status: 'ready', notifications: [] };
    await render(<NotificationsScreen />);
    expect(screen.getByText(/Nothing yet/)).toBeTruthy();
  });

  it('rows with an unread dot, grouped Today / Earlier; a tap marks read and opens the same place', async () => {
    mockNotifications = {
      status: 'ready',
      notifications: [
        note('n1', '2026-11-17T09:00:00Z'),
        note('n2', '2026-11-12T09:00:00Z', { read_at: '2026-11-12T10:00:00Z' }),
      ],
    };
    const view = await render(<NotificationsScreen />);
    expect(view.toJSON()).toMatchSnapshot();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Earlier')).toBeTruthy();
    expect(screen.getAllByTestId('notification-unread-dot')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title n1. Body n1' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/my-bookings'));
    expect(mockMarkRead).toHaveBeenCalledWith('n1');
  });

  it.each(['venue_new_booking', 'venue_booking_cancelled', 'venue_short_game', 'venue_daily_summary'])(
    'a %s row opens the venue dashboard, not My Bookings',
    async (type) => {
      mockNotifications = {
        status: 'ready',
        notifications: [note('v1', '2026-11-17T09:00:00Z', { type, data: { venueId: 'venue-1', bookingId: 'b1' } })],
      };
      await render(<NotificationsScreen />);
      await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title v1. Body v1' }));
      await waitFor(() => expect(router.push).toHaveBeenCalledWith('/venue-dashboard'));
      expect(router.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/my-bookings' }));
      expect(router.push).not.toHaveBeenCalledWith('/my-bookings');
    }
  );

  // S22 (b): a like or a comment opens who did it (data.profileId, PR 299) in
  // the profile sheet. Without it (the server left it out) the row opens the
  // post as before; an id is never guessed.
  it.each(['post_liked', 'post_commented'])('a %s row with profileId opens that player in the sheet', async (type) => {
    mockNotifications = {
      status: 'ready',
      notifications: [note('l1', '2026-11-17T09:00:00Z', { type, data: { post_id: 'post1', profileId: 'p9' } })],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title l1. Body l1' }));
    await waitFor(() => expect(openedProfiles.at(-1)).toEqual({ profileId: 'p9' }));
    expect(mockMarkRead).toHaveBeenCalledWith('l1');
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each(['post_liked', 'post_commented'])('a %s row without profileId opens the post, as before', async (type) => {
    const before = openedProfiles.length;
    mockNotifications = {
      status: 'ready',
      notifications: [note('l2', '2026-11-17T09:00:00Z', { type, data: { post_id: 'post1' } })],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title l2. Body l2' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/post/[id]', params: { id: 'post1' } }));
    expect(openedProfiles.length).toBe(before);
  });

  it('content_hidden still opens the post even with a profileId', async () => {
    mockNotifications = {
      status: 'ready',
      notifications: [note('h1', '2026-11-17T09:00:00Z', { type: 'content_hidden', data: { post_id: 'post1', profileId: 'p9' } })],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title h1. Body h1' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/post/[id]', params: { id: 'post1' } }));
  });

  // S20: a friend request opens Friends; an accepted one opens the friend chat.
  it('a friend_request row opens Friends', async () => {
    mockNotifications = {
      status: 'ready',
      notifications: [note('f1', '2026-11-17T09:00:00Z', { type: 'friend_request', data: { profileId: 'p1', requestId: 'r1' } })],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title f1. Body f1' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/friends'));
    expect(mockMarkRead).toHaveBeenCalledWith('f1');
  });

  it('S20A: a team_captain row opens the team', async () => {
    mockNotifications = {
      status: 'ready',
      notifications: [note('c1', '2026-11-17T09:00:00Z', { type: 'team_captain', data: { teamId: 't1' } })],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title c1. Body c1' }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({ pathname: '/play', params: { segment: 'teams', teamId: 't1' } }),
    );
  });

  it("G5: a friend beat your score opens that game's leaderboard; a reminder opens Futty Games", async () => {
    mockNotifications = {
      status: 'ready',
      notifications: [
        note('g1', '2026-11-17T09:00:00Z', { type: 'futty_games', data: { kind: 'friend_beat', gameId: 'quiz', profileId: 'p1' } }),
        note('g2', '2026-11-17T08:00:00Z', { type: 'futty_games', data: { kind: 'ready' } }),
      ],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title g1. Body g1' }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({
        pathname: '/games/leaderboard',
        params: { game: 'quiz', period: 'day', scope: 'friends' },
      }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title g2. Body g2' }));
    await waitFor(() => expect(router.push).toHaveBeenLastCalledWith('/games'));
  });

  it('S20A: an invite the captain cancelled says so, with no buttons', async () => {
    mockInviteStatuses = new Map([['inv9', 'cancelled']]);
    mockNotifications = {
      status: 'ready',
      notifications: [note('n9', '2026-11-17T09:00:00Z', { type: 'team_invite', data: { inviteId: 'inv9', teamId: 't1' } })],
    };
    await render(<NotificationsScreen />);
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });

  it('a friend_accepted row opens the chat', async () => {
    mockNotifications = {
      status: 'ready',
      notifications: [note('f2', '2026-11-17T09:00:00Z', { type: 'friend_accepted', data: { profileId: 'p1', conversationId: 'c1' } })],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title f2. Body f2' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/messages/[id]', params: { id: 'c1' } }));
  });

  it.each(['venue_player_offered', 'venue_player_withdrawn'])('a %s row opens the booking', async (type) => {
    mockNotifications = {
      status: 'ready',
      notifications: [note('p1', '2026-11-17T09:00:00Z', { type, data: { venueId: 'venue-1', bookingId: 'b1', offerId: 'o1' } })],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title p1. Body p1' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } }));
  });

  it.each([
    ['opponent_matched', { bookingId: 'b1', offerId: 'o1' }, { pathname: '/opponent-offer', params: { offerId: 'o1' } }],
    ['opponent_pay_now', { bookingId: 'b1', offerId: 'o1', shareId: 's1' }, { pathname: '/opponent-offer', params: { offerId: 'o1' } }],
    ['opponent_none_left', { bookingId: 'b1' }, { pathname: '/find-opponent', params: { bookingId: 'b1' } }],
    ['opponent_search_resumed', { bookingId: 'b1' }, { pathname: '/find-opponent', params: { bookingId: 'b1' } }],
    ['opponent_search_stopped', { bookingId: 'b1', offerId: 'o1' }, { pathname: '/opponent-offer', params: { offerId: 'o1' } }],
  ])('S20C: a %s row opens its screen', async (type, data, href) => {
    mockNotifications = { status: 'ready', notifications: [note('s1', '2026-11-29T09:00:00Z', { type, data })] };
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title s1. Body s1' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(href));
  });

  it.each(['venue_player_accepted', 'venue_player_declined', 'venue_player_removed'])(
    'a %s row opens the venue dashboard',
    async (type) => {
      mockNotifications = {
        status: 'ready',
        notifications: [note('s1', '2026-11-17T09:00:00Z', { type, data: { venueId: 'venue-1', bookingId: 'b1', offerId: 'o1' } })],
      };
      await render(<NotificationsScreen />);
      await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title s1. Body s1' }));
      await waitFor(() => expect(router.push).toHaveBeenCalledWith('/venue-dashboard'));
    }
  );

  it('accepting a game invite answers it and goes on to pay, as before', async () => {
    mockAccept.mockResolvedValue({ error: null });
    mockInviteStatuses = new Map([['inv1', 'pending']]);
    mockNotifications = {
      status: 'ready',
      notifications: [note('n3', '2026-11-17T09:00:00Z', { type: 'booking_invite', data: { inviteId: 'inv1', bookingId: 'b9' } })],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Accept' }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b9' } })
    );
    expect(mockAccept).toHaveBeenCalledWith('inv1');
    expect(mockMarkRead).toHaveBeenCalledWith('n3');
  });

  // S20A (b), section 1 (Panos, 27 November): where cash is allowed, accepting
  // says how he pays.
  it.each([
    ['Pay in cash', 'cash'],
    ['Pay by card', 'card'],
  ])('cash allowed: %s accepts with %s, then goes on to pay', async (label, method) => {
    mockAccept.mockResolvedValue({ error: null });
    mockInviteStatuses = new Map([['inv1', 'pending']]);
    mockNotifications = {
      status: 'ready',
      notifications: [note('n3', '2026-11-17T09:00:00Z', { type: 'booking_invite', data: { inviteId: 'inv1', bookingId: 'b9', cashOk: true } })],
    };
    await render(<NotificationsScreen />);
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    await fireEvent.press(await screen.findByRole('button', { name: label }));
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b9' } })
    );
    expect(mockAccept).toHaveBeenCalledWith('inv1', method);
    expect(await screen.findByText('Accepted')).toBeTruthy();
  });

  // Follow-up to #249: the tapped way to pay shows the spinner while it
  // works, the other buttons can't be tapped, and a double tap sends one answer.
  it.each([
    ['Pay in cash', 'Pay by card', 'cash'],
    ['Pay by card', 'Pay in cash', 'card'],
  ])('cash allowed: %s spins while it works and answers once', async (label, other, method) => {
    let finish: (value: { error: null }) => void = () => {};
    mockAccept.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    mockInviteStatuses = new Map([['inv1', 'pending']]);
    mockNotifications = {
      status: 'ready',
      notifications: [note('n3', '2026-11-17T09:00:00Z', { type: 'booking_invite', data: { inviteId: 'inv1', bookingId: 'b9', cashOk: true } })],
    };
    await render(<NotificationsScreen />);
    const tapped = await screen.findByRole('button', { name: label });
    await act(async () => {
      fireEvent.press(tapped);
      fireEvent.press(tapped);
    });
    expect(mockAccept).toHaveBeenCalledTimes(1);
    expect(mockAccept).toHaveBeenCalledWith('inv1', method);
    expect(screen.getByRole('button', { name: label })).toHaveProp('accessibilityState', { disabled: true, busy: true });
    expect(screen.getByRole('button', { name: other })).toHaveProp('accessibilityState', { disabled: true, busy: false });
    expect(screen.getByRole('button', { name: 'Decline' })).toHaveProp('accessibilityState', { disabled: true, busy: false });
    await fireEvent.press(screen.getByRole('button', { name: label }));
    expect(mockAccept).toHaveBeenCalledTimes(1);
    await act(async () => finish({ error: null }));
    expect(await screen.findByText('Accepted')).toBeTruthy();
  });

  it.each([
    ['expired', 'Expired'],
    ['lapsed', 'Lapsed'],
  ])('S20A (b): a %s invite says so, with no buttons', async (status, words) => {
    mockInviteStatuses = new Map([['inv1', status]]);
    mockNotifications = {
      status: 'ready',
      notifications: [note('n3', '2026-11-17T09:00:00Z', { type: 'booking_invite', data: { inviteId: 'inv1', bookingId: 'b9' } })],
    };
    await render(<NotificationsScreen />);
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });
});

describe('Account menu (S2: the header menu opens it)', () => {
  it('lists the rows and each goes to its route', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'venue_owner', is_premium: false } };
    await render(<AccountMenuScreen />);
    for (const [testID, label, target] of [
      ['account-my-bookings', 'My bookings', '/my-bookings'],
      ['account-payments', 'Payments', '/account/payments'],
      ['account-messages', 'Messages', '/messages'],
      ['account-saved-searches', 'Saved searches', '/account/saved-searches'],
      ['account-premium', 'Go Premium', '/account/premium'],
      ['account-settings', 'Settings', '/account/settings'],
      ['account-help', 'Help', '/account/help'],
      ['account-venue-dashboard', 'Venue dashboard', '/venue-dashboard'],
      ['tab-play', 'Play', '/play'],
      // G1: Futty Games (also Home's last section).
      ['account-futty-games', 'Futty Games', '/games'],
      ['account-leaderboards', 'Leaderboards', '/match/leaderboards'],
      // S8: moved off the Profile tab (image 19).
      ['account-streak', 'Streak', '/account/activity/streak'],
      ['account-activity', 'Your activity', '/account/activity'],
      ['account-edit-profile', 'Edit profile', '/edit-profile'],
    ]) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
      await fireEvent.press(screen.getByTestId(testID));
      expect(router.push).toHaveBeenLastCalledWith(target);
    }
    // Teammates moved back to Profile (Panos, 26 November): not shown twice.
    expect(screen.queryByTestId('account-teammates')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Teammates' })).toBeNull();
    await fireEvent.press(screen.getByTestId('account-log-out'));
    expect(mockSignOut).toHaveBeenCalled();
  });

  it('shows the spec rows first, in the spec order', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'venue_owner', is_premium: false } };
    await render(<AccountMenuScreen />);
    const ids = screen.getAllByTestId(/^(account-(?!menu)|tab-play)/).map((n) => n.props.testID);
    expect(ids.slice(0, 8)).toEqual([
      'account-my-bookings',
      'account-payments',
      'account-messages',
      'account-saved-searches',
      'account-premium',
      'account-settings',
      'account-help',
      'account-venue-dashboard',
    ]);
  });

  it('shows Venue dashboard to venue staff only', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    await render(<AccountMenuScreen />);
    expect(screen.queryByTestId('account-venue-dashboard')).toBeNull();
    expect(screen.queryByText('Venue dashboard')).toBeNull();
  });

  it('S10A: Tournaments (the admin screen) for Futty admins only', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    mockAdmin = false;
    const view = await render(<AccountMenuScreen />);
    expect(screen.queryByTestId('account-tournaments-admin')).toBeNull();
    await act(async () => view.unmount());
    mockAdmin = true;
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-tournaments-admin'));
    expect(router.push).toHaveBeenLastCalledWith('/admin/tournaments');
    mockAdmin = false;
  });

  it('S7b: Moderation (the founders’ queue) for Futty admins only', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    mockAdmin = false;
    const view = await render(<AccountMenuScreen />);
    expect(screen.queryByTestId('account-moderation-admin')).toBeNull();
    expect(screen.queryByText('Moderation')).toBeNull();
    await act(async () => view.unmount());
    mockAdmin = true;
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-moderation-admin'));
    expect(router.push).toHaveBeenLastCalledWith('/admin/moderation');
    mockAdmin = false;
  });

  it('hides Venue dashboard while the profile loads', async () => {
    mockProfile = { status: 'loading' };
    await render(<AccountMenuScreen />);
    expect(screen.queryByTestId('account-venue-dashboard')).toBeNull();
  });

  // S13: Messages, third as in spec 15, with the unread count.
  it('Messages shows the unread count, and none at 0', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    mockUnread = 3;
    await render(<AccountMenuScreen />);
    expect(screen.getByRole('button', { name: 'Messages, 3 unread' })).toBeTruthy();
    expect(screen.getByTestId('account-messages-badge', { includeHiddenElements: true })).toBeTruthy();
    mockUnread = 0;
    await render(<AccountMenuScreen />);
    expect(screen.getByRole('button', { name: 'Messages' })).toBeTruthy();
    expect(screen.queryByTestId('account-messages-badge', { includeHiddenElements: true })).toBeNull();
  });

  it('says Manage Premium to a Premium player (from the server)', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: true } };
    await render(<AccountMenuScreen />);
    expect(screen.getByRole('button', { name: 'Manage Premium' })).toBeTruthy();
  });

  it('moved Terms, Privacy policy and How Futty works into Help', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player', is_premium: false } };
    await render(<AccountMenuScreen />);
    for (const label of ['Terms of use', 'Privacy policy', 'How Futty works']) expect(screen.queryByText(label)).toBeNull();
  });

  it('Share profile shares the same message', async () => {
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player' } };
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await render(<AccountMenuScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Share profile' }));
    expect(share).toHaveBeenCalledWith({ message: 'Play with me on Futty — find me as @ann.' });
  });

  // S8: the same rule as Profile's Share button. A minor's card (or one
  // without a username) has no QR, so there's no Share profile row either.
  it.each([
    ['the card hides its QR (an under-18)', { status: 'ready', card: { username: 'kid', show_qr: false } }],
    ['the card fails to load', { status: 'error' }],
  ])('no Share profile when %s', async (_, card) => {
    mockCard = card;
    mockProfile = { status: 'ready', profile: { username: 'kid', role: 'player' } };
    await render(<AccountMenuScreen />);
    await act(async () => {});
    expect(screen.queryByTestId('account-share-profile')).toBeNull();
    expect(screen.getByTestId('account-edit-profile')).toBeTruthy();
    mockCard = { status: 'ready', card: { username: 'ann', show_qr: true } };
  });
});

// S20A (c): Reset invite link (reset_invite_links): every old futty.app/i link stops working.
describe('Account menu: Reset invite link', () => {
  const mockedSupabase = jest.requireMock<{ supabase: { rpc?: unknown } }>('@/lib/supabase').supabase;
  const rpc = jest.fn();
  let alert: jest.SpyInstance;

  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ data: 2, error: null });
    mockedSupabase.rpc = rpc;
    mockProfile = { status: 'ready', profile: { username: 'ann', role: 'player' } };
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    alert.mockRestore();
    delete mockedSupabase.rpc;
  });

  function confirmButtons(): AlertButton[] {
    const [title, message, buttons] = alert.mock.calls[0];
    expect(title).toBe('Reset your invite link? Old links stop working.');
    expect(message).toBeUndefined();
    return buttons as AlertButton[];
  }

  it('asks one line, with Cancel and Reset', async () => {
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-reset-invite-link'));
    expect(screen.getByRole('button', { name: 'Reset invite link' })).toBeTruthy();
    expect(confirmButtons().map((b) => b.text)).toEqual(['Cancel', 'Reset']);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('Cancel changes nothing', async () => {
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-reset-invite-link'));
    const cancel = confirmButtons().find((b) => b.text === 'Cancel')!;
    expect(cancel.style).toBe('cancel');
    cancel.onPress?.();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('Reset calls the server, then says Invite link reset.', async () => {
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-reset-invite-link'));
    await act(async () => confirmButtons().find((b) => b.text === 'Reset')!.onPress?.());
    expect(rpc).toHaveBeenCalledWith('reset_invite_links');
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith('Invite link reset.'));
  });

  it('a failed reset says so in one line', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'network' } });
    await render(<AccountMenuScreen />);
    await fireEvent.press(screen.getByTestId('account-reset-invite-link'));
    await act(async () => confirmButtons().find((b) => b.text === 'Reset')!.onPress?.());
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith('Couldn’t reset your invite link. Try again.'));
  });
});

describe('Help (S2: Futty AI, How Futty works, Terms and Privacy live here)', () => {
  it.each([
    ['help-how-it-works', 'How Futty works', '/account/how-it-works'],
    ['help-terms', 'Terms of use', '/account/terms'],
    ['help-privacy', 'Privacy policy', '/account/privacy-policy'],
  ])('%s opens %s', async (testID, label, target) => {
    await render(<HelpScreen />);
    expect(screen.getByRole('button', { name: label })).toBeTruthy();
    await fireEvent.press(screen.getByTestId(testID));
    expect(router.push).toHaveBeenLastCalledWith(target);
  });

  it('tells you to book from Home, not the old Book tab', async () => {
    await render(<HelpScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'How do I book a pitch?' }));
    expect(screen.getByText(/Tap Book a pitch on Home/)).toBeTruthy();
    expect(screen.queryByText(/Book tab/)).toBeNull();
  });
});

describe('Privacy settings', () => {
  it('the switch saves the same field', async () => {
    mockUpdateProfile.mockResolvedValue({ error: null });
    mockProfile = { status: 'ready', profile: { id: 'me', show_phone_publicly: false } };
    await render(<PrivacySettingsScreen />);
    await fireEvent(screen.getByLabelText('Show my phone number'), 'valueChange', true);
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalledWith('me', { show_phone_publicly: true }));
  });
});

describe('Doc FAQ', () => {
  it('opens and closes its answer', async () => {
    await render(<DocFAQ question="How do I book a pitch?">Open the Book tab.</DocFAQ>);
    expect(screen.queryByText('Open the Book tab.')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'How do I book a pitch?' }));
    expect(screen.getByText('Open the Book tab.')).toBeTruthy();
  });
});

describe('Futty AI (S13A: opened from Help, on its own screens)', () => {
  it('Ask Futty AI opens my chats', async () => {
    await render(<HelpScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Ask Futty AI' }));
    expect(router.push).toHaveBeenLastCalledWith('/futty-ai');
  });

  it('there is no floating Futty AI button any more', async () => {
    await render(<HelpScreen />);
    expect(screen.queryByRole('button', { name: 'Open Futty AI' })).toBeNull();
  });
});

describe('Invites and security', () => {
  it('declining a team invite answers it and stays put', async () => {
    mockDecline.mockResolvedValue({ error: null });
    mockInviteStatuses = new Map([['inv2', 'pending']]);
    mockNotifications = {
      status: 'ready',
      notifications: [note('n4', '2026-11-17T09:00:00Z', { type: 'team_invite', data: { inviteId: 'inv2' } })],
    };
    await render(<NotificationsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('Declined')).toBeTruthy();
    expect(mockDecline).toHaveBeenCalledWith('inv2');
    expect(mockAccept).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('the app lock switch calls the same setter', async () => {
    mockSetAppLock.mockResolvedValue(undefined);
    await render(<SecuritySettingsScreen />);
    await fireEvent(screen.getByLabelText('Lock with Face ID'), 'valueChange', true);
    await waitFor(() => expect(mockSetAppLock).toHaveBeenCalledWith(true));
  });
});
