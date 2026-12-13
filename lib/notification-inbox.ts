// The notifications inbox (app/notifications.tsx), laid out like SofaScore's:
// rows grouped by Cyprus day, a short time under each, and a round disc on
// the left: the player who did it, the team it's about, or the type's icon.
// R3: inside a day section, 2 or more of one type make one card (groupByType).
import type { IconSymbolName } from '@/components/ui/icon-mapping';
import type { AvatarLook } from '@/lib/avatar';
import { cyprusDateKey } from '@/lib/days';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { getPublicNames } from '@/lib/match/profile-api';
import { notificationText } from '@/lib/notification-words';
import { notificationLabel, type AppNotification, type NotificationType } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';

/** The inbox's groups, in order (Cyprus days ago: 0, 1-6, 7-29, 30 or more).
 *  Each is an id, never compared as words; its title is read in the app's
 *  language when the list is grouped (N4b-2). The ids also make the screen's
 *  testIDs (notifications-section-today, -last-7-days, -last-30-days, -earlier). */
const GROUP_IDS = ['today', 'last-7-days', 'last-30-days', 'earlier'] as const;

export type InboxGroupId = (typeof GROUP_IDS)[number];

/** A group's title in the app's language. */
export function inboxGroupTitle(id: InboxGroupId): string {
  if (id === 'today') return t('dates.today');
  if (id === 'last-7-days') return t('inbox.groups.last7');
  if (id === 'last-30-days') return t('inbox.groups.last30');
  return t('inbox.groups.earlier');
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole Cyprus calendar days from `iso` to `now` (0 = the same day; never below 0). */
function cyprusDaysAgo(iso: string, now: Date): number {
  const day = (d: Date) => {
    const [y, m, dd] = cyprusDateKey(d).split('-').map(Number);
    return Date.UTC(y, m - 1, dd);
  };
  return Math.max(0, Math.round((day(now) - day(new Date(iso))) / DAY_MS));
}

function groupOf(iso: string, now: Date): InboxGroupId {
  const days = cyprusDaysAgo(iso, now);
  const [today, week, month, earlier] = GROUP_IDS;
  if (days === 0) return today;
  if (days < 7) return week;
  if (days < 30) return month;
  return earlier;
}

/** The list (kept in the server's order) in its Cyprus-day groups, empty
 *  groups left out, whatever the phone's time zone. */
export function groupInbox<T extends { created_at: string }>(items: T[], now: Date = new Date()) {
  return GROUP_IDS.map((id) => ({ id, title: inboxGroupTitle(id), data: items.filter((n) => groupOf(n.created_at, now) === id) })).filter(
    (g) => g.data.length > 0
  );
}

export type InboxGroup = {
  kind: 'group';
  type: NotificationType;
  /** Newest first, always 2 or more. */
  items: AppNotification[];
  /** Empty when every item is read. */
  unreadIds: string[];
  /** How many different bookings the items are about. */
  games: number;
};
export type InboxEntry = { kind: 'single'; item: AppNotification } | InboxGroup;

/** One section's items: a type with 2 or more is one group where its newest
 *  item would be; a type with one stays a row. */
export function groupByType(items: AppNotification[]): InboxEntry[] {
  // A stable sort: items of the same moment keep the server's order.
  const sorted = [...items].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const byType = new Map<NotificationType, AppNotification[]>();
  for (const n of sorted) byType.set(n.type, [...(byType.get(n.type) ?? []), n]);
  // A Map keeps the order its keys came in: each type's newest item.
  return [...byType].map(([type, list]): InboxEntry => {
    if (list.length === 1) return { kind: 'single', item: list[0] };
    const bookings = new Set(list.map((n) => idIn(n.data ?? {}, 'bookingId')).filter((id) => id !== null));
    return { kind: 'group', type, items: list, unreadIds: list.filter((n) => !n.read_at).map((n) => n.id), games: bookings.size };
  });
}

const games = (n: number) => tCount('inbox.games', n);
const updates = (n: number) => tCount('inbox.updates', n);

/** "2 games · 3 updates", or "3 updates" when no item has a booking. */
export function groupLine({ games: g, count }: { games: number; count: number }): string {
  return g > 0 ? t('inbox.groupLine', { games: games(g), updates: updates(count) }) : updates(count);
}

/** The opened card's line: "3 updates about 2 games". */
export function groupOpenLine({ games: g, count }: { games: number; count: number }): string {
  return g > 0 ? t('inbox.groupOpenLine', { games: games(g), updates: updates(count) }) : updates(count);
}

/** A closed group for screen readers: its type, count, read or unread, then its newest item. */
export function groupLabel(g: InboxGroup): string {
  const [newest] = g.items;
  // N4c-1a: built from its values in the app's language, or as stored.
  const text = notificationText(newest);
  return t('inbox.groupLabel', {
    type: notificationLabel(g.type),
    updates: updates(g.items.length),
    state: g.unreadIds.length > 0 ? t('inbox.unread') : t('inbox.read'),
    title: text.title,
    body: text.body,
  });
}

/** "now", "8m", "5h", "3d", "2w": the time since, as SofaScore writes it. */
export function inboxTimeLabel(iso: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return t('inbox.time.now');
  if (minutes < 60) return t('inbox.time.minutes', { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('inbox.time.hours', { hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return t('inbox.time.days', { days });
  return t('inbox.time.weeks', { weeks: Math.floor(days / 7) });
}

export type DiscKind = 'player' | 'team' | 'futty';

const P = 'player' as const;
const T = 'team' as const;
const F = 'futty' as const;

/**
 * What each type's disc shows: a player's avatar (from a player: data.profileId),
 * a team's badge (about a team: data.teamId), or the type's icon (bookings,
 * payments, reminders, man of the match, Futty Games, venue and system notices).
 * A Record over every type, so a new type can't be left without one.
 */
export const NOTIFICATION_DISC_KIND: Record<NotificationType, DiscKind> = {
  // From a player.
  friend_request: P,
  friend_accepted: P,
  post_liked: P,
  post_commented: P,
  post_invite: P,
  message_new: P,
  booking_invite: P,
  // I1: the player who declined.
  booking_invite_declined: P,
  team_invite_declined: P,
  // E1: the player who accepted or left an EFEK team.
  team_invite_accepted: P,
  team_player_left: P,
  squad_post: P,
  // About a team: invites, captaincy, opponents, fixtures, teams you follow, tournament places.
  team_invite: T,
  team_captain: T,
  team_member_removed: T,
  opposition_invite: T,
  opposition_found: T,
  opposition_left: T,
  opposition_lapsed: T,
  no_opponent: T,
  no_opponent_reminder: T,
  opponent_matched: T,
  opponent_pay_now: T,
  opponent_none_left: T,
  opponent_search_resumed: T,
  opponent_search_stopped: T,
  gipedo_no_opponent: T,
  gipedo_opponent_left: T,
  gipedo_pulled_out: T,
  fixture_agreed: T,
  fixture_message: T,
  followed_team_match: T,
  followed_team_opponent_wanted: T,
  followed_team_result: T,
  tournament_moved_up: T,
  tournament_sub_dropped: T,
  tournament_team_released: T,
  // Everything else: Futty.
  account_restricted: F,
  account_warned: F,
  booking_cancelled: F,
  booking_cancelled_by_venue: F,
  // P1d: a filled late-cancelled spot, and a venue's goodwill refund.
  booking_goodwill_refund: F,
  booking_late_refund_filled: F,
  // Spec 13 moving bookings: the booker pays a format change's difference.
  booking_move_pay_difference: F,
  booking_moved: F,
  booking_pitch_moved: F,
  booking_slot: F,
  booking_spot_lapsed: F,
  booking_spot_released: F,
  booking_switched: F,
  cancellation_fee_failed: F,
  cash_unpaid_prompt: F,
  // Premium to play: Premium ended, and a side short of Premium players.
  competition_not_premium: F,
  content_hidden: F,
  content_removed: F,
  credit_dispute_lost: F,
  credit_on_hold: F,
  credit_refunded: F,
  credit_released: F,
  debt_created: F,
  debt_settled: F,
  futty_games: F,
  gipedo_result_needed: F,
  gipedo_settled: F,
  guarantee_charged: F,
  guarantee_hold_failed: F,
  // P4a: La Rouleta.
  la_rouleta_cancelled: F,
  la_rouleta_hold_failed: F,
  la_rouleta_invite: F,
  la_rouleta_needs_teams: F,
  la_rouleta_spot_released: F,
  match_after_game: F,
  game_feedback: F,
  match_payment_due: F,
  match_reminder_24h: F,
  match_reminder_2h: F,
  match_result_confirmed: F,
  match_result_disputed: F,
  match_result_submitted: F,
  match_score_check: F,
  match_score_mismatch: F,
  match_score_rejected: F,
  motm_vote_open: F,
  next_game_lock_screen: F,
  premium_ended: F,
  premium_offers: F,
  saved_search_match: F,
  short_game_warning: F,
  streak_badge: F,
  team_of_the_week: F,
  top_up_charged: F,
  tournament_cancelled: F,
  tournament_deadline_moved: F,
  tournament_entry_refunded: F,
  venue_booking_cancelled: F,
  venue_closed_new_bookings: F,
  venue_condition_warning: F,
  venue_credit_dispute_lost: F,
  venue_credit_refunded: F,
  venue_daily_summary: F,
  venue_new_booking: F,
  venue_order_paid: F,
  venue_order_refunded: F,
  venue_pitch_freed: F,
  venue_player_accepted: F,
  venue_player_added: F,
  venue_player_declined: F,
  venue_player_offered: F,
  venue_player_removed: F,
  venue_player_requested: F,
  venue_player_withdrawn: F,
  venue_short_game: F,
};

export type NotificationTone = 'positive' | 'warning' | 'info' | 'danger' | 'neutral';
export type NotificationIcon = { icon: IconSymbolName; tone: NotificationTone };

const look = (icon: IconSymbolName, tone: NotificationTone): NotificationIcon => ({ icon, tone });

/**
 * R3: each type's icon and its circle's tone. Player and team types have one
 * too, for a notice without its player or team. A Record over every type, so
 * a new type can't be left without one.
 */
export const NOTIFICATION_ICON: Record<NotificationType, NotificationIcon> = {
  // Players and messages.
  friend_request: look('person.crop.circle.badge.plus', 'info'),
  friend_accepted: look('person.2.fill', 'positive'),
  post_liked: look('heart.fill', 'danger'),
  post_commented: look('bubble.left.fill', 'info'),
  post_invite: look('paperplane.fill', 'info'),
  message_new: look('bubble.left.fill', 'info'),
  booking_invite: look('soccerball', 'positive'),
  booking_invite_declined: look('xmark', 'neutral'),
  team_invite_declined: look('xmark', 'neutral'),
  team_invite_accepted: look('checkmark', 'positive'),
  team_player_left: look('xmark', 'neutral'),
  squad_post: look('person.2.fill', 'info'),
  // Teams and opponents.
  team_invite: look('shield.fill', 'info'),
  team_captain: look('crown.fill', 'warning'),
  team_member_removed: look('shield.fill', 'neutral'),
  opposition_invite: look('shield.fill', 'info'),
  opposition_found: look('checkmark', 'positive'),
  opposition_left: look('xmark', 'neutral'),
  opposition_lapsed: look('clock.fill', 'neutral'),
  no_opponent: look('magnifyingglass', 'warning'),
  no_opponent_reminder: look('magnifyingglass', 'warning'),
  opponent_matched: look('checkmark', 'positive'),
  opponent_pay_now: look('creditcard.fill', 'warning'),
  opponent_none_left: look('magnifyingglass', 'warning'),
  opponent_search_resumed: look('magnifyingglass', 'info'),
  opponent_search_stopped: look('xmark', 'neutral'),
  gipedo_no_opponent: look('magnifyingglass', 'warning'),
  gipedo_opponent_left: look('xmark', 'neutral'),
  gipedo_pulled_out: look('xmark', 'neutral'),
  fixture_agreed: look('calendar', 'positive'),
  fixture_message: look('bubble.left.fill', 'info'),
  followed_team_match: look('soccerball', 'info'),
  followed_team_opponent_wanted: look('magnifyingglass', 'info'),
  followed_team_result: look('trophy', 'info'),
  tournament_moved_up: look('chevron.up', 'positive'),
  tournament_sub_dropped: look('xmark', 'neutral'),
  tournament_team_released: look('xmark', 'neutral'),
  // Bookings.
  booking_cancelled: look('xmark', 'neutral'),
  booking_cancelled_by_venue: look('xmark', 'neutral'),
  booking_moved: look('calendar', 'info'),
  booking_pitch_moved: look('mappin.and.ellipse', 'info'),
  booking_slot: look('calendar', 'positive'),
  booking_spot_lapsed: look('clock.fill', 'neutral'),
  booking_spot_released: look('clock.fill', 'neutral'),
  booking_switched: look('calendar', 'info'),
  saved_search_match: look('magnifyingglass', 'positive'),
  short_game_warning: look('person.2.fill', 'warning'),
  next_game_lock_screen: look('lock.fill', 'info'),
  // Money.
  cancellation_fee_failed: look('creditcard.fill', 'danger'),
  cash_unpaid_prompt: look('creditcard.fill', 'warning'),
  debt_created: look('creditcard.fill', 'danger'),
  debt_settled: look('creditcard.fill', 'positive'),
  // C1: bought credit refunded, on hold, usable again, removed.
  credit_refunded: look('creditcard.fill', 'neutral'),
  booking_goodwill_refund: look('creditcard.fill', 'positive'),
  booking_late_refund_filled: look('creditcard.fill', 'positive'),
  credit_on_hold: look('clock.fill', 'warning'),
  credit_released: look('checkmark', 'positive'),
  credit_dispute_lost: look('creditcard.fill', 'danger'),
  guarantee_charged: look('creditcard.fill', 'danger'),
  guarantee_hold_failed: look('creditcard.fill', 'danger'),
  // P4a: La Rouleta.
  la_rouleta_hold_failed: look('creditcard.fill', 'danger'),
  la_rouleta_invite: look('trophy', 'info'),
  la_rouleta_needs_teams: look('clock.fill', 'warning'),
  la_rouleta_cancelled: look('xmark', 'neutral'),
  la_rouleta_spot_released: look('person.fill', 'warning'),
  match_payment_due: look('creditcard.fill', 'warning'),
  // Spec 13 moving bookings: pay within 15 minutes, as a payment due.
  booking_move_pay_difference: look('creditcard.fill', 'warning'),
  top_up_charged: look('creditcard.fill', 'danger'),
  gipedo_settled: look('creditcard.fill', 'positive'),
  tournament_entry_refunded: look('creditcard.fill', 'positive'),
  // Games and results.
  match_after_game: look('star', 'info'),
  game_feedback: look('star.fill', 'info'),
  match_reminder_24h: look('clock.fill', 'info'),
  match_reminder_2h: look('clock.fill', 'info'),
  gipedo_result_needed: look('pencil', 'warning'),
  match_result_confirmed: look('checkmark', 'positive'),
  match_result_disputed: look('exclamationmark.circle.fill', 'danger'),
  match_result_submitted: look('list.clipboard.fill', 'info'),
  match_score_check: look('list.clipboard.fill', 'warning'),
  match_score_mismatch: look('exclamationmark.circle.fill', 'warning'),
  match_score_rejected: look('xmark', 'danger'),
  motm_vote_open: look('trophy', 'warning'),
  team_of_the_week: look('star.fill', 'warning'),
  streak_badge: look('flame.fill', 'warning'),
  futty_games: look('play', 'positive'),
  tournament_cancelled: look('xmark', 'neutral'),
  tournament_deadline_moved: look('clock.fill', 'info'),
  // Account and system.
  account_restricted: look('exclamationmark.triangle.fill', 'danger'),
  account_warned: look('exclamationmark.triangle.fill', 'warning'),
  content_hidden: look('flag.fill', 'warning'),
  content_removed: look('flag.fill', 'danger'),
  premium_offers: look('crown.fill', 'positive'),
  // Premium to play (Panos, 7 December).
  premium_ended: look('crown.fill', 'warning'),
  competition_not_premium: look('exclamationmark.circle.fill', 'warning'),
  // Venues.
  venue_booking_cancelled: look('xmark', 'neutral'),
  venue_closed_new_bookings: look('building.2.fill', 'warning'),
  venue_condition_warning: look('exclamationmark.triangle.fill', 'warning'),
  venue_daily_summary: look('list.clipboard.fill', 'info'),
  venue_credit_refunded: look('creditcard.fill', 'warning'),
  venue_credit_dispute_lost: look('creditcard.fill', 'danger'),
  venue_new_booking: look('calendar', 'positive'),
  venue_order_paid: look('list.clipboard.fill', 'positive'),
  venue_order_refunded: look('creditcard.fill', 'neutral'),
  venue_pitch_freed: look('calendar', 'info'),
  venue_player_accepted: look('checkmark', 'positive'),
  venue_player_added: look('person.fill', 'positive'),
  venue_player_declined: look('xmark', 'neutral'),
  venue_player_offered: look('person.fill', 'info'),
  venue_player_removed: look('xmark', 'neutral'),
  venue_player_requested: look('person.fill', 'info'),
  venue_player_withdrawn: look('xmark', 'neutral'),
  venue_short_game: look('person.2.fill', 'warning'),
};

/** A type the server adds later shows the bell. */
export function iconFor(type: NotificationType): NotificationIcon {
  return NOTIFICATION_ICON[type] ?? look('bell', 'neutral');
}

export type Disc = { kind: 'player'; profileId: string } | { kind: 'team'; teamId: string } | { kind: 'futty' };

const idIn = (data: Record<string, unknown>, key: string) => {
  const value = data[key];
  return typeof value === 'string' && value ? value : null;
};

/** A row's disc. A player or team notice the server sent without the id
 *  (it isn't always in the data) shows its type's icon: never a guessed id. */
export function discFor(n: Pick<AppNotification, 'type' | 'data'>): Disc {
  const kind = NOTIFICATION_DISC_KIND[n.type] ?? 'futty';
  const data = n.data ?? {};
  if (kind === 'player') {
    const profileId = idIn(data, 'profileId');
    if (profileId) return { kind, profileId };
  }
  if (kind === 'team') {
    const teamId = idIn(data, 'teamId');
    if (teamId) return { kind, teamId };
  }
  return { kind: 'futty' };
}

/** Each player and team the list's discs show, once. */
export function discLookupIds(list: Pick<AppNotification, 'type' | 'data'>[]) {
  const profileIds = new Set<string>();
  const teamIds = new Set<string>();
  for (const n of list) {
    const disc = discFor(n);
    if (disc.kind === 'player') profileIds.add(disc.profileId);
    if (disc.kind === 'team') teamIds.add(disc.teamId);
  }
  return { profileIds: [...profileIds], teamIds: [...teamIds] };
}

export type DiscPlayer = { name: string; kit: AvatarLook | null };
export type DiscTeam = { name: string; kitColour: string | null };

/** Names and avatars (the public profile function), and team names and kits
 *  (teams, readable by every signed-in player): one call each. */
export async function fetchDiscLookups(profileIds: string[], teamIds: string[]) {
  const players: Record<string, DiscPlayer> = {};
  const teams: Record<string, DiscTeam> = {};
  const [people, clubs] = await Promise.all([
    profileIds.length > 0 ? getPublicNames(profileIds) : null,
    teamIds.length > 0 ? supabase.from('teams').select('id, name, kit_colour').in('id', teamIds) : null,
  ]);
  if (people) {
    for (const id of Object.keys(people.names)) players[id] = { name: people.names[id], kit: people.kits[id] ?? null };
  }
  type TeamRow = { id: string; name: string; kit_colour: string | null };
  for (const t of (clubs?.data as TeamRow[] | null) ?? []) teams[t.id] = { name: t.name, kitColour: t.kit_colour };
  return { players, teams, error: people?.error ?? clubs?.error ?? null };
}
