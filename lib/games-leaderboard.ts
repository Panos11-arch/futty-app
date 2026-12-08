// G5: Futty Games leaderboards (decided 22 November 2026; scoring, layout and
// the team scope: Dimitris, 29 November 2026). Per game or all games, today
// or this week (Monday to Sunday, Cyprus time), for your friends, one of your
// teams, your city or all of Futty. The server scores every play, ranks
// (ties share a place: 1, 1, 3), cuts a minor's name to the first name (A5)
// and says which rows you may open; the app only shows what it returns.
import type { Href } from 'expo-router';

import { avatarLook, type AvatarLook } from '@/lib/avatar';
import { gamesErrorMessage, type Result } from '@/lib/games';
import { currentLanguage, t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { supabase } from '@/lib/supabase';

export type LeaderboardPeriod = 'day' | 'week';

export type LeaderboardScope =
  | { kind: 'friends' }
  | { kind: 'team'; teamId: string; name: string }
  | { kind: 'city'; name: string }
  | { kind: 'futty' };

export type LeaderboardRow = {
  rank: number;
  profileId: string;
  /** A minor's first name only (A5), unless it's you. */
  name: string;
  username: string | null;
  avatarStyle: string | null;
  avatarKitColour: string | null;
  avatarNumber: number | null;
  avatarIllustration: string | null;
  /** S18b: the footballer's choices; the shirt colour and number are avatarKitColour and avatarNumber. */
  avatarPlayer?: unknown;
  streak: number;
  points: number;
  isMe: boolean;
  /** False for you, and for a minor seen by an adult (A5). */
  canOpen: boolean;
};

export type Leaderboard = {
  gameId: string | null;
  period: LeaderboardPeriod;
  scope: LeaderboardScope['kind'];
  from: string;
  to: string;
  /** The top 100, then you if you're further down. */
  rows: LeaderboardRow[];
};

export type LeaderboardScopes = { teams: { id: string; name: string }[]; city: string | null };

export const ALL_GAMES = 'all';

/** The picker's order: Friends, each of your teams, your city, Futty. */
export function scopeOptions(scopes: LeaderboardScopes | null): LeaderboardScope[] {
  const options: LeaderboardScope[] = [{ kind: 'friends' }];
  for (const team of scopes?.teams ?? []) options.push({ kind: 'team', teamId: team.id, name: team.name });
  if (scopes?.city) options.push({ kind: 'city', name: scopes.city });
  options.push({ kind: 'futty' });
  return options;
}

export function scopeLabel(scope: LeaderboardScope): string {
  if (scope.kind === 'friends') return t('games.leaderboard.friends');
  if (scope.kind === 'futty') return 'Futty';
  return scope.name;
}

/** Stable key for a scope: testIDs and comparing. */
export function scopeKey(scope: LeaderboardScope): string {
  return scope.kind === 'team' ? `team-${scope.teamId}` : scope.kind;
}

/** A scope from route params, once your teams and city are known; Friends otherwise. */
export function scopeFromParams(
  kind: string | undefined,
  teamId: string | undefined,
  options: LeaderboardScope[],
): LeaderboardScope {
  const found = options.find((o) => (o.kind === 'team' ? kind === 'team' && o.teamId === teamId : o.kind === kind));
  return found ?? options[0];
}

export function periodLabel(period: LeaderboardPeriod): string {
  return period === 'day' ? t('games.leaderboard.today') : t('games.leaderboard.thisWeek');
}

/** 2140 -> "2,140"; Greek "2.140" (N4b-5d, the thousands dot as in decision A). */
export function pointsText(points: number): string {
  return String(Math.round(points)).replace(/\B(?=(\d{3})+(?!\d))/g, currentLanguage() === 'el' ? '.' : ',');
}

/** The row's avatar: initials, a kit, an illustration or (S18b) a footballer. */
export function leaderboardRowLook(row: LeaderboardRow): AvatarLook | null {
  return avatarLook({
    avatar_style: row.avatarStyle,
    avatar_kit_colour: row.avatarKitColour,
    avatar_number: row.avatarNumber,
    avatar_illustration: row.avatarIllustration,
    avatar_player: row.avatarPlayer ?? null,
  });
}

export function rowName(row: LeaderboardRow): string {
  return row.isMe ? t('games.leaderboard.you', { name: row.name }) : row.name;
}

export function rowAccessibilityLabel(row: LeaderboardRow): string {
  const values = { rank: row.rank, name: rowName(row), points: pointsText(row.points) };
  return row.streak > 0 ? tCount('games.leaderboard.rowStreak', row.streak, values) : t('games.leaderboard.row', values);
}

/** The hub card: the top three, then you if you're not among them. */
export function topWithMe(rows: LeaderboardRow[], top = 3): LeaderboardRow[] {
  const head = rows.slice(0, top);
  const me = rows.find((r) => r.isMe);
  return me && !head.includes(me) ? [...head, me] : head;
}

/** The full leaderboard, opened on a game, period and scope. */
export function leaderboardHref({
  gameId = null,
  period = 'day',
  scope = { kind: 'friends' },
}: { gameId?: string | null; period?: LeaderboardPeriod; scope?: LeaderboardScope } = {}): Href {
  const params: Record<string, string> = { game: gameId ?? ALL_GAMES, period, scope: scope.kind };
  if (scope.kind === 'team') params.team = scope.teamId;
  return { pathname: '/games/leaderboard', params };
}

/** One line: what happened and what to do. */
export function leaderboardErrorMessage(message: string): string {
  if (message.includes('not_in_team')) return t('games.errors.notInTeam');
  if (message.includes('no_city')) return t('games.errors.noCity');
  return gamesErrorMessage(message);
}

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<Result<T>> {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return { data: null, error: leaderboardErrorMessage(error.message ?? '') };
    return { data: data as T, error: null };
  } catch {
    return { data: null, error: leaderboardErrorMessage('') };
  }
}

export function fetchLeaderboard({
  gameId,
  period,
  scope,
}: {
  gameId: string | null;
  period: LeaderboardPeriod;
  scope: LeaderboardScope;
}) {
  return call<Leaderboard>('games_leaderboard', {
    p_game_id: gameId,
    p_period: period,
    p_scope: scope.kind,
    p_team_id: scope.kind === 'team' ? scope.teamId : null,
  });
}

export function fetchLeaderboardScopes() {
  return call<LeaderboardScopes>('games_leaderboard_scopes');
}
