// Opens the right screen when a player taps a push: with the app open, in
// the background, or launched from the push (cold start). Mounted once, in
// app/_layout.tsx, after the sign-in and app-lock gates. S20B: also mounts
// NextGameSync (lib/next-game-sync.tsx), the lock screen's next game.
//
// Every push carries its notification's `data` plus `type` and
// `notificationId` (supabase/functions/notify-send-pushes/handler.ts).
// expo-notifications API per https://docs.expo.dev/versions/v55.0.0/sdk/notifications/
// ("Handle push notifications with navigation").
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { PushAsk } from '@/components/notifications/push-ask';
import { useAuth } from '@/lib/auth';
import { leaderboardHref } from '@/lib/games-leaderboard';
import { NextGameSync } from '@/lib/next-game-sync';
import { isVenueNotificationType, isVenuePlayerBookerType, markNotificationRead } from '@/lib/notifications';
import { playHref } from '@/lib/play-segments';

/** A10 (match-record.md decision 1j): these open the post-match flow, after
 *  the game and again when the vote and ratings open. */
const POST_MATCH_FLOW_TYPES = new Set([
  'match_after_game',
  'match_result_confirmed',
  'motm_vote_open',
  // S13B: the captains' scores differ: back to logging.
  'match_score_mismatch',
]);

/** B3 (Booking v2): these open the booking, where the sides and the
 *  no-opponent choice are. */
const BOOKING_V2_TYPES = new Set(['no_opponent', 'no_opponent_reminder', 'opposition_found', 'opposition_left', 'opposition_lapsed']);

// A push that arrives while the app is open shows as a banner (and in the
// notification list), silently, so it can be tapped like any other.
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

function stringId(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Where a push's data opens: a venue staff notice opens the venue dashboard
 *  (checked first, so staff never land on My Bookings); the post-match pushes
 *  open the post-match flow; otherwise its match,
 *  booking, squad post or team, in that order; anything else opens the
 *  notifications list. */
/** S7b's post notifications (data.post_id). */
export const POST_TYPES = new Set(['post_liked', 'post_commented', 'post_invite', 'content_hidden']);
const DISC_ONLY_TEAM_TYPES = new Set(['fixture_agreed', 'fixture_message', 'team_member_removed']);

export function routeForPushData(raw: unknown): Href {
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  // The dashboard has no route for a given day or booking yet; it opens on today.
  if (isVenueNotificationType(data.type)) return '/venue-dashboard';

  // S13: a new message opens its chat.
  const conversationId = stringId(data, 'conversationId');
  if (data.type === 'message_new' && conversationId) return { pathname: '/messages/[id]', params: { id: conversationId } };
  // S20: an accepted request opens the friend chat; a new one opens Friends.
  if (data.type === 'friend_accepted' && conversationId) return { pathname: '/messages/[id]', params: { id: conversationId } };
  if (data.type === 'friend_request' || data.type === 'friend_accepted') return '/friends';

  // S7b: a like, a comment or a post hidden for review opens the post. (A
  // removed post or comment has nothing to open; its notice is the message.)
  if (typeof data.type === 'string' && POST_TYPES.has(data.type)) {
    const postId = stringId(data, 'post_id');
    if (postId) return { pathname: '/post/[id]', params: { id: postId } };
  }

  // S14: a pick names one team and opens it; an older one opens the latest team.
  if (data.type === 'team_of_the_week') {
    const teamId = stringId(data, 'teamOfTheWeekId');
    return teamId ? { pathname: '/match/team-of-the-week', params: { teamId } } : '/match/team-of-the-week';
  }
  // G5: a friend beat your score opens that game's leaderboard (today, Friends);
  // the daily reminders open Futty Games.
  if (data.type === 'futty_games') {
    const gameId = stringId(data, 'gameId');
    return data.kind === 'friend_beat' && gameId
      ? leaderboardHref({ gameId, period: 'day', scope: { kind: 'friends' } })
      : '/games';
  }

  // S14: "You'd have made Team of the Week" (and any Premium and offers notice) opens Premium.
  if (data.type === 'premium_offers') return '/account/premium';
  // Premium to play: "Premium ended" opens the plans to renew.
  if (data.type === 'premium_ended') return { pathname: '/premium-plan', params: { plan: 'personal' } };

  const matchId = stringId(data, 'matchId');
  // Levels like Playtomic: the booker's score was rejected, so he corrects it.
  if (matchId && data.type === 'match_score_rejected') {
    return { pathname: '/match/after-game', params: { id: matchId, correct: '1' } };
  }
  // N3 (spec 05 section 17): "How was the game at <venue>?" for one game.
  if (matchId && data.type === 'game_feedback') return { pathname: '/match/game-feedback', params: { id: matchId } };
  if (matchId && typeof data.type === 'string' && POST_MATCH_FLOW_TYPES.has(data.type)) {
    return { pathname: '/match/after-game', params: { id: matchId } };
  }
  if (matchId) return { pathname: '/match/[id]', params: { id: matchId } };

  // B3 (Booking v2): an opposition invite opens side B's accept screen.
  const inviteId = stringId(data, 'inviteId');
  if (data.type === 'opposition_invite' && inviteId) return { pathname: '/opposition-invite', params: { inviteId } };

  const bookingId = stringId(data, 'bookingId');
  // S20C: a match, "pay to play" and a stopped search open the offer's card
  // (a closed one says so); no opponent left and a resumed search open Find
  // me an opponent for that booking.
  const offerId = stringId(data, 'offerId');
  if (offerId && (data.type === 'opponent_matched' || data.type === 'opponent_pay_now' || data.type === 'opponent_search_stopped')) {
    return { pathname: '/opponent-offer', params: { offerId } };
  }
  if (bookingId && (data.type === 'opponent_none_left' || data.type === 'opponent_search_resumed')) {
    return { pathname: '/find-opponent', params: { bookingId } };
  }
  // S20B: Android's ongoing "Next game" notification opens its booking.
  if (bookingId && data.type === 'next_game') return { pathname: '/booking/[id]', params: { id: bookingId } };
  // B3: a half pitch's opposition and no-opponent choice are on the booking.
  if (bookingId && typeof data.type === 'string' && BOOKING_V2_TYPES.has(data.type)) {
    return { pathname: '/booking/[id]', params: { id: bookingId } };
  }
  // N2: the 6-hour warning's request_venue_player action (spec 13 "Short
  // games") opens the booking with the Request a player sheet; the booking
  // shows it only to a booker who can ask.
  if (
    bookingId &&
    data.type === 'short_game_warning' &&
    Array.isArray(data.actions) &&
    data.actions.includes('request_venue_player')
  ) {
    return { pathname: '/booking/[id]', params: { id: bookingId, request: '1' } };
  }
  // Spec 13 moving bookings (13 December): a moved booking opens the booking,
  // whose screen moves a calendar event the player added (lib/calendar
  // syncBookingInCalendar); the difference to pay opens the pay screen, with
  // the deadline and countdown the server gives it.
  if (bookingId && data.type === 'booking_moved') return { pathname: '/booking/[id]', params: { id: bookingId } };
  if (bookingId && data.type === 'booking_move_pay_difference') {
    return { pathname: '/booking-payment', params: { bookingId } };
  }
  // P6e: the venue's offered player opens the booking, where the booker answers.
  if (bookingId && isVenuePlayerBookerType(data.type)) return { pathname: '/booking/[id]', params: { id: bookingId } };
  // My Bookings doesn't pick out one booking from the param yet (Panos's screen).
  if (bookingId) return { pathname: '/my-bookings', params: { bookingId } };

  const postId = stringId(data, 'postId');
  if (postId) return { pathname: '/join-squad-post', params: { postId } };

  // A saved search's freed slot opens Book at that venue.
  const venueId = stringId(data, 'venueId');
  if (data.type === 'saved_search_match' && venueId) return { pathname: '/book', params: { venueId } };

  // These carry teamId only for the inbox disc (the opponent, or a team the
  // player has left): a tap opens the list, as before they had it.
  if (typeof data.type === 'string' && DISC_ONLY_TEAM_TYPES.has(data.type)) return '/notifications';

  const teamId = stringId(data, 'teamId');
  if (teamId) return playHref('teams', { teamId });

  return '/notifications';
}

// Pushes already opened, by request identifier. Module-level so a remount
// (signing out and in again) doesn't open the cold-start push a second time.
const handled = new Set<string>();

/** For tests. */
export function resetHandledPushTaps() {
  handled.clear();
}

function openTappedPush(response: Notifications.NotificationResponse | null) {
  if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  const { identifier, content } = response.notification.request;
  if (handled.has(identifier)) return;
  handled.add(identifier);

  const data = (content.data ?? {}) as Record<string, unknown>;
  router.push(routeForPushData(data));
  const notificationId = stringId(data, 'notificationId');
  if (notificationId) void markNotificationRead(notificationId);
  Notifications.clearLastNotificationResponse();
}

/** Listens for push taps while mounted, (S20B) keeps the lock screen's
 *  next game in step and (Panos, 16 December) asks to turn push on when a
 *  notification arrives and push is off (components/notifications/push-ask). */
export function PushTapHandler() {
  const { user } = useAuth();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    // Cold start (or a tap that arrived before this mounted, e.g. while signed out).
    openTappedPush(Notifications.getLastNotificationResponse());
    const subscription = Notifications.addNotificationResponseReceivedListener(openTappedPush);
    return () => subscription.remove();
  }, []);

  return (
    <>
      <NextGameSync profileId={user?.id ?? null} />
      <PushAsk />
    </>
  );
}
