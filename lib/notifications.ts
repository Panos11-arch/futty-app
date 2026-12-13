import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

/** Every type the server has (public.notification_types), so every row in
 *  the list has its disc and its words. supabase/tests/notification-inbox.test.sql
 *  fails when the server gets a type this list lacks. */
export const NOTIFICATION_TYPES = [
  'account_restricted',
  'account_warned',
  'booking_cancelled',
  'booking_cancelled_by_venue',
  'booking_goodwill_refund',
  'booking_invite',
  'booking_invite_declined',
  'booking_late_refund_filled',
  // Spec 13 moving bookings (13 December): the booker pays a format change's
  // difference; Panos's step 6 adds it to notification_types.
  'booking_move_pay_difference',
  // Spec 13, moving bookings (13 December): the venue moved the booking.
  'booking_moved',
  'booking_pitch_moved',
  'booking_slot',
  'booking_spot_lapsed',
  'booking_spot_released',
  'booking_switched',
  'cancellation_fee_failed',
  'cash_unpaid_prompt',
  'competition_not_premium',
  'content_hidden',
  'content_removed',
  'credit_dispute_lost',
  'credit_on_hold',
  'credit_refunded',
  'credit_released',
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
  // P4a: La Rouleta.
  'la_rouleta_cancelled',
  'la_rouleta_hold_failed',
  'la_rouleta_invite',
  'la_rouleta_needs_teams',
  'la_rouleta_spot_released',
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
  'premium_ended',
  'premium_offers',
  'saved_search_match',
  'short_game_warning',
  'squad_post',
  'streak_badge',
  'team_captain',
  'team_invite',
  'team_invite_accepted',
  'team_invite_declined',
  'team_member_removed',
  'team_of_the_week',
  'team_player_left',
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
  'venue_credit_dispute_lost',
  'venue_credit_refunded',
  'venue_daily_summary',
  'venue_new_booking',
  'venue_order_paid',
  'venue_order_refunded',
  'venue_pitch_freed',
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
  // C1: money off the venue's next payout for credit bought there. Always
  // sent, so never under a switch; staff only.
  'venue_credit_refunded',
  'venue_credit_dispute_lost',
  // P2: a 7 v 7 switched to 5 v 5 freed one of the venue's pitches.
  'venue_pitch_freed',
  // P3a: a player paid for an order from the venue's menu.
  'venue_order_paid',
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

/** Decision 1d.1: the switchable types, grouped. A type the server adds later lands in "Other".
 *  Each group's heading is notifications.groups.<key> in lib/i18n (N4). */
export const NOTIFICATION_GROUPS: { key: NotificationGroupKey; types: string[] }[] = [
  {
    key: 'games',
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
      // N4c-1a: pushes now, with a switch (Panos, 8 December; category my call).
      'competition_not_premium',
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
    types: ['followed_team_match', 'followed_team_result', 'followed_team_opponent_wanted'],
  },
  { key: 'community', types: ['squad_post', 'booking_slot', 'team_invite', 'booking_invite_declined', 'team_invite_declined', 'team_invite_accepted', 'team_player_left', 'saved_search_match', 'message_new', 'friend_request', 'friend_accepted', 'team_captain', 'team_member_removed', 'post_liked', 'post_commented', 'post_invite'] },
  // G5: off until the player switches it on (Apple guideline 4.5.4).
  { key: 'futty_games', types: ['futty_games'] },
  // S14: off until the player switches it on (Apple guideline 4.5.4).
  // N4c-1a: premium_ended pushes now, with its own switch, on by default (Panos, 8 December; category my call).
  { key: 'premium', types: ['premium_offers', 'premium_ended'] },
  { key: 'venue', types: [...VENUE_NOTIFICATION_TYPES] },
];

// The words for each type are in lib/i18n (notifications.types.<type>), in
// English and Greek (N4).

/** A type's words on screen; an unknown type shows its name in words rather than nothing. */
export function notificationLabel(type: string): string {
  const words = type.replace(/_/g, ' ');
  // N4b-2: the always-sent types have no switch, so their names (read only by
  // VoiceOver, in the inbox's grouped cards) are in inbox.types, in English
  // exactly as built below. A type the server adds later is still built.
  return t([`notifications.types.${type}`, `inbox.types.${type}`], {
    defaultValue: words.charAt(0).toUpperCase() + words.slice(1),
  });
}

/** default_enabled false: off until the player switches it on (S14 premium_offers). */
export type NotificationTypeRow = { type: string; always_sent: boolean; default_enabled?: boolean };

export type NotificationSection = { key: NotificationGroupKey | 'other'; types: string[] };

/** The switchable types in their groups, in the order above; unknown switchable ones under "Other". */
export function groupSwitchableTypes(rows: NotificationTypeRow[]): NotificationSection[] {
  const switchable = new Set(rows.filter((r) => !r.always_sent).map((r) => r.type));
  const grouped = new Set(NOTIFICATION_GROUPS.flatMap((g) => g.types));
  const sections: NotificationSection[] = NOTIFICATION_GROUPS.map((g) => ({
    key: g.key,
    types: g.types.filter((t) => switchable.has(t)),
  })).filter((section) => section.types.length > 0);
  const other = rows.filter((r) => !r.always_sent && !grouped.has(r.type)).map((r) => r.type);
  if (other.length > 0) sections.push({ key: 'other', types: other });
  return sections;
}

/** Venue types are for venue staff only: everyone else never sees them. */
export function sectionsForViewer(sections: NotificationSection[], isVenueStaff: boolean): NotificationSection[] {
  return isVenueStaff ? sections : sections.filter((section) => section.key !== 'venue');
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
  if (!q.starts || !q.ends) return t('notifications.quietPickBoth');
  if (q.starts === q.ends) return t('notifications.quietSameTime');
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
