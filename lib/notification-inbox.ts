// The notifications inbox (app/notifications.tsx), laid out like SofaScore's:
// rows grouped by Cyprus day, a short time under each, and a round disc on
// the left: the player who did it, the team it's about, or the Futty logo.
import type { AvatarLook } from '@/lib/avatar';
import { cyprusDateKey } from '@/lib/days';
import { getPublicNames } from '@/lib/match/profile-api';
import type { AppNotification, NotificationType } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';

/** The inbox's groups, in order (Cyprus days ago: 0, 1-6, 7-29, 30 or more). */
const GROUP_TITLES = ['Today', 'Last 7 days', 'Last 30 days', 'Earlier'] as const;

export type InboxGroupTitle = (typeof GROUP_TITLES)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole Cyprus calendar days from `iso` to `now` (0 = the same day; never below 0). */
function cyprusDaysAgo(iso: string, now: Date): number {
  const day = (d: Date) => {
    const [y, m, dd] = cyprusDateKey(d).split('-').map(Number);
    return Date.UTC(y, m - 1, dd);
  };
  return Math.max(0, Math.round((day(now) - day(new Date(iso))) / DAY_MS));
}

function groupOf(iso: string, now: Date): InboxGroupTitle {
  const days = cyprusDaysAgo(iso, now);
  const [today, week, month, earlier] = GROUP_TITLES;
  if (days === 0) return today;
  if (days < 7) return week;
  if (days < 30) return month;
  return earlier;
}

/** The list (kept in the server's order) in its Cyprus-day groups, empty
 *  groups left out, whatever the phone's time zone. */
export function groupInbox<T extends { created_at: string }>(items: T[], now: Date = new Date()) {
  return GROUP_TITLES.map((title) => ({ title, data: items.filter((n) => groupOf(n.created_at, now) === title) })).filter(
    (g) => g.data.length > 0
  );
}

/** "now", "8m", "5h", "3d", "2w": the time since, as SofaScore writes it. */
export function inboxTimeLabel(iso: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

export type DiscKind = 'player' | 'team' | 'futty';

const P = 'player' as const;
const T = 'team' as const;
const F = 'futty' as const;

/**
 * What each type's disc shows: a player's avatar (from a player: data.profileId),
 * a team's badge (about a team: data.teamId), or the Futty logo (bookings,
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
  booking_pitch_moved: F,
  booking_slot: F,
  booking_spot_lapsed: F,
  booking_spot_released: F,
  booking_switched: F,
  cancellation_fee_failed: F,
  cash_unpaid_prompt: F,
  content_hidden: F,
  content_removed: F,
  debt_created: F,
  debt_settled: F,
  futty_games: F,
  gipedo_result_needed: F,
  gipedo_settled: F,
  guarantee_charged: F,
  guarantee_hold_failed: F,
  match_after_game: F,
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
  venue_daily_summary: F,
  venue_new_booking: F,
  venue_player_accepted: F,
  venue_player_declined: F,
  venue_player_offered: F,
  venue_player_removed: F,
  venue_player_withdrawn: F,
  venue_short_game: F,
};

export type Disc = { kind: 'player'; profileId: string } | { kind: 'team'; teamId: string } | { kind: 'futty' };

const idIn = (data: Record<string, unknown>, key: string) => {
  const value = data[key];
  return typeof value === 'string' && value ? value : null;
};

/** A row's disc. A player or team notice the server sent without the id
 *  (it isn't always in the data) shows the Futty logo: never a guessed id. */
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
