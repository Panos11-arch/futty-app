// The notifications inbox (app/notifications.tsx), SofaScore-style: Cyprus-day
// groups as rounded cards, each row a round disc, a bold unread title with a
// dot, a two-line body and a short time; invites keep their buttons and a tap
// still opens the same place.
import '../account/mocks';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Modal, RefreshControl } from 'react-native';

import NotificationsScreen from '@/app/notifications';
import { flatStyle, loadWithFile, withTheme } from '@/components/ui/test-utils';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { darkPalette, lightPalette, radius, type } from '@/constants/futty-theme';

import { openedProfiles } from '../profile-sheet-mock';

loadWithFile(Modal, Image);

let mockNotifications: Record<string, unknown>;
let mockInviteStatuses = new Map<string, string>();
let mockDiscs: { players: Record<string, unknown>; teams: Record<string, unknown>; loading: boolean };
const mockNotificationsReload = jest.fn();
const mockMarkRead = jest.fn();
const mockAccept = jest.fn();
const mockDecline = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/use-notifications', () => ({
  useNotifications: () => ({ ...mockNotifications, reload: mockNotificationsReload }),
}));
jest.mock('@/lib/use-notification-discs', () => ({ useNotificationDiscs: () => mockDiscs }));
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
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'loading', reload: jest.fn() }) }));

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

const ready = (...notifications: ReturnType<typeof note>[]) => {
  mockNotifications = { status: 'ready', notifications };
};

/** WCAG contrast of two #RRGGBB colours. */
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// 12:00 in Cyprus on Monday 30 November 2026.
beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-11-30T10:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] });
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllMocks();
  mockInviteStatuses = new Map();
  mockDiscs = { players: {}, teams: {}, loading: false };
  mockMarkRead.mockResolvedValue({ error: null });
});

describe('states', () => {
  it('loading shows skeleton rows', async () => {
    mockNotifications = { status: 'loading' };
    await render(<NotificationsScreen />);
    expect(screen.getByTestId('notifications-skeleton')).toBeTruthy();
    expect(screen.getAllByTestId('notifications-skeleton-disc').length).toBeGreaterThan(0);
  });

  it('error is one line with Try again, which loads again', async () => {
    mockNotifications = { status: 'error', message: 'offline' };
    await render(<NotificationsScreen />);
    expect(screen.getByText('Couldn’t load notifications.')).toBeTruthy();
    expect(screen.queryByText(/offline/)).toBeNull();
    mockNotificationsReload.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockNotificationsReload).toHaveBeenCalledTimes(1);
  });

  it('empty is one line and one button, to the notification settings', async () => {
    ready();
    await render(<NotificationsScreen />);
    expect(screen.getByText('No notifications yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Open settings' }));
    expect(router.push).toHaveBeenCalledWith('/account/settings/notifications');
  });

  it('is a virtualised list that reloads on pull to refresh', async () => {
    ready(note('n1', '2026-11-30T09:00:00Z'));
    await render(<NotificationsScreen />);
    const list = screen.getByTestId('notifications-list');
    expect(list.props.refreshControl.type).toBe(RefreshControl);
    mockNotificationsReload.mockClear();
    await act(async () => list.props.refreshControl.props.onRefresh());
    expect(mockNotificationsReload).toHaveBeenCalledTimes(1);
  });
});

describe('layout', () => {
  it('groups by Cyprus day: Today, Last 7 days, Last 30 days, Earlier; empty ones hidden', async () => {
    ready(
      note('t', '2026-11-29T22:00:00Z'), // 00:00 today in Cyprus
      note('w', '2026-11-29T21:59:00Z'), // 23:59 yesterday
      note('e', '2026-10-01T09:00:00Z')
    );
    await render(<NotificationsScreen />);
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Last 7 days')).toBeTruthy();
    expect(screen.queryByText('Last 30 days')).toBeNull();
    expect(screen.getByText('Earlier')).toBeTruthy();
    expect(screen.getByTestId('notifications-section-today')).toBeTruthy();
    expect(screen.getByTestId('notifications-section-last-7-days')).toBeTruthy();
    expect(screen.getByTestId('notifications-section-earlier')).toBeTruthy();
  });

  it('rows in a group share one rounded card, split by a divider', async () => {
    ready(note('a', '2026-11-30T09:00:00Z'), note('b', '2026-11-30T08:00:00Z'), note('c', '2026-11-30T07:00:00Z'));
    await render(<NotificationsScreen />);
    const [first, middle, last] = ['a', 'b', 'c'].map((id) => flatStyle(screen.getByTestId(`notifications-row-${id}`)));
    expect(first).toMatchObject({ borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card });
    expect(first.borderBottomLeftRadius).toBeUndefined();
    expect(middle.borderTopLeftRadius).toBeUndefined();
    expect(last).toMatchObject({ borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card });
    expect(screen.getAllByTestId('notifications-divider')).toHaveLength(2);
  });

  it('a row: one-line title, two-line body, and a short time in the accent', async () => {
    ready(note('n1', '2026-11-30T09:52:00Z'));
    await render(<NotificationsScreen />);
    expect(screen.getByText('Title n1').props.numberOfLines).toBe(1);
    expect(screen.getByText('Body n1').props.numberOfLines).toBe(2);
    const time = screen.getByText('8m');
    expect(flatStyle(time).color).toBe(lightPalette.info);
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('the time label passes contrast on the card in %s mode, and is never green', async (appearance, palette) => {
    ready(note('n1', '2026-11-30T05:00:00Z'));
    await render(withTheme(<NotificationsScreen />, { appearance }));
    const colour = flatStyle(screen.getByText('5h')).color as string;
    expect(colour).toBe(palette.info);
    expect(colour).not.toBe(palette.green);
    expect(contrast(colour, palette.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('unread: bold title and a dot on the right; read: neither', async () => {
    ready(note('u', '2026-11-30T09:00:00Z'), note('r', '2026-11-30T08:00:00Z', { read_at: '2026-11-30T08:30:00Z' }));
    await render(<NotificationsScreen />);
    expect(flatStyle(screen.getByText('Title u')).fontFamily).toBe(type.headline.fontFamily);
    expect(flatStyle(screen.getByText('Title r')).fontFamily).toBe(type.body.fontFamily);
    expect(type.headline.fontFamily).not.toBe(type.body.fontFamily);
    expect(screen.getAllByTestId('notification-unread-dot')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Unread. Title u. Body u' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Title r. Body r' })).toBeTruthy();
  });
});

describe('the round disc', () => {
  it('a player’s notice shows their avatar; tapping it opens their profile', async () => {
    mockDiscs = { players: { p1: { name: 'Ann Lee', kit: null } }, teams: {}, loading: false };
    ready(note('f1', '2026-11-30T09:00:00Z', { type: 'friend_request', data: { profileId: 'p1', requestId: 'r1' } }));
    await render(<NotificationsScreen />);
    expect(screen.getByTestId('notifications-disc-player-f1')).toBeTruthy();
    expect(screen.getByText('AL')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Open Ann Lee' }));
    await waitFor(() => expect(openedProfiles.at(-1)).toEqual({ profileId: 'p1' }));
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a team’s notice shows its badge; tapping it opens the team page', async () => {
    mockDiscs = { players: {}, teams: { t1: { name: 'Kamares FC', kitColour: 'kitBlue' } }, loading: false };
    ready(note('c1', '2026-11-30T09:00:00Z', { type: 'team_captain', data: { teamId: 't1' } }));
    await render(<NotificationsScreen />);
    expect(screen.getByTestId('notifications-disc-team-c1')).toBeTruthy();
    expect(screen.getByTestId('team-badge')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Open Kamares FC' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't1' } });
  });

  it.each([
    ['motm_vote_open', { matchId: 'm1' }],
    ['team_of_the_week', { weekStart: '2026-11-23' }],
    ['booking_cancelled', {}],
    ['futty_games', { kind: 'friend_beat', gameId: 'quiz', profileId: 'p1' }],
  ])('%s shows the Futty logo in a round green disc (the rows that were blank)', async (kind, data) => {
    ready(note('x', '2026-11-30T09:00:00Z', { type: kind, data }));
    await render(<NotificationsScreen />);
    const disc = screen.getByTestId('notifications-disc-futty-x');
    expect(flatStyle(disc)).toMatchObject({ backgroundColor: lightPalette.green, borderRadius: radius.pill, width: MIN_TOUCH, height: MIN_TOUCH });
    expect(screen.getByTestId('futty-logo-basic')).toBeTruthy();
  });

  it('a player or team not found shows the Futty logo, never a blank circle', async () => {
    ready(
      note('f1', '2026-11-30T09:00:00Z', { type: 'friend_request', data: { profileId: 'gone' } }),
      note('c1', '2026-11-30T08:00:00Z', { type: 'team_captain', data: { teamId: 'gone' } })
    );
    await render(<NotificationsScreen />);
    expect(screen.getByTestId('notifications-disc-futty-f1')).toBeTruthy();
    expect(screen.getByTestId('notifications-disc-futty-c1')).toBeTruthy();
  });

  it('while players and teams load, their discs hold the same 44pt place', async () => {
    mockDiscs = { players: {}, teams: {}, loading: true };
    ready(note('f1', '2026-11-30T09:00:00Z', { type: 'friend_request', data: { profileId: 'p1' } }));
    await render(<NotificationsScreen />);
    expect(flatStyle(screen.getByTestId('notifications-disc-loading-f1'))).toMatchObject({ width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: radius.pill });
  });
});

describe('a tap still opens the same place', () => {
  it('marks read and opens My Bookings for a cancelled booking', async () => {
    ready(note('n1', '2026-11-30T09:00:00Z'));
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title n1. Body n1' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/my-bookings'));
    expect(mockMarkRead).toHaveBeenCalledWith('n1');
  });

  it('a read row is not marked again', async () => {
    ready(note('n1', '2026-11-30T09:00:00Z', { read_at: '2026-11-30T09:30:00Z' }));
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByTestId('notifications-row-open-n1'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/my-bookings'));
    expect(mockMarkRead).not.toHaveBeenCalled();
  });

  it('a freed slot opens Book', async () => {
    ready(note('s1', '2026-11-30T09:00:00Z', { type: 'booking_slot', data: { venueId: 'v1', day: '2026-11-30' } }));
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByTestId('notifications-row-open-s1'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/book'));
  });

  it.each(['venue_new_booking', 'venue_booking_cancelled', 'venue_short_game', 'venue_daily_summary', 'venue_player_accepted'])(
    'a %s row opens the venue dashboard, not My Bookings',
    async (kind) => {
      ready(note('v1', '2026-11-30T09:00:00Z', { type: kind, data: { venueId: 'venue-1', bookingId: 'b1' } }));
      await render(<NotificationsScreen />);
      await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title v1. Body v1' }));
      await waitFor(() => expect(router.push).toHaveBeenCalledWith('/venue-dashboard'));
      expect(router.push).not.toHaveBeenCalledWith('/my-bookings');
    }
  );

  // S22 (b): a like or a comment opens who did it in the profile sheet; without
  // data.profileId the row opens the post. An id is never guessed.
  it.each(['post_liked', 'post_commented'])('a %s row with profileId opens that player in the sheet', async (kind) => {
    ready(note('l1', '2026-11-30T09:00:00Z', { type: kind, data: { post_id: 'post1', profileId: 'p9' } }));
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title l1. Body l1' }));
    await waitFor(() => expect(openedProfiles.at(-1)).toEqual({ profileId: 'p9' }));
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each(['post_liked', 'post_commented'])('a %s row without profileId opens the post', async (kind) => {
    const before = openedProfiles.length;
    ready(note('l2', '2026-11-30T09:00:00Z', { type: kind, data: { post_id: 'post1' } }));
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title l2. Body l2' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/post/[id]', params: { id: 'post1' } }));
    expect(openedProfiles.length).toBe(before);
  });

  // Panos, 1 December: a friend's invite to a post opens the post, even with
  // the inviter's profileId (it's for the disc).
  it('a post_invite row opens the post, with the inviter only on its disc', async () => {
    const before = openedProfiles.length;
    ready(note('i1', '2026-11-30T09:00:00Z', { type: 'post_invite', data: { post_id: 'post1', profileId: 'p9' } }));
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title i1. Body i1' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/post/[id]', params: { id: 'post1' } }));
    expect(openedProfiles.length).toBe(before);
  });

  it('content_hidden opens the post even with a profileId', async () => {
    ready(note('h1', '2026-11-30T09:00:00Z', { type: 'content_hidden', data: { post_id: 'post1', profileId: 'p9' } }));
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Unread. Title h1. Body h1' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/post/[id]', params: { id: 'post1' } }));
  });

  it.each([
    ['friend_request', { profileId: 'p1', requestId: 'r1' }, '/friends'],
    ['friend_accepted', { profileId: 'p1', conversationId: 'c1' }, { pathname: '/messages/[id]', params: { id: 'c1' } }],
    ['team_captain', { teamId: 't1' }, { pathname: '/play', params: { segment: 'teams', teamId: 't1' } }],
    ['futty_games', { kind: 'ready' }, '/games'],
    [
      'futty_games',
      { kind: 'friend_beat', gameId: 'quiz', profileId: 'p1' },
      { pathname: '/games/leaderboard', params: { game: 'quiz', period: 'day', scope: 'friends' } },
    ],
    ['venue_player_offered', { bookingId: 'b1', offerId: 'o1' }, { pathname: '/booking/[id]', params: { id: 'b1' } }],
    ['opponent_matched', { bookingId: 'b1', offerId: 'o1' }, { pathname: '/opponent-offer', params: { offerId: 'o1' } }],
    ['opponent_none_left', { bookingId: 'b1' }, { pathname: '/find-opponent', params: { bookingId: 'b1' } }],
    ['opponent_search_stopped', { bookingId: 'b1', offerId: 'o1' }, { pathname: '/opponent-offer', params: { offerId: 'o1' } }],
    ['fixture_message', { fixtureId: 'fx1' }, { pathname: '/fixture-chat', params: { fixtureId: 'fx1' } }],
    ['fixture_agreed', { fixtureId: 'fx1' }, { pathname: '/fixture-confirmed', params: { kind: 'league', id: 'fx1' } }],
    ['match_payment_due', { bookingId: 'b1' }, { pathname: '/booking-payment', params: { bookingId: 'b1' } }],
  ])('a %s row opens its screen', async (kind, data, href) => {
    ready(note('s1', '2026-11-30T09:00:00Z', { type: kind, data }));
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByTestId('notifications-row-open-s1'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(href));
  });
});

describe('invite buttons stay as they are', () => {
  const invite = (data: Record<string, unknown> = {}) =>
    ready(note('n3', '2026-11-30T09:00:00Z', { type: 'booking_invite', data: { inviteId: 'inv1', bookingId: 'b9', ...data } }));

  it('Accept answers, marks read and goes on to pay', async () => {
    mockAccept.mockResolvedValue({ error: null });
    mockInviteStatuses = new Map([['inv1', 'pending']]);
    invite();
    await render(<NotificationsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b9' } }));
    expect(mockAccept).toHaveBeenCalledWith('inv1');
    expect(mockMarkRead).toHaveBeenCalledWith('n3');
    expect(await screen.findByText('Accepted')).toBeTruthy();
  });

  it('Decline answers and says so', async () => {
    mockDecline.mockResolvedValue({ error: null });
    mockInviteStatuses = new Map([['inv1', 'pending']]);
    invite();
    await render(<NotificationsScreen />);
    await fireEvent.press(await screen.findByTestId('notifications-invite-decline-n3'));
    expect(mockDecline).toHaveBeenCalledWith('inv1');
    expect(await screen.findByText('Declined')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('declining a team invite answers it and stays put', async () => {
    mockDecline.mockResolvedValue({ error: null });
    mockInviteStatuses = new Map([['inv2', 'pending']]);
    ready(note('n4', '2026-11-30T09:00:00Z', { type: 'team_invite', data: { inviteId: 'inv2', teamId: 't1' } }));
    await render(<NotificationsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('Declined')).toBeTruthy();
    expect(mockDecline).toHaveBeenCalledWith('inv2');
    expect(mockAccept).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a failed answer shows the error and keeps the buttons', async () => {
    mockAccept.mockResolvedValue({ error: { message: 'The game is full.' } });
    mockInviteStatuses = new Map([['inv1', 'pending']]);
    invite();
    await render(<NotificationsScreen />);
    await fireEvent.press(await screen.findByTestId('notifications-invite-accept-n3'));
    expect(await screen.findByText('The game is full.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
  });

  it.each([
    ['Pay in cash', 'cash'],
    ['Pay by card', 'card'],
  ])('cash allowed: %s accepts with %s, then goes on to pay', async (label, method) => {
    mockAccept.mockResolvedValue({ error: null });
    mockInviteStatuses = new Map([['inv1', 'pending']]);
    invite({ cashOk: true });
    await render(<NotificationsScreen />);
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    await fireEvent.press(await screen.findByRole('button', { name: label }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b9' } }));
    expect(mockAccept).toHaveBeenCalledWith('inv1', method);
  });

  it('a double tap sends one answer, with the other buttons disabled meanwhile', async () => {
    let finish: (value: { error: null }) => void = () => {};
    mockAccept.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    mockInviteStatuses = new Map([['inv1', 'pending']]);
    invite({ cashOk: true });
    await render(<NotificationsScreen />);
    const tapped = await screen.findByRole('button', { name: 'Pay in cash' });
    await act(async () => {
      fireEvent.press(tapped);
      fireEvent.press(tapped);
    });
    expect(mockAccept).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Pay by card' })).toHaveProp('accessibilityState', { disabled: true, busy: false });
    expect(screen.getByRole('button', { name: 'Decline' })).toHaveProp('accessibilityState', { disabled: true, busy: false });
    await act(async () => finish({ error: null }));
    expect(await screen.findByText('Accepted')).toBeTruthy();
  });

  it.each([
    ['cancelled', 'Cancelled'],
    ['expired', 'Expired'],
    ['lapsed', 'Lapsed'],
  ])('a %s invite says so, with no buttons', async (status, words) => {
    mockInviteStatuses = new Map([['inv1', status]]);
    invite();
    await render(<NotificationsScreen />);
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });
});
