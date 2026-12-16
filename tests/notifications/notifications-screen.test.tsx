// The notifications inbox (app/notifications.tsx): Cyprus-day sections, one
// card per row with a round disc, title, body, time and unread dot; invites
// keep their buttons and a tap still opens the same place. R3: 2 or more of
// one type in a section are one card that opens in place.
import '../account/mocks';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Modal, RefreshControl } from 'react-native';

import NotificationsScreen from '@/app/notifications';
import { flatStyle, loadWithFile, withTheme } from '@/components/ui/test-utils';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { darkPalette, lightPalette, radius, type } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';

import { openedProfiles } from '../profile-sheet-mock';

loadWithFile(Modal, Image);

let mockNotifications: Record<string, unknown>;
let mockInviteStatuses = new Map<string, string>();
let mockDiscs: { players: Record<string, unknown>; teams: Record<string, unknown>; loading: boolean };
const mockNotificationsReload = jest.fn();
const mockMarkRead = jest.fn();
const mockMarkAll = jest.fn();
const mockAccept = jest.fn();
const mockDecline = jest.fn();

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// The push ask has its own tests (tests/notifications/push-ask.test.tsx).
jest.mock('@/components/notifications/push-ask', () => ({ PushAsk: () => null }));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/use-notifications', () => ({
  useNotifications: () => ({ ...mockNotifications, reload: mockNotificationsReload }),
}));
jest.mock('@/lib/use-notification-discs', () => ({ useNotificationDiscs: () => mockDiscs }));
jest.mock('@/lib/notifications', () => ({
  ...jest.requireActual('@/lib/notifications'),
  markNotificationRead: (...args: unknown[]) => mockMarkRead(...args),
  markAllNotificationsRead: (...args: unknown[]) => mockMarkAll(...args),
}));
jest.mock('@/lib/invites', () => ({
  acceptInvite: (...args: unknown[]) => mockAccept(...args),
  declineInvite: (...args: unknown[]) => mockDecline(...args),
  describeInviteError: (e: { message: string }) => e.message,
  // I1: Notifications answers through the same call as the invite pop-up.
  answerInvite: async (id: string, choice: 'accept' | 'decline', method?: 'card' | 'cash') => {
    const { error } = choice === 'decline' ? await mockDecline(id) : method ? await mockAccept(id, method) : await mockAccept(id);
    return { error: error ? (error as { message: string }).message : null };
  },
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
  mockMarkAll.mockResolvedValue({ error: null });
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

  it('Today is the filled pill, the others outlined', async () => {
    ready(note('t', '2026-11-30T09:00:00Z'), note('w', '2026-11-28T09:00:00Z'));
    await render(<NotificationsScreen />);
    expect(flatStyle(screen.getByText('Today')).color).toBe(lightPalette.onSelected);
    expect(flatStyle(screen.getByText('Last 7 days')).color).toBe(lightPalette.muted);
    expect(screen.getAllByRole('header')).toHaveLength(2);
  });

  it('each row is its own rounded card', async () => {
    ready(note('a', '2026-11-30T09:00:00Z'), note('b', '2026-11-30T08:00:00Z', { type: 'booking_slot' }));
    await render(<NotificationsScreen />);
    for (const id of ['a', 'b']) {
      expect(flatStyle(screen.getByTestId(`notifications-row-${id}`))).toMatchObject({
        borderRadius: radius.card,
        backgroundColor: lightPalette.surface,
      });
    }
  });

  it('a row: one-line title, two-line body, and a short time', async () => {
    ready(note('n1', '2026-11-30T09:52:00Z'));
    await render(<NotificationsScreen />);
    expect(screen.getByText('Title n1').props.numberOfLines).toBe(1);
    expect(screen.getByText('Body n1').props.numberOfLines).toBe(2);
    const time = screen.getByText('8m');
    expect(flatStyle(time).color).toBe(lightPalette.muted);
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('the time label passes contrast on the card in %s mode, and is never green', async (appearance, palette) => {
    ready(note('n1', '2026-11-30T05:00:00Z'));
    await render(withTheme(<NotificationsScreen />, { appearance }));
    const colour = flatStyle(screen.getByText('5h')).color as string;
    expect(colour).toBe(palette.muted);
    expect(colour).not.toBe(palette.green);
    expect(contrast(colour, palette.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('unread: bold title and a dot on the right; read: neither', async () => {
    ready(note('u', '2026-11-30T09:00:00Z'), note('r', '2026-11-30T08:00:00Z', { type: 'booking_slot', read_at: '2026-11-30T08:30:00Z' }));
    await render(<NotificationsScreen />);
    expect(flatStyle(screen.getByText('Title u')).fontFamily).toBe(type.headline.fontFamily);
    expect(flatStyle(screen.getByText('Title r')).fontFamily).toBe(type.body.fontFamily);
    expect(type.headline.fontFamily).not.toBe(type.body.fontFamily);
    expect(screen.getAllByTestId('notification-unread-dot')).toHaveLength(1);
    expect(flatStyle(screen.getByTestId('notification-unread-dot')).backgroundColor).toBe(lightPalette.positive);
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
    ['motm_vote_open', { matchId: 'm1' }, 'warningLight'],
    ['team_of_the_week', { weekStart: '2026-11-23' }, 'warningLight'],
    ['booking_cancelled', {}, 'fill'],
    ['futty_games', { kind: 'friend_beat', gameId: 'quiz', profileId: 'p1' }, 'greenSoft'],
    ['top_up_charged', { bookingId: 'b1' }, 'dangerLight'],
  ] as const)('%s shows its type icon in a tinted circle', async (kind, data, fill) => {
    ready(note('x', '2026-11-30T09:00:00Z', { type: kind, data }));
    await render(<NotificationsScreen />);
    const disc = screen.getByTestId('notifications-disc-futty-x');
    expect(flatStyle(disc)).toMatchObject({
      backgroundColor: lightPalette[fill],
      borderRadius: radius.pill,
      width: MIN_TOUCH,
      height: MIN_TOUCH,
    });
    expect(screen.queryByTestId('futty-logo-basic')).toBeNull();
  });

  it('a player or team not found shows its type icon, never a blank circle', async () => {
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
    // Spec 13 moving bookings: a moved booking opens the booking (which moves a
    // calendar event the player added); the difference opens the pay screen.
    ['booking_moved', { bookingId: 'b1', moveId: 'm1' }, { pathname: '/booking/[id]', params: { id: 'b1' } }],
    ['booking_move_pay_difference', { bookingId: 'b1' }, { pathname: '/booking-payment', params: { bookingId: 'b1' } }],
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

  // I1 decision 9: an answer given in the invite pop-up shows here (the
  // status is read from the server), with no buttons left.
  it.each([
    ['accepted', 'Accepted'],
    ['declined', 'Declined'],
  ])('answered in the pop-up (%s): says so here', async (status, words) => {
    mockInviteStatuses = new Map([['inv1', status]]);
    invite();
    await render(<NotificationsScreen />);
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Decline' })).toBeNull();
  });

  // I1 decision 8: the sender's notice of a decline is an ordinary row.
  it('a declined game invite notice shows its words', async () => {
    ready(
      note('d1', '2026-11-30T09:00:00Z', {
        type: 'booking_invite_declined',
        title: 'Game invite',
        body: 'Andreas declined your game invite for Fri 11 Dec at 20:00.',
        data: { bookingId: 'b9', profileId: 'p1', inviteId: 'inv1' },
      }),
    );
    await render(<NotificationsScreen />);
    expect(await screen.findByText('Andreas declined your game invite for Fri 11 Dec at 20:00.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  });
});

describe('R3: one card per type', () => {
  const three = (over: Record<string, unknown> = {}) =>
    ready(
      note('n1', '2026-11-30T09:52:00Z', { type: 'no_opponent', data: { bookingId: 'b1' }, ...over }),
      note('x', '2026-11-30T09:51:00Z', { type: 'futty_games', data: { kind: 'ready' } }),
      note('n2', '2026-11-30T09:50:00Z', { type: 'no_opponent', data: { bookingId: 'b2' }, ...over }),
      note('n3', '2026-11-30T09:48:00Z', { type: 'no_opponent', data: { bookingId: 'b1' }, read_at: '2026-11-30T09:49:00Z' })
    );
  const KEY = 'today-no-opponent';
  const showAll = () => screen.getByTestId(`notifications-group-toggle-${KEY}`);

  it('closed: the newest title and body, ×N, the count on the icon, the line and Show all', async () => {
    three();
    await render(<NotificationsScreen />);
    expect(screen.getByText('Title n1')).toBeTruthy();
    expect(screen.getByText('Body n1')).toBeTruthy();
    expect(screen.queryByText('Body n2')).toBeNull();
    expect(screen.getByText('×3')).toBeTruthy();
    expect(screen.getByTestId('notifications-disc-count-n1', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('2 games · 3 updates')).toBeTruthy();
    expect(screen.getByText('8m')).toBeTruthy();
    expect(screen.getByText('Show all')).toBeTruthy();
    expect(screen.queryByText('Mark all read')).toBeNull();
    // The single type is a normal row.
    expect(screen.getByTestId('notifications-row-x')).toBeTruthy();
    expect(screen.queryByTestId('notifications-row-n1')).toBeNull();
  });

  it('a closed card reads out its type, count and unread; Show all exposes expanded', async () => {
    three();
    await render(<NotificationsScreen />);
    const head = screen.getByRole('button', { name: 'No opponent, 3 updates, unread. Title n1. Body n1' });
    expect(head.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.getByRole('button', { name: 'Show all, No opponent' }).props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(showAll());
    expect(screen.getByRole('button', { name: 'Show less, No opponent' }).props.accessibilityState).toMatchObject({ expanded: true });
  });

  it('all read: says read, with no dot and no Mark all read', async () => {
    const read = { read_at: '2026-11-30T09:55:00Z' };
    ready(
      note('a', '2026-11-30T09:00:00Z', { type: 'no_opponent', ...read }),
      note('b', '2026-11-30T08:00:00Z', { type: 'no_opponent', ...read })
    );
    await render(<NotificationsScreen />);
    expect(screen.getByRole('button', { name: 'No opponent, 2 updates, read. Title a. Body a' })).toBeTruthy();
    expect(screen.queryByTestId('notification-unread-dot')).toBeNull();
    await fireEvent.press(showAll());
    expect(screen.queryByText('Mark all read')).toBeNull();
    expect(screen.getByText('Show less')).toBeTruthy();
  });

  it('Show all opens it in place: each item with its body, time and own dot; Show less closes', async () => {
    three();
    await render(<NotificationsScreen />);
    await fireEvent.press(showAll());
    for (const t of ['Body n1', 'Body n2', 'Body n3', '10m', '12m', '3 updates about 2 games']) {
      expect(screen.getByText(t)).toBeTruthy();
    }
    // n1 and n2, the card, and the single row.
    expect(screen.getAllByTestId('notification-unread-dot')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Title n3. Body n3' })).toBeTruthy();
    expect(mockMarkRead).not.toHaveBeenCalled();
    await fireEvent.press(showAll());
    expect(screen.queryByText('Body n2')).toBeNull();
  });

  it('tapping the card opens it too', async () => {
    three();
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByTestId(`notifications-group-open-${KEY}`));
    expect(screen.getByText('Body n2')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('an item opens what it opens today, marked read; a read one is not marked again', async () => {
    three();
    await render(<NotificationsScreen />);
    await fireEvent.press(showAll());
    await fireEvent.press(screen.getByTestId('notifications-row-open-n2'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'b2' } }));
    expect(mockMarkRead.mock.calls).toEqual([['n2']]);
    await fireEvent.press(screen.getByTestId('notifications-row-open-n3'));
    await waitFor(() => expect(router.push).toHaveBeenCalledTimes(2));
    expect(mockMarkRead).toHaveBeenCalledTimes(1);
  });

  it('Mark all read marks only this group’s unread ids, then reloads', async () => {
    three();
    await render(<NotificationsScreen />);
    await fireEvent.press(showAll());
    mockNotificationsReload.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(mockNotificationsReload).toHaveBeenCalledTimes(1));
    expect(mockMarkAll.mock.calls).toEqual([[['n1', 'n2']]]);
  });

  it('Mark all read refused: one line, and nothing reloads', async () => {
    mockMarkAll.mockResolvedValue({ error: { message: 'offline' } });
    three();
    await render(<NotificationsScreen />);
    await fireEvent.press(showAll());
    mockNotificationsReload.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Mark all read' }));
    expect(await screen.findByText('Couldn’t mark as read. Try again.')).toBeTruthy();
    expect(mockNotificationsReload).not.toHaveBeenCalled();
  });

  it('stays open when the list reloads', async () => {
    three();
    const view = await render(<NotificationsScreen />);
    await fireEvent.press(showAll());
    three({ read_at: '2026-11-30T09:59:00Z' });
    await view.rerender(<NotificationsScreen />);
    expect(screen.getByText('Body n2')).toBeTruthy();
    expect(screen.queryByText('Mark all read')).toBeNull();
  });

  it('the same type in two sections is two cards, opened apart', async () => {
    ready(
      ...['a', 'b'].map((id) => note(id, '2026-11-30T09:00:00Z', { type: 'no_opponent' })),
      ...['c', 'd'].map((id) => note(id, '2026-11-28T09:00:00Z', { type: 'no_opponent' }))
    );
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByTestId('notifications-group-toggle-last-7-days-no-opponent'));
    expect(screen.getByText('Body d')).toBeTruthy();
    expect(screen.queryByText('Body b')).toBeNull();
  });

  it('an item’s player opens their profile', async () => {
    mockDiscs = {
      players: { p1: { name: 'Ann Lee', kit: null }, p2: { name: 'Bob Ray', kit: null } },
      teams: {},
      loading: false,
    };
    ready(
      note('f1', '2026-11-30T09:00:00Z', { type: 'friend_request', data: { profileId: 'p1' } }),
      note('f2', '2026-11-30T08:00:00Z', { type: 'friend_request', data: { profileId: 'p2' } })
    );
    await render(<NotificationsScreen />);
    expect(screen.getByRole('button', { name: 'Open Ann Lee' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('notifications-group-toggle-today-friend-request'));
    await fireEvent.press(screen.getByRole('button', { name: 'Open Bob Ray' }));
    await waitFor(() => expect(openedProfiles.at(-1)).toEqual({ profileId: 'p2' }));
    expect(router.push).not.toHaveBeenCalled();
    expect(mockMarkRead).not.toHaveBeenCalled();
  });

  it('an item’s team badge opens the team page', async () => {
    mockDiscs = {
      players: {},
      teams: { t1: { name: 'Kamares FC', kitColour: 'kitBlue' }, t2: { name: 'Lions', kitColour: 'kitRed' } },
      loading: false,
    };
    ready(
      note('c1', '2026-11-30T09:00:00Z', { type: 'team_captain', data: { teamId: 't1' } }),
      note('c2', '2026-11-30T08:00:00Z', { type: 'team_captain', data: { teamId: 't2' } })
    );
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByTestId('notifications-group-toggle-today-team-captain'));
    await fireEvent.press(screen.getByRole('button', { name: 'Open Lions' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/team-profile', params: { teamId: 't2' } });
  });

  it('grouped invites keep Accept and Decline inside the opened card', async () => {
    mockDecline.mockResolvedValue({ error: null });
    mockInviteStatuses = new Map([['i1', 'pending'], ['i2', 'pending']]);
    ready(
      note('t1', '2026-11-30T09:00:00Z', { type: 'team_invite', data: { inviteId: 'i1' } }),
      note('t2', '2026-11-30T08:00:00Z', { type: 'team_invite', data: { inviteId: 'i2' } })
    );
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByTestId('notifications-group-toggle-today-team-invite'));
    await fireEvent.press(await screen.findByTestId('notifications-invite-decline-t2'));
    expect(mockDecline).toHaveBeenCalledWith('i2');
    expect(await screen.findByText('Declined')).toBeTruthy();
    expect(screen.getByTestId('notifications-invite-accept-t1')).toBeTruthy();
  });

  it('follows the dark theme', async () => {
    three();
    await render(withTheme(<NotificationsScreen />, { appearance: 'dark' }));
    expect(flatStyle(showAll()).backgroundColor).toBe(darkPalette.selectedFill);
    expect(flatStyle(screen.getByText('Show all')).color).toBe(darkPalette.onSelected);
  });
});

// Spec 13 "Moving bookings" (13 December): the two rows say what the push says,
// in English and Greek, in light and dark, at 100% and 200%. The row keeps its
// one-line title and two-line body (as every row); the whole sentence is in its
// accessibility label.
describe('the move notifications', () => {
  const moved = note('mv', '2026-11-30T09:00:00Z', {
    type: 'booking_moved',
    title: 'Your booking was moved',
    body: 'Your booking was moved: Sun 13 Dec, 19:00, Pitch 2',
    data: { words: 'values', bookingId: 'b1', moveId: 'm1', venue: 'Kato', game_padday: '2026-12-13', time: '19:00', pitches: 'Pitch 2' },
  });
  const pay = note('pd', '2026-11-30T08:00:00Z', {
    type: 'booking_move_pay_difference',
    title: 'Pay the difference',
    body: 'Pay the difference for your new booking: €41.80 by 16:05',
    data: { words: 'values', bookingId: 'b1', venue: 'Kato', game_padday: '2026-12-13', time: '19:00', amount_cents: 4180, pay_by_time: '16:05' },
  });
  const nbsp = String.fromCharCode(0xa0);
  const WORDS = {
    en: {
      moved: ['Your booking was moved', 'Your booking was moved: Sun 13 Dec, 19:00, Pitch 2'],
      pay: ['Pay the difference', 'Pay the difference for your new booking: €41.80 by 16:05'],
    },
    el: {
      moved: ['Η κράτησή σου μετακινήθηκε', 'Η κράτησή σου μετακινήθηκε: Κυρ 13 Δεκ, 19:00, Pitch 2'],
      pay: ['Πλήρωσε τη διαφορά', `Πλήρωσε τη διαφορά για τη νέα κράτηση: 41,80${nbsp}€ έως 16:05`],
    },
  } as const;

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each(
    (['en', 'el'] as const).flatMap((language) =>
      (['light', 'dark'] as const).flatMap((appearance) => [1, 2].map((textScale) => [language, appearance, textScale] as const)),
    ),
  )('in %s, %s, at text scale %s: the words, the icon and both rows open', async (language, appearance, textScale) => {
    await i18n.changeLanguage(language);
    ready(moved, pay);
    await render(withTheme(<NotificationsScreen />, { appearance, textScale }));
    for (const [title, body] of [WORDS[language].moved, WORDS[language].pay]) {
      expect(screen.getByText(title)).toBeTruthy();
      expect(screen.getByText(body)).toBeTruthy();
    }
    const palette = appearance === 'dark' ? darkPalette : lightPalette;
    expect(flatStyle(screen.getByTestId('notifications-disc-futty-mv')).backgroundColor).toBe(palette.infoLight);
    expect(flatStyle(screen.getByTestId('notifications-disc-futty-pd')).backgroundColor).toBe(palette.warningLight);
    await fireEvent.press(screen.getByTestId('notifications-row-open-mv'));
    await waitFor(() => expect(router.push).toHaveBeenLastCalledWith({ pathname: '/booking/[id]', params: { id: 'b1' } }));
    await fireEvent.press(screen.getByTestId('notifications-row-open-pd'));
    await waitFor(() => expect(router.push).toHaveBeenLastCalledWith({ pathname: '/booking-payment', params: { bookingId: 'b1' } }));
  });

  it('a row missing a value shows its stored English', async () => {
    await i18n.changeLanguage('el');
    const { game_padday: _day, ...data } = moved.data as Record<string, unknown>;
    ready({ ...moved, data: { ...data, game_fullday: '2026-12-13' } });
    await render(<NotificationsScreen />);
    expect(screen.getByText('Your booking was moved: Sun 13 Dec, 19:00, Pitch 2')).toBeTruthy();
  });

  it('a row with no booking id opens nothing', async () => {
    ready({ ...moved, data: { words: 'values' } });
    await render(<NotificationsScreen />);
    await fireEvent.press(screen.getByTestId('notifications-row-open-mv'));
    expect(router.push).not.toHaveBeenCalled();
  });
});
