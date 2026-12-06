import { supabase } from '@/lib/supabase';

/** Every type the server has (public.notification_types), so every row in
 *  the list has its disc and its words. supabase/tests/notification-inbox.test.sql
 *  fails when the server gets a type this list lacks. */
export const NOTIFICATION_TYPES = [
  'account_restricted',
  'account_warned',
  'booking_cancelled',
  'booking_cancelled_by_venue',
  'booking_invite',
  'booking_invite_declined',
  'booking_pitch_moved',
  'booking_slot',
  'booking_spot_lapsed',
  'booking_spot_released',
  'booking_switched',
  'cancellation_fee_failed',
  'cash_unpaid_prompt',
  'content_hidden',
  'content_removed',
  'debt_created',
  'debt_settled',
  'fixture_agreed',
  'fixture_message',
  'followed_team_match',
  'followed_team_opponent_wanted',
  'followed_team_result',
  'friend_accepted',
  'friend_request',
  'futty_games',
  'game_feedback',
  'gipedo_no_opponent',
  'gipedo_opponent_left',
  'gipedo_pulled_out',
  'gipedo_result_needed',
  'gipedo_settled',
  'guarantee_charged',
  'guarantee_hold_failed',
  'match_after_game',
  'match_payment_due',
  'match_reminder_24h',
  'match_reminder_2h',
  'match_result_confirmed',
  'match_result_disputed',
  'match_result_submitted',
  'match_score_check',
  'match_score_mismatch',
  'match_score_rejected',
  'message_new',
  'motm_vote_open',
  'next_game_lock_screen',
  'no_opponent',
  'no_opponent_reminder',
  'opponent_matched',
  'opponent_none_left',
  'opponent_pay_now',
  'opponent_search_resumed',
  'opponent_search_stopped',
  'opposition_found',
  'opposition_invite',
  'opposition_lapsed',
  'opposition_left',
  'post_commented',
  'post_invite',
  'post_liked',
  'premium_offers',
  'saved_search_match',
  'short_game_warning',
  'squad_post',
  'streak_badge',
  'team_captain',
  'team_invite',
  'team_invite_declined',
  'team_member_removed',
  'team_of_the_week',
  'top_up_charged',
  'tournament_cancelled',
  'tournament_deadline_moved',
  'tournament_entry_refunded',
  'tournament_moved_up',
  'tournament_sub_dropped',
  'tournament_team_released',
  'venue_booking_cancelled',
  'venue_closed_new_bookings',
  'venue_condition_warning',
  'venue_daily_summary',
  'venue_new_booking',
  'venue_player_accepted',
  'venue_player_added',
  'venue_player_declined',
  'venue_player_offered',
  'venue_player_removed',
  'venue_player_requested',
  'venue_player_withdrawn',
  'venue_short_game',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Sent to venue staff only (venue_notifications_tick, PR #99). They open the
 *  venue dashboard, never My Bookings, and only staff see them in settings. */
export const VENUE_NOTIFICATION_TYPES = [
  'venue_new_booking',
  'venue_booking_cancelled',
  'venue_short_game',
  'venue_daily_summary',
  // P6e: the booker answered or removed the venue's offered player.
  'venue_player_accepted',
  'venue_player_declined',
  'venue_player_removed',
  // N2: a team asks the venue for a player.
  'venue_player_requested',
] as const;

/** P6e: sent to the booker about the venue's offered player. They open the
 *  booking, where the booker answers. N2: venue_player_added goes to everyone
 *  in the booking when the venue adds a player the team asked for. */
export const VENUE_PLAYER_BOOKER_TYPES = ['venue_player_offered', 'venue_player_withdrawn', 'venue_player_added'] as const;

export function isVenuePlayerBookerType(type: unknown): boolean {
  return typeof type === 'string' && (VENUE_PLAYER_BOOKER_TYPES as readonly string[]).includes(type);
}

export function isVenueNotificationType(type: unknown): boolean {
  return typeof type === 'string' && (VENUE_NOTIFICATION_TYPES as readonly string[]).includes(type);
}

export type AppNotification = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

/** Fanned out server-side by triggers in supabase/notifications.sql — this
 *  just reads the resulting rows, it never writes them. */
export async function listNotifications() {
  return supabase
    .from('notifications')
    .select('id, type, title, body, data, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
}

export async function markNotificationRead(id: string) {
  return supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id);
}

export async function markAllNotificationsRead(ids: string[]) {
  if (ids.length === 0) return { error: null };
  return supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
}

// Notification settings (docs/specs/match-record.md section 4.10, decision
// 1d). Which types exist and which are always sent come from the server
// (notification_types); the app only groups and names them. Writes go
// straight to notification_settings and notification_quiet_hours, whose RLS
// allows a player their own rows only and refuses an always-sent type.

export type NotificationGroupKey = 'games' | 'follows' | 'community' | 'futty_games' | 'premium' | 'venue';

/** Decision 1d.1: the switchable types, grouped. A type the server adds later lands in "Other". */
export const NOTIFICATION_GROUPS: { key: NotificationGroupKey; title: string; types: string[] }[] = [
  {
    key: 'games',
    title: 'Your games',
    types: [
      'match_reminder_24h',
      'match_reminder_2h',
      // S20B: the Live Activity (iPhone) or ongoing notification (Android).
      'next_game_lock_screen',
      'match_after_game',
      // N3: How was the game? (a game with nothing to log).
      'game_feedback',
      'match_result_submitted',
      'match_result_confirmed',
      'match_result_disputed',
      'match_score_mismatch',
      'match_score_check',
      'match_score_rejected',
      'motm_vote_open',
      'team_of_the_week',
      'streak_badge',
      'fixture_agreed',
      'fixture_message',
      'booking_invite',
      // S20C: opponent_pay_now is always sent, so it has no switch.
      'opponent_matched',
      'opponent_none_left',
      'opponent_search_resumed',
      'opponent_search_stopped',
      ...VENUE_PLAYER_BOOKER_TYPES,
    ],
  },
  {
    key: 'follows',
    title: 'Teams you follow',
    types: ['followed_team_match', 'followed_team_result', 'followed_team_opponent_wanted'],
  },
  { key: 'community', title: 'Community', types: ['squad_post', 'booking_slot', 'team_invite', 'booking_invite_declined', 'team_invite_declined', 'saved_search_match', 'message_new', 'friend_request', 'friend_accepted', 'team_captain', 'team_member_removed', 'post_liked', 'post_commented', 'post_invite'] },
  // G5: off until the player switches it on (Apple guideline 4.5.4).
  { key: 'futty_games', title: 'Futty Games', types: ['futty_games'] },
  // S14: off until the player switches it on (Apple guideline 4.5.4).
  { key: 'premium', title: 'Premium', types: ['premium_offers'] },
  { key: 'venue', title: 'Venue', types: [...VENUE_NOTIFICATION_TYPES] },
];

/** Decision 1d.2: one reason for every always-sent type. */
export const ALWAYS_SENT_REASON = 'About money or a cancelled game, so always sent.';

export const NOTIFICATION_LABELS: Record<string, string> = {
  futty_games: 'Futty Games reminders',
  match_reminder_24h: 'A day before a game',
  match_reminder_2h: '2 hours before a game',
  next_game_lock_screen: 'Next game on the lock screen',
  match_after_game: 'After a game: score and vote',
  game_feedback: 'How was the game?',
  match_result_submitted: 'A result is entered',
  match_result_confirmed: 'A result is confirmed',
  match_result_disputed: 'A result is disputed',
  match_score_mismatch: 'Captains’ scores don’t match',
  match_score_check: 'Check a captain’s score',
  match_score_rejected: 'Your score was rejected',
  motm_vote_open: 'Man of the match voting',
  team_of_the_week: 'You’re in the team of the week',
  premium_offers: 'Premium and offers',
  streak_badge: 'Streak badges',
  fixture_agreed: 'A fixture is agreed',
  fixture_message: 'Fixture messages',
  booking_invite: 'Invites to a booking',
  followed_team_match: 'They play today',
  followed_team_result: 'Their results',
  followed_team_opponent_wanted: 'They want an opponent',
  squad_post: 'New squad posts',
  booking_slot: 'Open spots in games',
  saved_search_match: 'Your saved searches',
  team_invite: 'Invites to a team',
  // I1: whoever sent the invite hears a decline (Panos, 6 December).
  booking_invite_declined: 'Declined game invites',
  team_invite_declined: 'Declined team invites',
  team_captain: 'You become captain',
  team_member_removed: 'Removed from a team',
  message_new: 'New messages',
  friend_request: 'Friend requests',
  friend_accepted: 'Accepted friend requests',
  booking_cancelled: 'A booking is cancelled',
  match_payment_due: 'Payment due for a game',
  venue_closed_new_bookings: 'A venue stops taking bookings',
  guarantee_hold_failed: 'A card hold didn’t work',
  booking_spot_released: 'Your spot is released',
  booking_spot_lapsed: 'Your game spot lapses',
  opponent_matched: 'You’re matched with a team',
  opponent_pay_now: 'Pay to play a matched game',
  opponent_none_left: 'No opponent at your level yet',
  opponent_search_resumed: 'Your opponent search restarts',
  opponent_search_stopped: 'Your opponent search was stopped',
  cancellation_fee_failed: 'A cancellation fee didn’t go through',
  short_game_warning: 'A game is short of players',
  top_up_charged: 'A top-up is charged',
  debt_created: 'You owe money',
  debt_settled: 'A debt is settled',
  cash_unpaid_prompt: 'Cash not yet paid',
  booking_cancelled_by_venue: 'The venue cancels a booking',
  booking_pitch_moved: 'Your game moves pitch',
  venue_condition_warning: 'Pitch condition warnings',
  gipedo_result_needed: 'A result is needed for a payout',
  guarantee_charged: 'Money taken from your hold',
  venue_new_booking: 'A new booking at your venue',
  venue_booking_cancelled: 'A booking at your venue is cancelled',
  venue_short_game: 'A game at your venue is short of players',
  venue_daily_summary: 'Tomorrow’s summary, at 20:00',
  venue_player_offered: 'A venue offers your game a player',
  venue_player_withdrawn: 'A venue withdraws its player',
  venue_player_accepted: 'A booker accepts your player',
  venue_player_declined: 'A booker declines your player',
  venue_player_removed: 'A booker removes your player',
  venue_player_requested: 'A team asks your venue for a player',
  venue_player_added: 'A venue adds a player to your game',
  // S7b: likes and comments can be switched off; the moderation notices
  // (the DSA statement of reasons) are always sent.
  post_liked: 'Likes on your posts',
  post_commented: 'Comments on your posts',
  // Panos, 1 December: a friend invites you to their post.
  post_invite: 'Invites to posts',
  content_removed: 'Removed posts and comments',
  content_hidden: 'Posts hidden for review',
  account_warned: 'Warnings',
  account_restricted: 'Suspensions and bans',
};

/** A type's words on screen; an unknown type shows its name in words rather than nothing. */
export function notificationLabel(type: string): string {
  const known = NOTIFICATION_LABELS[type];
  if (known) return known;
  const words = type.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** default_enabled false: off until the player switches it on (S14 premium_offers). */
export type NotificationTypeRow = { type: string; always_sent: boolean; default_enabled?: boolean };

export type NotificationSection = { key: NotificationGroupKey | 'other'; title: string; types: string[] };

/** The switchable types in their groups, in the order above; unknown switchable ones under "Other". */
export function groupSwitchableTypes(rows: NotificationTypeRow[]): NotificationSection[] {
  const switchable = new Set(rows.filter((r) => !r.always_sent).map((r) => r.type));
  const grouped = new Set(NOTIFICATION_GROUPS.flatMap((g) => g.types));
  const sections: NotificationSection[] = NOTIFICATION_GROUPS.map((g) => ({
    key: g.key,
    title: g.title,
    types: g.types.filter((t) => switchable.has(t)),
  })).filter((s) => s.types.length > 0);
  const other = rows.filter((r) => !r.always_sent && !grouped.has(r.type)).map((r) => r.type);
  if (other.length > 0) sections.push({ key: 'other', title: 'Other', types: other });
  return sections;
}

/** Venue types are for venue staff only: everyone else never sees them. */
export function sectionsForViewer(sections: NotificationSection[], isVenueStaff: boolean): NotificationSection[] {
  return isVenueStaff ? sections : sections.filter((s) => s.key !== 'venue');
}

/** The always-sent list with venue types left out for anyone who isn't staff. */
export function alwaysSentForViewer(types: string[], isVenueStaff: boolean): string[] {
  return isVenueStaff ? types : types.filter((t) => !isVenueNotificationType(t));
}

export async function getNotificationTypes() {
  const { data, error } = await supabase.from('notification_types').select('type, always_sent, default_enabled').order('type');
  return { rows: (data as NotificationTypeRow[] | null) ?? [], error };
}

/** The player's settings with each type's default filled in: a type that is off by default and has no row is off. */
export function withDefaults(types: NotificationTypeRow[], settings: Record<string, boolean>): Record<string, boolean> {
  const filled: Record<string, boolean> = {};
  for (const t of types) if (t.default_enabled === false) filled[t.type] = false;
  return { ...filled, ...settings };
}

/** The player's own rows: type → enabled. No row means the type's default (see withDefaults). */
export async function getMyNotificationSettings() {
  const { data, error } = await supabase.from('notification_settings').select('type, enabled');
  const settings: Record<string, boolean> = {};
  for (const r of (data as { type: string; enabled: boolean }[] | null) ?? []) settings[r.type] = r.enabled;
  return { settings, error };
}

export async function setNotificationEnabled(profileId: string, type: string, enabled: boolean) {
  return supabase
    .from('notification_settings')
    .upsert({ profile_id: profileId, type, enabled }, { onConflict: 'profile_id,type' });
}

/** Quiet hours in Cyprus time as "HH:MM"; null when off (no row). */
export type QuietHours = { starts: string; ends: string };

const hhmm = (t: string) => t.slice(0, 5);

export async function getMyQuietHours() {
  const { data, error } = await supabase
    .from('notification_quiet_hours')
    .select('starts_local, ends_local')
    .maybeSingle();
  const row = data as { starts_local: string; ends_local: string } | null;
  return { quietHours: row ? { starts: hhmm(row.starts_local), ends: hhmm(row.ends_local) } : null, error };
}

/** Start after end is a span past midnight (23:00 to 07:00). The same start and end isn't allowed. */
export function quietHoursError(q: Partial<QuietHours>): string | null {
  if (!q.starts || !q.ends) return 'Pick a start and an end time.';
  if (q.starts === q.ends) return 'Start and end can’t be the same time.';
  return null;
}

export function quietHoursCrossMidnight(q: QuietHours): boolean {
  return q.ends < q.starts;
}

export async function setQuietHours(profileId: string, q: QuietHours) {
  return supabase
    .from('notification_quiet_hours')
    .upsert({ profile_id: profileId, starts_local: q.starts, ends_local: q.ends }, { onConflict: 'profile_id' });
}

export async function clearQuietHours(profileId: string) {
  return supabase.from('notification_quiet_hours').delete().eq('profile_id', profileId);
}
