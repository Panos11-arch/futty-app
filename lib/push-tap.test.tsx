import { render } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';

import { markNotificationRead } from '@/lib/notifications';
import { PushTapHandler, resetHandledPushTaps, routeForPushData } from '@/lib/push-tap';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/notifications', () => ({
  ...jest.requireActual('@/lib/notifications'),
  markNotificationRead: jest.fn(() => Promise.resolve({ error: null })),
}));
const mockNextGameSync = jest.fn((_props: { profileId: string | null }) => null);
// The push ask has its own tests (tests/notifications/push-ask.test.tsx).
jest.mock('@/components/notifications/push-ask', () => ({ PushAsk: () => null }));
jest.mock('@/lib/next-game-sync', () => ({ NextGameSync: (props: { profileId: string | null }) => mockNextGameSync(props) }));
let mockUser: { id: string } | null = { id: 'me' };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  setNotificationHandler: jest.fn(),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
}));

const push = router.push as jest.Mock;
const markRead = markNotificationRead as jest.Mock;
const getLast = Notifications.getLastNotificationResponse as jest.Mock;
const addListener = Notifications.addNotificationResponseReceivedListener as jest.Mock;

function response(data: Record<string, unknown>, identifier = 'n-1', action = Notifications.DEFAULT_ACTION_IDENTIFIER) {
  return { actionIdentifier: action, notification: { request: { identifier, content: { data } } } };
}

/** The listener the handler registered for taps while the app is running. */
function tapWhileRunning(r: ReturnType<typeof response>) {
  const listener = addListener.mock.calls.at(-1)?.[0] as (r: unknown) => void;
  listener(r);
}

beforeEach(() => {
  jest.clearAllMocks();
  getLast.mockReturnValue(null);
  resetHandledPushTaps();
});

describe('routeForPushData', () => {
  it.each([
    ['matchId', { type: 'match_result_submitted', matchId: 'm1' }, { pathname: '/match/[id]', params: { id: 'm1' } }],
    ['bookingId', { type: 'booking_cancelled', bookingId: 'b1' }, { pathname: '/my-bookings', params: { bookingId: 'b1' } }],
    ['postId', { type: 'squad_post', postId: 'p1', postType: 'players' }, { pathname: '/join-squad-post', params: { postId: 'p1' } }],
    ['teamId', { type: 'team_invite', teamId: 't1' }, { pathname: '/play', params: { segment: 'teams', teamId: 't1' } }],
    [
      'a saved search’s freed slot',
      { type: 'saved_search_match', kind: 'slot', venueId: 'v1', day: '2026-11-20', start: '19:00' },
      { pathname: '/book', params: { venueId: 'v1' } },
    ],
    [
      'a saved search’s game asking for players',
      { type: 'saved_search_match', kind: 'squad_post', postId: 'p1', venueId: 'v1' },
      { pathname: '/join-squad-post', params: { postId: 'p1' } },
    ],
  ])('%s opens its screen', (_, data, href) => {
    expect(routeForPushData(data)).toEqual(href);
  });

  // A10 (decision 1j): these open the post-match flow, so players land on it
  // after the game and again when the vote and ratings open.
  it.each(['match_after_game', 'match_result_confirmed', 'motm_vote_open', 'match_score_mismatch'])('%s opens the post-match flow', (type) => {
    expect(routeForPushData({ type, matchId: 'm1' })).toEqual({ pathname: '/match/after-game', params: { id: 'm1' } });
  });

  // N3 (spec 05 section 17): a game with nothing to log gets one "How was
  // the game at <venue>?", which opens that game's question.
  it('game_feedback opens How was the game?', () => {
    expect(routeForPushData({ type: 'game_feedback', matchId: 'm1' })).toEqual({
      pathname: '/match/game-feedback',
      params: { id: 'm1' },
    });
  });

  // Levels like Playtomic (25 November): a rejected score opens the
  // booker's correction; "Check the score" opens the match page, where the
  // card is.
  it('match_score_rejected opens the correction', () => {
    expect(routeForPushData({ type: 'match_score_rejected', matchId: 'm1' })).toEqual({
      pathname: '/match/after-game',
      params: { id: 'm1', correct: '1' },
    });
  });

  it.each(['match_reminder_24h', 'match_reminder_2h', 'match_result_submitted', 'match_result_disputed', 'followed_team_match', 'match_score_check'])(
    '%s still opens the match',
    (type) => {
      expect(routeForPushData({ type, matchId: 'm1' })).toEqual({ pathname: '/match/[id]', params: { id: 'm1' } });
    }
  );

  // B3 (Booking v2): an opposition invite opens side B's accept screen; the
  // rest about a half pitch open its booking, where the sides and the
  // no-opponent choice are.
  it('an opposition invite opens side B’s accept screen', () => {
    expect(routeForPushData({ type: 'opposition_invite', bookingId: 'b1', inviteId: 'i1', teamId: 't1' })).toEqual({
      pathname: '/opposition-invite',
      params: { inviteId: 'i1' },
    });
  });

  it.each(['no_opponent', 'no_opponent_reminder', 'opposition_found', 'opposition_left', 'opposition_lapsed'])(
    '%s opens the booking',
    (type) => {
      expect(routeForPushData({ type, bookingId: 'b1' })).toEqual({ pathname: '/booking/[id]', params: { id: 'b1' } });
    },
  );

  it.each(['opponent_matched', 'opponent_pay_now', 'opponent_search_stopped'])('S20C: %s opens the offer card', (type) => {
    expect(routeForPushData({ type, bookingId: 'b1', offerId: 'o1', shareId: 's1' })).toEqual({
      pathname: '/opponent-offer',
      params: { offerId: 'o1' },
    });
  });

  it.each(['opponent_none_left', 'opponent_search_resumed'])('S20C: %s opens Find me an opponent', (type) => {
    expect(routeForPushData({ type, bookingId: 'b1' })).toEqual({ pathname: '/find-opponent', params: { bookingId: 'b1' } });
  });

  it.each(['opponent_matched', 'opponent_search_stopped'])('S20C: a %s push without its offer id falls back to the booking', (type) => {
    expect(routeForPushData({ type, bookingId: 'b1' })).toEqual({
      pathname: '/my-bookings',
      params: { bookingId: 'b1' },
    });
  });

  it('a post-match type without a match id falls through as before', () => {
    expect(routeForPushData({ type: 'match_after_game' })).toBe('/notifications');
    expect(routeForPushData({ type: 'motm_vote_open', bookingId: 'b1' })).toEqual({
      pathname: '/my-bookings',
      params: { bookingId: 'b1' },
    });
  });

  it('a tapped match_after_game push opens the flow', async () => {
    getLast.mockReturnValue(response({ type: 'match_after_game', matchId: 'm1', notificationId: 'row-9' }));
    await render(<PushTapHandler />);
    expect(push).toHaveBeenCalledWith({ pathname: '/match/after-game', params: { id: 'm1' } });
    expect(markRead).toHaveBeenCalledWith('row-9');
  });

  it('several ids: match, then booking, then post, then team', () => {
    expect(routeForPushData({ matchId: 'm1', bookingId: 'b1', postId: 'p1', teamId: 't1' })).toMatchObject({
      pathname: '/match/[id]',
    });
    // The opposition-matched push carries both.
    expect(routeForPushData({ postId: 'p1', bookingId: 'b1' })).toMatchObject({ pathname: '/my-bookings' });
    expect(routeForPushData({ postId: 'p1', teamId: 't1' })).toMatchObject({ pathname: '/join-squad-post' });
  });

  it.each([
    ['venue_new_booking', { bookingId: 'b1' }],
    ['venue_booking_cancelled', { bookingId: 'b1' }],
    ['venue_short_game', { bookingId: 'b1', joined: 8, players: 10 }],
    ['venue_daily_summary', { day: '2026-11-18' }],
  ])('%s opens the venue dashboard, never My Bookings', (type, extra) => {
    expect(routeForPushData({ type, venueId: 'v1', ...extra })).toBe('/venue-dashboard');
  });

  // S13: a new message opens its chat; without the id, the notifications list.
  it('a new message opens its chat', () => {
    expect(routeForPushData({ type: 'message_new', conversationId: 'c1' })).toEqual({
      pathname: '/messages/[id]',
      params: { id: 'c1' },
    });
    expect(routeForPushData({ type: 'message_new' })).toBe('/notifications');
    expect(routeForPushData({ type: 'squad_post', conversationId: 'c1' })).toBe('/notifications');
  });

  // S20: an accepted friend request opens the chat; a new one opens Friends.
  it('friend pushes', () => {
    expect(routeForPushData({ type: 'friend_accepted', conversationId: 'c9', profileId: 'p1' })).toEqual({
      pathname: '/messages/[id]',
      params: { id: 'c9' },
    });
    expect(routeForPushData({ type: 'friend_accepted', profileId: 'p1' })).toBe('/friends');
    expect(routeForPushData({ type: 'friend_request', profileId: 'p1', requestId: 'r1' })).toBe('/friends');
  });

  it("G5: a friend beat your score opens that game's leaderboard; the reminders open Futty Games", () => {
    expect(routeForPushData({ type: 'futty_games', kind: 'friend_beat', gameId: 'quiz', profileId: 'p1' })).toEqual({
      pathname: '/games/leaderboard',
      params: { game: 'quiz', period: 'day', scope: 'friends' },
    });
    expect(routeForPushData({ type: 'futty_games', kind: 'ready' })).toBe('/games');
    expect(routeForPushData({ type: 'futty_games', kind: 'streak' })).toBe('/games');
    // A friend beat without a game still opens Futty Games, not the list.
    expect(routeForPushData({ type: 'futty_games', kind: 'friend_beat' })).toBe('/games');
    // Its profileId never turns it into something else.
    expect(routeForPushData({ type: 'futty_games', kind: 'friend_beat', gameId: 'grid', teamId: 't1' })).toEqual({
      pathname: '/games/leaderboard',
      params: { game: 'grid', period: 'day', scope: 'friends' },
    });
  });

  it('the venue type wins over a match id too', () => {
    expect(routeForPushData({ type: 'venue_new_booking', matchId: 'm1', bookingId: 'b1' })).toBe('/venue-dashboard');
    expect(routeForPushData({ type: 'team_of_the_week', teamOfTheWeekId: 't1', weekStart: '2026-11-09', matchId: 'm1' })).toEqual({
      pathname: '/match/team-of-the-week',
      params: { teamId: 't1' },
    });
  });

  it('S14: a Team of the Week pick opens the team it names; without an id, the latest team', () => {
    expect(routeForPushData({ type: 'team_of_the_week', teamOfTheWeekId: 't1', weekStart: '2026-11-09' })).toEqual({
      pathname: '/match/team-of-the-week',
      params: { teamId: 't1' },
    });
    expect(routeForPushData({ type: 'team_of_the_week' })).toBe('/match/team-of-the-week');
  });

  it('S14: a Team of the Week nudge (premium_offers) opens Premium', () => {
    expect(
      routeForPushData({ type: 'premium_offers', kind: 'team_of_the_week_skipped', teamOfTheWeekId: 't1', weekStart: '2026-11-09' }),
    ).toBe('/account/premium');
    expect(routeForPushData({ type: 'premium_offers' })).toBe('/account/premium');
  });

  it('Premium to play: Premium ended opens the plans; a side short of Premium players opens its match', () => {
    expect(routeForPushData({ type: 'premium_ended' })).toEqual({ pathname: '/premium-plan', params: { plan: 'personal' } });
    expect(routeForPushData({ type: 'competition_not_premium', matchId: 'm1' })).toEqual({
      pathname: '/match/[id]',
      params: { id: 'm1' },
    });
  });

  it.each([
    ['an unknown type with no ids', { type: 'something_new' }],
    ['empty data', {}],
    ['no data', undefined],
    ['ids that are not strings', { matchId: 42, bookingId: null, postId: '' }],
  ])('%s falls back to the notifications list', (_, data) => {
    expect(routeForPushData(data)).toBe('/notifications');
  });

  // pay_notification_ids adds teamId (the inbox disc's team) to these. A tap
  // still opens the list, as before: never the opponent's team, or a team
  // the player was just removed from.
  it.each([
    ['fixture_agreed', { type: 'fixture_agreed', fixtureId: 'f1', teamId: 't1' }],
    ['fixture_message', { type: 'fixture_message', fixtureId: 'f1', teamId: 't1' }],
    ['team_member_removed', { type: 'team_member_removed', teamId: 't1' }],
  ])('%s with the disc’s teamId still opens the notifications list', (_, data) => {
    expect(routeForPushData(data)).toBe('/notifications');
  });

  it('the notices that already had teamId still open the team', () => {
    expect(routeForPushData({ type: 'team_captain', teamId: 't1' })).toEqual(routeForPushData({ teamId: 't1' }));
    expect(routeForPushData({ teamId: 't1' })).not.toBe('/notifications');
  });
});

describe('S20B: the next game', () => {
  it("Android's ongoing notification opens its booking", () => {
    expect(routeForPushData({ type: 'next_game', bookingId: 'b1' })).toEqual({ pathname: '/booking/[id]', params: { id: 'b1' } });
  });

  it("keeps the lock screen's next game in step for the signed-in player", async () => {
    mockUser = { id: 'me' };
    await render(<PushTapHandler />);
    expect(mockNextGameSync).toHaveBeenCalledWith({ profileId: 'me' });
    mockUser = null;
    await render(<PushTapHandler />);
    expect(mockNextGameSync).toHaveBeenLastCalledWith({ profileId: null });
    mockUser = { id: 'me' };
  });
});

describe('PushTapHandler', () => {
  it('cold start: opens the tapped push, marks it read and clears it', async () => {
    getLast.mockReturnValue(response({ type: 'match_result_submitted', matchId: 'm1', notificationId: 'row-1' }));
    await render(<PushTapHandler />);
    expect(push).toHaveBeenCalledWith({ pathname: '/match/[id]', params: { id: 'm1' } });
    expect(markRead).toHaveBeenCalledWith('row-1');
    expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
  });

  it('a tap while open or in the background goes through the listener', async () => {
    await render(<PushTapHandler />);
    expect(push).not.toHaveBeenCalled();
    tapWhileRunning(response({ postId: 'p1', notificationId: 'row-2' }, 'n-2'));
    expect(push).toHaveBeenCalledWith({ pathname: '/join-squad-post', params: { postId: 'p1' } });
    expect(markRead).toHaveBeenCalledWith('row-2');
  });

  it('an unknown push opens the notifications list', async () => {
    await render(<PushTapHandler />);
    tapWhileRunning(response({ type: 'brand_new_type', notificationId: 'row-3' }, 'n-3'));
    expect(push).toHaveBeenCalledWith('/notifications');
  });

  it('the same push is never opened twice, even after a remount', async () => {
    const r = response({ matchId: 'm1' }, 'same');
    getLast.mockReturnValue(r);
    const first = await render(<PushTapHandler />);
    tapWhileRunning(r);
    await first.unmount();
    await render(<PushTapHandler />);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('a push without a notification row id still opens, but marks nothing', async () => {
    await render(<PushTapHandler />);
    tapWhileRunning(response({ postId: 'p1' }, 'legacy'));
    expect(push).toHaveBeenCalled();
    expect(markRead).not.toHaveBeenCalled();
  });

  it('an action button other than the default tap is ignored', async () => {
    await render(<PushTapHandler />);
    tapWhileRunning(response({ matchId: 'm1' }, 'n-4', 'some-action'));
    expect(push).not.toHaveBeenCalled();
  });

  it('removes its listener on unmount', async () => {
    const remove = jest.fn();
    addListener.mockReturnValueOnce({ remove });
    const view = await render(<PushTapHandler />);
    await view.unmount();
    expect(remove).toHaveBeenCalled();
  });

  it('shows pushes while the app is open: banner and list, no sound or badge', async () => {
    // Set when the module loads; load a fresh copy to see the call after clearAllMocks.
    jest.isolateModules(() => {
      jest.requireActual('@/lib/push-tap');
    });
    const handler = (Notifications.setNotificationHandler as jest.Mock).mock.calls.at(-1)?.[0];
    await expect(handler.handleNotification()).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    });
  });
});

// P6e: venue-offered players. The booker's open their booking; the staff's
// open the venue dashboard, like every venue notice.
describe('routeForPushData: venue players', () => {
  it.each(['venue_player_offered', 'venue_player_withdrawn', 'venue_player_added'])('%s opens the booking itself', (type) => {
    expect(routeForPushData({ type, bookingId: 'b1', offerId: 'o1', venueId: 'v1' })).toEqual({
      pathname: '/booking/[id]',
      params: { id: 'b1' },
    });
  });

  it.each(['venue_player_accepted', 'venue_player_declined', 'venue_player_removed', 'venue_player_requested'])(
    '%s opens the venue dashboard',
    (type) => {
      expect(routeForPushData({ type, bookingId: 'b1', offerId: 'o1', venueId: 'v1' })).toBe('/venue-dashboard');
    },
  );
});

// N2: the 6-hour warning's request_venue_player action (spec 13 "Short
// games": "The notice has the buttons to request a player") opens the booking
// with the Request a player sheet; the screen shows it only to a booker who
// can ask.
describe('routeForPushData: short game warning', () => {
  it('opens the booking, asking it to open the request sheet', () => {
    expect(
      routeForPushData({
        type: 'short_game_warning',
        bookingId: 'b1',
        actions: ['request_venue_player', 'post_public_request'],
      }),
    ).toEqual({ pathname: '/booking/[id]', params: { id: 'b1', request: '1' } });
  });

  it('without the action it opens My bookings, as before', () => {
    expect(routeForPushData({ type: 'short_game_warning', bookingId: 'b1' })).toEqual({
      pathname: '/my-bookings',
      params: { bookingId: 'b1' },
    });
  });
});

describe('routeForPushData: S7b posts', () => {
  it.each(['post_liked', 'post_commented', 'post_invite', 'content_hidden'])('%s opens the post', (type) => {
    expect(routeForPushData({ type, post_id: 'p1' })).toEqual({ pathname: '/post/[id]', params: { id: 'p1' } });
  });

  it('a removed comment has no post to open', () => {
    expect(routeForPushData({ type: 'content_removed', comment_id: 'c1' })).not.toEqual(
      expect.objectContaining({ pathname: '/post/[id]' }),
    );
  });

  it('a post notice with no post id does not open a post', () => {
    expect(routeForPushData({ type: 'post_liked' })).not.toEqual(expect.objectContaining({ pathname: '/post/[id]' }));
  });
});

// Spec 13 "Moving bookings" (13 December).
describe('the move notifications', () => {
  it('a moved booking opens the booking, where a calendar event the player added follows it', () => {
    expect(routeForPushData({ type: 'booking_moved', bookingId: 'b1', moveId: 'm1', venueId: 'v1' })).toEqual({
      pathname: '/booking/[id]',
      params: { id: 'b1' },
    });
  });

  it("the difference to pay opens the pay screen for that booking, with the share's deadline", () => {
    expect(routeForPushData({ type: 'booking_move_pay_difference', bookingId: 'b1' })).toEqual({
      pathname: '/booking-payment',
      params: { bookingId: 'b1' },
    });
  });

  it('without a booking id they open the list', () => {
    expect(routeForPushData({ type: 'booking_moved' })).toBe('/notifications');
    expect(routeForPushData({ type: 'booking_move_pay_difference' })).toBe('/notifications');
  });
});
