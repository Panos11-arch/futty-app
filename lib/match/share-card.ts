// A6 and A6b share cards (docs/specs/05-product.md section 6): what each card
// shows, taken unchanged from the server. Nothing here is computed: no
// counting goals, no deciding a winner, no picking a team.
// - Result and man of the match: get_match_page. Only a confirmed match with
//   a score (not a forfeit) has a card.
// - Hat-trick: the scorer's own goal count from get_match_log (the server
//   counts match_goals), shown only to that player, at 3 or more.
// - Team of the Week: the team and its players as the server picked and
//   placed them; names already follow A5 (first name only for under-18s).
import genMatrix from 'react-native-qrcode-svg/src/genMatrix';
import transformMatrixIntoPath from 'react-native-qrcode-svg/src/transformMatrixIntoPath';

import { totwAreaText } from '@/lib/match/area-name';
import { t } from '@/lib/i18n';
import { formatMatchWhen } from '@/lib/match/format';
import type { MatchLog } from '@/lib/match/log-score';
import { playedMatch, playerName, sideOf, type MatchPage } from '@/lib/match/page';
import { weekRangeLabel, type TeamOfTheWeek, type TeamOfTheWeekPlayer, type TeamSlot } from '@/lib/match/stats-api';
import type { Side } from '@/lib/match/types';

/** What every card's "Book on Futty" QR opens. */
export const BOOK_ON_FUTTY_URL = 'https://futty.app';

/** The QR for BOOK_ON_FUTTY_URL as one path, `size` units square (react-native-qrcode-svg's own encoding). */
export function bookQr(size: number): { path: string; cellSize: number } {
  return transformMatrixIntoPath(genMatrix(BOOK_ON_FUTTY_URL, 'M'), size);
}

/** A venue's Instagram as entered ("@name", "name" or a profile link) → "name"; null when it isn't a handle. */
export function instagramHandle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let handle = raw.trim();
  const link = handle.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)\/?(?:[?#].*)?$/i);
  if (link) handle = link[1];
  handle = handle.replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(handle) ? handle : null;
}

/** A side's team, for its avatar on the result card; null for a side with no team (a pickup). */
export type ShareCardTeam = { kitColour: string | null };

export type ShareCardSide = { label: string; score: number; scorers: string[]; team: ShareCardTeam | null };

export type ShareCardData = {
  matchId: string;
  a: ShareCardSide;
  b: ShareCardSide;
  /** Every tied winner; empty until voting has closed. */
  motm: string[];
  venue: string | null;
  /** For the venue's Instagram handle. */
  venueId: string | null;
  /** Cyprus time, "Sat 14 Nov · 19:00". */
  date: string;
};

/** Android bug hunt 12 Dec (bug 29): one line per scorer, in the order of
 *  their first goal, «Name ×2» from two goals; own goals are one line too.
 *  Players are told apart by id, so two players with one name stay two. */
function scorerLines(goals: MatchPage['goals']): string[] {
  const tally = new Map<string, { name: string; count: number }>();
  for (const g of goals) {
    const key = g.scorer ? `p:${g.scorer.playerId}` : 'own';
    const row = tally.get(key);
    if (row) row.count += 1;
    else tally.set(key, { name: playerName(g.scorer), count: 1 });
  }
  return [...tally.values()].map(({ name, count }) => (count > 1 ? t('match.share.scorerTimes', { name, goals: count }) : name));
}

export function shareCardData(page: MatchPage): ShareCardData | null {
  if (!playedMatch(page)) return null;
  const a = sideOf(page, 'a');
  const b = sideOf(page, 'b');
  if (a.score === null || b.score === null) return null;
  const scorers = (side: Side) => scorerLines(page.goals.filter((g) => g.side === side));
  const team = (s: { teamId: string | null; kitColour?: string | null }) => (s.teamId ? { kitColour: s.kitColour ?? null } : null);
  return {
    matchId: page.matchId,
    a: { label: a.label, score: a.score, scorers: scorers('a'), team: team(a) },
    b: { label: b.label, score: b.score, scorers: scorers('b'), team: team(b) },
    motm: page.motm.map((p) => playerName(p)),
    venue: page.venue?.name ?? null,
    venueId: page.venue?.id ?? null,
    date: formatMatchWhen(page.kickoffAt),
  };
}

export const canShareMotm = (data: ShareCardData) => data.motm.length > 0;

/** A hat-trick starts at this many goals in one match. */
export const HAT_TRICK_GOALS = 3;

export type HatTrickCardData = {
  matchId: string;
  name: string;
  /** The server's count for this player. */
  goals: number;
  a: { label: string; score: number };
  b: { label: string; score: number };
  venue: string | null;
  venueId: string | null;
  date: string;
};

/**
 * The viewer's own hat-trick card: he is a player in the match, his row is in
 * get_match_log's stats for his side, and the server counted 3+ goals there.
 * Anyone else (another viewer, a guest, a player not in the stats) gets null.
 */
export function hatTrickCardData(page: MatchPage, log: MatchLog | null, viewerId: string | null): HatTrickCardData | null {
  const card = shareCardData(page);
  if (!card || !log || !viewerId || log.matchId !== page.matchId) return null;
  const me = log.players.find((p) => p.profileId === viewerId);
  if (!me) return null;
  const row = log.stats[me.side]?.players.find((p) => p.playerId === me.playerId);
  if (!row || row.goals < HAT_TRICK_GOALS) return null;
  return {
    matchId: card.matchId,
    name: playerName(me),
    goals: row.goals,
    a: { label: card.a.label, score: card.a.score },
    b: { label: card.b.label, score: card.b.score },
    venue: card.venue,
    venueId: card.venueId,
    date: card.date,
  };
}

type TotwTeam = Pick<TeamOfTheWeek, 'format' | 'week_start' | 'area' | 'area_key' | 'area_name'>;
type TotwPlayer = Pick<TeamOfTheWeekPlayer, 'profile_id' | 'name' | 'slot' | 'sort'>;

/** The keeper first, then the server's lines back to front. */
const SLOT_ORDER: TeamSlot[] = ['gk', 'def', 'mid', 'fwd'];

export type TotwTeamCardData = {
  format: string;
  /** "16–22 Nov". */
  week: string;
  area: string;
  /** For the venue's Instagram handle: a venue's team only. */
  venueId: string | null;
  /** Names per line, in the server's order; empty lines left out. */
  rows: string[][];
};

const venueOf = (team: TotwTeam) => (team.area === 'venue' ? team.area_key : null);

export function totwTeamCardData(team: TotwTeam | null, players: TotwPlayer[]): TotwTeamCardData | null {
  if (!team || players.length === 0) return null;
  const sorted = [...players].sort((x, y) => x.sort - y.sort);
  const rows = SLOT_ORDER.map((slot) => sorted.filter((p) => p.slot === slot).map((p) => p.name)).filter((r) => r.length > 0);
  return { format: team.format, week: weekRangeLabel(team.week_start), area: totwAreaText(team), venueId: venueOf(team), rows };
}

export type TotwPlayerCardData = { name: string; format: string; week: string; area: string; venueId: string | null };

/** "I made Team of the Week": only for a player the server picked. */
export function totwPlayerCardData(team: TotwTeam | null, players: TotwPlayer[], viewerId: string | null): TotwPlayerCardData | null {
  if (!team || !viewerId) return null;
  const me = players.find((p) => p.profile_id === viewerId);
  if (!me) return null;
  return { name: me.name, format: team.format, week: weekRangeLabel(team.week_start), area: totwAreaText(team), venueId: venueOf(team) };
}
