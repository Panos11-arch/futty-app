// S7: what the Community feed cards say, from the server's rows
// (lib/community.ts). Times in Cyprus time. No amounts here.

import type { IconSymbolName } from '@/components/ui/icon-mapping';
import { cityLabel, cyprusDayTime, dayTitle, levelText } from '@/lib/find-match';
import type { FeedCursor, FeedItem, MatchResultItem, SquadPostItem } from '@/lib/community';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { formatScore, scoreSpeech } from '@/lib/match/score-format';
import { sideName } from '@/lib/match/side-name';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** "now", "5 min", "2 h", "1 d", "3 w"; in Greek the Notifications inbox's
 *  short units (N4b-2: τώρα, λ, ώ, ημ, εβδ). */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const ms = Math.max(0, now.getTime() - new Date(iso).getTime());
  if (ms < MINUTE) return t('community.feed.ago.now');
  if (ms < HOUR) return t('community.feed.ago.minutes', { n: Math.floor(ms / MINUTE) });
  if (ms < DAY) return t('community.feed.ago.hours', { n: Math.floor(ms / HOUR) });
  if (ms < WEEK) return t('community.feed.ago.days', { n: Math.floor(ms / DAY) });
  return t('community.feed.ago.weeks', { n: Math.floor(ms / WEEK) });
}

/** "1 spot", "3 spots"; null when the server gives none (closed, opposition). */
export function spotsLabel(spots: number | null): string | null {
  if (spots === null || spots === undefined) return null;
  return tCount('community.feed.spots', spots);
}

/** The line under the name: "Looking for players · 4 h". */
export function postSubtitle(item: Pick<SquadPostItem, 'post_type' | 'sort_at'>, now: Date = new Date()): string {
  const time = timeAgo(item.sort_at, now);
  return item.post_type === 'opposition'
    ? t('community.feed.lookingForOpposition', { time })
    : t('community.feed.lookingForPlayers', { time });
}

export function resultSubtitle(item: Pick<MatchResultItem, 'sort_at'>, now: Date = new Date()): string {
  return t('community.feed.matchResult', { time: timeAgo(item.sort_at, now) });
}

/** "Tomorrow 20:00", "Today 18:30", "Friday 27 Nov 19:00" (Cyprus time). */
function whenText(iso: string, now: Date): string {
  const today = cyprusDayTime(now.toISOString()).day;
  const { day, time } = cyprusDayTime(iso);
  return `${dayTitle(day, today)} ${time}`;
}

export type PostChipKey = 'spots' | 'level' | 'place' | 'city' | 'when' | 'format';
export type PostChip = { key: PostChipKey; label: string; icon: IconSymbolName };

/** The post's facts as chips, not a sentence (community polish, 30
 *  November): "9 spots", "Level 8.0", "E2E Arena", "Nicosia",
 *  "Tomorrow 20:00", "5-a-side" (one fact each, R2). A fact the server doesn't give has no chip. */
export function postChips(
  item: Pick<
    SquadPostItem,
    'post_type' | 'spots' | 'format' | 'scheduled_at' | 'venue_name' | 'venue_city' | 'level_min' | 'level_max'
  >,
  now: Date = new Date(),
): PostChip[] {
  const chips: PostChip[] = [];
  const spots = item.post_type === 'players' ? spotsLabel(item.spots) : null;
  if (spots) chips.push({ key: 'spots', label: spots, icon: 'person.2.fill' });
  const level = levelText(item.level_min, item.level_max);
  if (level) chips.push({ key: 'level', label: level, icon: 'star' });
  if (item.venue_name) chips.push({ key: 'place', label: item.venue_name, icon: 'mappin.and.ellipse' });
  if (item.venue_city) chips.push({ key: 'city', label: cityLabel(item.venue_city), icon: 'building.2.fill' });
  chips.push({ key: 'when', label: whenText(item.scheduled_at, now), icon: 'calendar' });
  if (item.format) chips.push({ key: 'format', label: gameFormatLabel(item.format), icon: 'sportscourt.fill' });
  return chips;
}

/** The middle of the score panel: "3 : 2", or "Forfeit" when one side forfeited. */
export function scoreText(item: Pick<MatchResultItem, 'side_a_score' | 'side_b_score' | 'forfeit_side'>): string {
  if (item.forfeit_side) return t('community.feed.forfeit');
  // A side nobody logged shows "–", never 0 (decided by Panos, 4 December).
  return formatScore(item.side_a_score, item.side_b_score);
}

/** The longest pair of last words kept on one line: longer ones would split
 *  inside a word in a result card's narrow column. */
const KEEP_MAX = 10;

/** "E2E Android 1 FC" with a non-breaking space before "FC", so "1 FC" stays together. */
export function keepLastWords(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return words.join('');
  const pair = words.slice(-2).join('\u00a0');
  return [...words.slice(0, -2), pair.length <= KEEP_MAX ? pair : words.slice(-2).join(' ')].join(' ');
}

/** Who won, for the bold name: null for a draw or a missing score. The side that forfeits loses. */
export function winnerSide(
  item: Pick<MatchResultItem, 'side_a_score' | 'side_b_score' | 'forfeit_side'>,
): 'a' | 'b' | null {
  if (item.forfeit_side) return item.forfeit_side === 'a' ? 'b' : 'a';
  const { side_a_score: a, side_b_score: b } = item;
  if (a === null || b === null || a === b) return null;
  return a > b ? 'a' : 'b';
}

/** What VoiceOver reads for the score panel. */
export function scoreLabel(
  item: Pick<MatchResultItem, 'side_a_label' | 'side_b_label' | 'side_a_score' | 'side_b_score' | 'forfeit_side'>,
): string {
  if (item.forfeit_side) {
    const winner = sideName(item.forfeit_side === 'a' ? item.side_b_label : item.side_a_label);
    return t('community.feed.wonByForfeit', { name: winner });
  }
  // A side nobody logged: the names only, never a 0 the screen doesn't show (my call).
  const a = sideName(item.side_a_label);
  const b = sideName(item.side_b_label);
  if (item.side_a_score === null || item.side_b_score === null) return `${a}, ${b}`;
  return scoreSpeech(a, item.side_a_score, item.side_b_score, b);
}

export function feedKey(item: Pick<FeedItem, 'kind' | 'item_id'>): string {
  return `${item.kind}:${item.item_id}`;
}

/** Where the next page starts: after the last row. */
export function nextCursor(items: Pick<FeedItem, 'sort_at' | 'item_id'>[]): FeedCursor | null {
  const last = items[items.length - 1];
  return last ? { at: last.sort_at, id: last.item_id } : null;
}

/** A new page appended, without repeats. */
export function mergePages<T extends Pick<FeedItem, 'kind' | 'item_id'>>(current: T[], incoming: T[]): T[] {
  const seen = new Set(current.map(feedKey));
  return [...current, ...incoming.filter((item) => !seen.has(feedKey(item)))];
}

/** Where "Open post" on my own post goes. Lives in find-match (Find a match
 *  cards use it too), which this file already imports from. */
export { ownPostHref } from '@/lib/find-match';
