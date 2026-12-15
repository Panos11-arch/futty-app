// S8 Profile tab (docs/specs/15-design.md, image 19). Reads the caller's own
// summary, season tiles and recent games from the server
// (20261126125309_match_profile_summary.sql), and Showed up and Your venues
// (20261126180000_match_profile_more.sql), and formats them for display.
// Every number comes from the server; nothing here counts or computes stats.
import type { FormBadgeResult } from '@/components/ui/form-badge';
import { formatLevel } from '@/lib/match/levels';
import { formatMatchRating } from '@/lib/match/rating';
import { supabase } from '@/lib/supabase';
import { cityLabel } from '@/lib/city-label';
import { t } from '@/lib/i18n';
import { formatDate, tCount } from '@/lib/i18n/format';

/** N4b-5c: a saved profile value (position, foot, one of the four cities)
 *  in the language shown now; anything else as it is. The values are
 *  profiles' own (lib/player-card.ts POSITIONS, FEET and CITIES). */
const SAVED_KEYS: Record<string, string> = {
  Goalkeeper: 'profile.positions.goalkeeper',
  Defender: 'profile.positions.defender',
  Midfielder: 'profile.positions.midfielder',
  Forward: 'profile.positions.forward',
  Left: 'profile.feet.left',
  Right: 'profile.feet.right',
  Both: 'profile.feet.both',
  Nicosia: 'profile.cities.nicosia',
  Limassol: 'profile.cities.limassol',
  Larnaca: 'profile.cities.larnaca',
  Paphos: 'profile.cities.paphos',
};

function savedValue(value: string): string {
  return Object.prototype.hasOwnProperty.call(SAVED_KEYS, value) ? t(SAVED_KEYS[value]) : value;
}

/** "Limassol" as «Λεμεσός» on a Greek phone; another town or area through
 *  the one city helper (lib/city-label.ts), as stored when it has no words. */
export function cityName(city: string): string {
  return Object.prototype.hasOwnProperty.call(SAVED_KEYS, city) ? savedValue(city) : cityLabel(city);
}

export type ProfileSummary = {
  followers: number;
  following: number;
  level: number | null;
  provisional: boolean | null;
  levelChangeMonth: number | null;
};

export type ProfileSeason = {
  formats: string[];
  games: number;
  wins: number;
  goals: number;
  assists: number;
  motm: number;
  avgRating: number | null;
  totw: number;
  /** Showed up, whole %; null until 3 games count (match-record.md "Showed up"). */
  showedUpPct: number | null;
};

/** A venue the caller played at (my_venues), most games first. */
export type MyVenue = {
  venue_id: string;
  name: string;
  city: string | null;
  games: number;
  last_played_at: string | null;
};

export type ProfileRecentGame = {
  match_id: string;
  kickoff_at: string;
  venue_id: string | null;
  venue_name: string | null;
  format: string;
  label: string;
  opponent_label: string;
  team_id: string | null;
  opponent_team_id: string | null;
  goals_for: number | null;
  goals_against: number | null;
  result: FormBadgeResult;
  goals: number;
  assists: number;
  rating: number | null;
};

type Read<T> = { value: T } | { error: string };

const toNumber = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export async function getMyProfileSummary(): Promise<Read<ProfileSummary>> {
  const { data, error } = await supabase.rpc('my_profile_summary');
  if (error) return { error: error.message };
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    value: {
      followers: Number(d.followers ?? 0),
      following: Number(d.following ?? 0),
      level: toNumber(d.level),
      provisional: d.provisional === null || d.provisional === undefined ? null : Boolean(d.provisional),
      levelChangeMonth: toNumber(d.levelChangeMonth),
    },
  };
}

export async function getMyProfileSeason(format: string | null): Promise<Read<ProfileSeason>> {
  const [season, showed] = await Promise.all([
    supabase.rpc('my_profile_season', { p_format: format }),
    supabase.rpc('my_profile_showed_up', { p_format: format }),
  ]);
  const error = season.error ?? showed.error;
  if (error) return { error: error.message };
  const d = (season.data ?? {}) as Record<string, unknown>;
  const s = (showed.data ?? {}) as Record<string, unknown>;
  return {
    value: {
      formats: Array.isArray(d.formats) ? (d.formats as string[]) : [],
      games: Number(d.games ?? 0),
      wins: Number(d.wins ?? 0),
      goals: Number(d.goals ?? 0),
      assists: Number(d.assists ?? 0),
      motm: Number(d.motm ?? 0),
      avgRating: toNumber(d.avgRating),
      totw: Number(d.totw ?? 0),
      showedUpPct: toNumber(s.pct),
    },
  };
}

export async function getMyVenues(limit = 20): Promise<Read<MyVenue[]>> {
  const { data, error } = await supabase.rpc('my_venues', { p_limit: limit });
  if (error) return { error: error.message };
  return {
    value: ((data as MyVenue[] | null) ?? []).map((v) => ({ ...v, games: Number(v.games) })),
  };
}

/** "9 games" under a venue (N4b-5c: in the language shown now). */
export function venueGamesLabel(games: number): string {
  return tCount('stats.profile.people.games', games);
}

export async function getMyProfileRecent(limit = 3): Promise<Read<ProfileRecentGame[]>> {
  const { data, error } = await supabase.rpc('my_profile_recent', { p_limit: limit });
  if (error) return { error: error.message };
  return {
    value: ((data as ProfileRecentGame[] | null) ?? []).map((g) => ({ ...g, rating: toNumber(g.rating) })),
  };
}

/** Bug hunt 15 Dec, bug 10: Profile "All games", one page at a time. */
export const PROFILE_HISTORY_PAGE = 20;

/** Where the next page starts: after this row (null for the first page). */
export type ProfileHistoryCursor = Pick<ProfileRecentGame, 'kickoff_at' | 'match_id'> | null;

/** The caller's past games (my_profile_history): the same rows as
 *  my_profile_recent, newest first, the page after `after`. */
export async function getMyProfileHistory(after: ProfileHistoryCursor): Promise<Read<ProfileRecentGame[]>> {
  const { data, error } = await supabase.rpc('my_profile_history', {
    p_before_kickoff: after?.kickoff_at ?? null,
    p_before_match: after?.match_id ?? null,
    p_limit: PROFILE_HISTORY_PAGE,
  });
  if (error) return { error: error.message };
  return {
    value: ((data as ProfileRecentGame[] | null) ?? []).map((g) => ({ ...g, rating: toNumber(g.rating) })),
  };
}

/** The level scale's top (match-record 1f, levels 1–10). */
export const LEVEL_MAX = 10;

/** "@handle", area, position and "Right foot", leaving out what's empty;
 *  N4b-5c: area, position and foot in the language shown now. */
export function profileFacts(p: {
  username: string | null;
  city: string | null;
  position: string | null;
  preferred_foot: string | null;
}): string[] {
  const foot = p.preferred_foot;
  const parts = [
    p.username ? `@${p.username}` : null,
    p.city ? cityName(p.city) : null,
    p.position ? savedValue(p.position) : null,
    foot === 'Both' ? t('profile.facts.bothFeet') : foot ? t('profile.facts.foot', { foot: savedValue(foot) }) : null,
  ];
  return parts.filter((x): x is string => Boolean(x));
}

/** "128 followers" and "96 following" (singular for one). */
export function followFacts(s: Pick<ProfileSummary, 'followers' | 'following'>): string[] {
  return [tCount('stats.profile.top.followers', s.followers), t('stats.profile.top.following', { n: s.following })];
}

/** The level bar's fill, 0–1. */
export function levelProgress(level: number | null): number {
  if (level === null || !Number.isFinite(level)) return 0;
  return Math.min(1, Math.max(0, level / LEVEL_MAX));
}

const hasChange = (change: number | null): change is number => change !== null && Math.round(change * 10) !== 0;

/** "of 10.0 · ▲0.2 this month"; the change is left out when there's none. */
export function levelRightLabel(change: number | null): string {
  const max = formatLevel(LEVEL_MAX);
  if (!hasChange(change)) return t('stats.profile.top.ofMax', { max });
  const arrow = change > 0 ? '▲' : '▼';
  return t('stats.profile.top.change', { max, arrow, change: formatLevel(Math.abs(change)) });
}

/** N4b-5c: what VoiceOver reads for it, "of 10.0 · up 0.2 this month". */
export function levelRightSpoken(change: number | null): string {
  const max = formatLevel(LEVEL_MAX);
  if (!hasChange(change)) return t('stats.profile.top.ofMax', { max });
  const key = change > 0 ? 'stats.profile.top.changeUpLabel' : 'stats.profile.top.changeDownLabel';
  return t(key, { max, change: formatLevel(Math.abs(change)) });
}

/** "2 G · 1 A", leaving out zeros; empty when both are zero. */
export function goalsAssistsLabel(goals: number, assists: number): string {
  return [
    goals > 0 ? t('stats.profile.recent.goals', { n: goals }) : null,
    assists > 0 ? t('stats.profile.recent.assists', { n: assists }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "Nuevo Campo · Sun": the venue and the weekday in Cyprus. */
export function recentGameWhere(g: Pick<ProfileRecentGame, 'venue_name' | 'kickoff_at'>): string {
  const day = formatDate(new Date(g.kickoff_at), { weekday: 'short', timeZone: 'Asia/Nicosia' });
  return [g.venue_name, day].filter(Boolean).join(' · ');
}

const ROLES = ['captain', 'player', 'substitute'];

/** "Captain · Limassol" for a My teams row. N4b-5c: the role (glossary) and
 *  the area in the language shown now; an unknown role as the server wrote it. */
export function teamSubtitle(role: string, city: string | null): string {
  const roleLabel = !role ? null : ROLES.includes(role) ? t(`profile.roles.${role}`) : role.charAt(0).toUpperCase() + role.slice(1);
  const area = city ? cityName(city) : null;
  if (roleLabel && area) return t('stats.profile.teams.roleCity', { role: roleLabel, city: area });
  return roleLabel ?? area ?? '';
}

/** The season tiles in image 19's order. Showed up is "–" until 3 games count. */
export function seasonTiles(s: ProfileSeason): { key: string; label: string; value: string }[] {
  return [
    { key: 'games', label: t('profile.stats.games'), value: String(s.games) },
    { key: 'goals', label: t('profile.stats.goals'), value: String(s.goals) },
    { key: 'assists', label: t('match.assists'), value: String(s.assists) },
    { key: 'rating', label: t('stats.profile.season.avgRating'), value: s.avgRating === null ? '–' : formatMatchRating(s.avgRating) },
    { key: 'wins', label: t('stats.profile.season.wins'), value: String(s.wins) },
    { key: 'motm', label: t('stats.profile.season.motm'), value: String(s.motm) },
    { key: 'totw', label: t('stats.profile.season.totw'), value: String(s.totw) },
    { key: 'showedUp', label: t('stats.profile.season.showedUp'), value: s.showedUpPct === null ? '–' : `${s.showedUpPct}%` },
  ];
}
