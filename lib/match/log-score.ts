// Logging after the game (S13B; docs/specs/match-record.md decision 1l,
// images 07–11): Score → Goals → Assists → Review, by a captain only. These
// rules decide what the screens show and when Continue works; the server
// (log_match_result, set_match_stats) checks every one of them again and
// decides who may log which side.
//
// No positions: a player is a circle on his side's half, whoever he is.
import type { AvatarKit } from '@/lib/avatar';
import { avatarKit } from '@/lib/avatar';
import { t } from '@/lib/i18n';
import { sideName } from '@/lib/match/side-name';
import type { MatchKind, MatchStatus, Side } from '@/lib/match/types';

/** 'shootout' (S10A): a drawn knockout tournament game's penalties, part of Score. */
export type LogStep = 'score' | 'shootout' | 'goals' | 'assists' | 'review';

/** The labels on the progress bar; the shootout sits under Score. */
export const LOG_STEPS: readonly LogStep[] = ['score', 'goals', 'assists', 'review'];

/** The progress bar's fill on each step (decided 22 November). */
export const STEP_PROGRESS: Record<LogStep, number> = { score: 0, shootout: 0, goals: 33, assists: 66, review: 100 };

const STEP_TITLE_KEYS: Record<LogStep, string> = {
  score: 'match.log.steps.score',
  shootout: 'match.log.steps.shootout',
  goals: 'match.log.steps.goals',
  assists: 'match.log.steps.assists',
  review: 'match.log.steps.review',
};

/** A step's title. N4b-5a: read when shown, in the language shown then. */
export const stepTitle = (step: LogStep): string => t(STEP_TITLE_KEYS[step]);

/** Under the other side's locked half. N4b-5a: read when shown. */
export const lockedLine = (): string => t('match.log.lockedLine');

export type Score = { a: number; b: number };

export type MatchLogPlayer = {
  playerId: string;
  profileId: string | null;
  name: string | null;
  guestName: string | null;
  side: Side;
  avatarStyle: string | null;
  avatarKitColour: string | null;
  avatarNumber: number | null;
  /** How the player is checked in: the venue's QR, venue staff, a captain, or not yet. */
  checkIn: 'qr' | 'venue' | 'captain' | null;
  /** Voted for Man of the Match: their check-in is used and can't be removed. */
  votedMotm: boolean;
};

export type SideStats = {
  players: { playerId: string; goals: number; assists: number; played?: boolean }[];
  ownGoals: number;
};

/** get_match_log. */
export type MatchLog = {
  matchId: string;
  status: MatchStatus;
  kind: MatchKind;
  kickoffAt: string;
  kickoffLocal: string;
  venueName: string | null;
  pitchName: string | null;
  sides: { side: Side; label: string; teamId: string | null }[];
  /** The sides the caller writes: both in a pickup he booked, his own in a named game, none for a player. */
  writableSides: Side[];
  canLog: boolean;
  /** Logging opens at the end of the match (decided by Panos, 30 November):
   *  while a captain must still wait, when it opens, as an instant and as
   *  Cyprus "HH:MM" ("Log the score from 17:00"); null otherwise. */
  logOpensAt: string | null;
  logOpensLocal: string | null;
  canCorrect: boolean;
  correctionsUntil: string | null;
  /** Captains may still tick players in or out (until the result deadline). */
  ticksOpen: boolean;
  /** The confirmed score. */
  score: Score | null;
  myEntry: Score | null;
  /** The other captain's score, only once the caller logged his own. */
  theirEntry: Score | null;
  tries: number;
  maxTries: number;
  players: MatchLogPlayer[];
  stats: Partial<Record<Side, SideStats>>;
};

/** goals and assists per player (match_players id), for one side. */
export type Tally = Record<string, number>;

export type Draft = {
  score: Score;
  goals: Record<Side, Tally>;
  assists: Record<Side, Tally>;
  ownGoals: Record<Side, number>;
  /** Players the captain marked "Didn't play" (match_players ids). */
  out: Record<string, true>;
};

export const SIDES: readonly Side[] = ['a', 'b'];

export const otherSide = (side: Side): Side => (side === 'a' ? 'b' : 'a');

export function sideLabel(log: Pick<MatchLog, 'sides'>, side: Side): string {
  // Bug hunt 12 Dec (bug 18): a pickup's stored "Bibs" / "Non-bibs" in the app's language.
  const stored = log.sides.find((one) => one.side === side)?.label;
  return stored !== undefined ? sideName(stored) : side === 'a' ? t('match.sides.a') : t('match.sides.b');
}

export function playerName(p: Pick<MatchLogPlayer, 'name' | 'guestName'>): string {
  return p.name ?? p.guestName ?? t('match.player');
}

export function playerKit(p: MatchLogPlayer): AvatarKit | null {
  return avatarKit({ avatar_style: p.avatarStyle, avatar_kit_colour: p.avatarKitColour, avatar_number: p.avatarNumber });
}

export function sidePlayers(log: Pick<MatchLog, 'players'>, side: Side): MatchLogPlayer[] {
  return log.players.filter((p) => p.side === side);
}

/** One captain writes both sides (a pickup he booked): his Confirm is final. */
export const singleCaptain = (log: Pick<MatchLog, 'writableSides'>) => log.writableSides.length === 2;

/** The draft the screens start from: the confirmed score, or the caller's last score, with the stats logged so far. */
export function draftFrom(log: MatchLog): Draft {
  const score = log.score ?? log.myEntry ?? { a: 0, b: 0 };
  const draft: Draft = {
    score: { ...score },
    goals: { a: {}, b: {} },
    assists: { a: {}, b: {} },
    ownGoals: { a: 0, b: 0 },
    out: {},
  };
  // Once he has saved, a player of his sides without a check-in is one he
  // marked "Didn't play"; the first time, everyone played.
  if (log.myEntry || log.score) {
    for (const p of log.players) {
      if (log.writableSides.includes(p.side) && p.profileId !== null && p.checkIn === null) draft.out[p.playerId] = true;
    }
  }
  for (const side of SIDES) {
    const stats = log.stats[side];
    if (!stats) continue;
    draft.ownGoals[side] = stats.ownGoals;
    for (const p of stats.players) {
      if (p.goals > 0) draft.goals[side][p.playerId] = p.goals;
      if (p.assists > 0) draft.assists[side][p.playerId] = p.assists;
    }
  }
  return draft;
}

const sum = (tally: Tally) => Object.values(tally).reduce((total, n) => total + n, 0);

/** A side's goals as logged, own goals included. */
export const goalsLogged = (draft: Draft, side: Side) => sum(draft.goals[side]) + draft.ownGoals[side];

export const assistsLogged = (draft: Draft, side: Side) => sum(draft.assists[side]);

/** Continue on Goals: every side the caller logs adds up exactly to its score. */
export function goalsComplete(draft: Draft, sides: readonly Side[]): boolean {
  return sides.every((side) => goalsLogged(draft, side) === draft.score[side]);
}

/** Assists are optional, never more than the side's goals. */
export function assistsValid(draft: Draft, sides: readonly Side[]): boolean {
  return sides.every((side) => assistsLogged(draft, side) <= draft.score[side]);
}

export function setScore(draft: Draft, side: Side, value: number): Draft {
  return { ...draft, score: { ...draft.score, [side]: Math.max(0, Math.floor(value)) } };
}

function bump(tally: Tally, playerId: string, delta: number): Tally {
  const next = { ...tally };
  const value = Math.max(0, (next[playerId] ?? 0) + delta);
  if (value === 0) delete next[playerId];
  else next[playerId] = value;
  return next;
}

export const isOut = (draft: Draft, playerId: string) => draft.out[playerId] === true;

/**
 * Whether the captain sees "Didn't play" on this player (decision 1l): a
 * player of a side he logs, not a guest, not checked in by the venue's QR or
 * staff, who hasn't voted for Man of the Match, while ticks are open. The
 * server checks every one of these again.
 */
export function canTogglePlayed(log: Pick<MatchLog, 'writableSides' | 'ticksOpen'>, player: MatchLogPlayer): boolean {
  return (
    log.ticksOpen &&
    log.writableSides.includes(player.side) &&
    player.profileId !== null &&
    player.checkIn !== 'qr' &&
    player.checkIn !== 'venue' &&
    !player.votedMotm
  );
}

/** "Didn't play" on or off; marking a player out clears their goals and assists. */
export function togglePlayed(draft: Draft, side: Side, playerId: string): Draft {
  if (isOut(draft, playerId)) {
    const out = { ...draft.out };
    delete out[playerId];
    return { ...draft, out };
  }
  const goals = { ...draft.goals[side] };
  const assists = { ...draft.assists[side] };
  delete goals[playerId];
  delete assists[playerId];
  return {
    ...draft,
    out: { ...draft.out, [playerId]: true },
    goals: { ...draft.goals, [side]: goals },
    assists: { ...draft.assists, [side]: assists },
  };
}

/** + adds a goal only while the side has goals left to log, never for a player who didn't play; − never below 0. */
export function changeGoals(draft: Draft, side: Side, playerId: string, delta: 1 | -1): Draft {
  if (delta > 0 && (isOut(draft, playerId) || goalsLogged(draft, side) >= draft.score[side])) return draft;
  return { ...draft, goals: { ...draft.goals, [side]: bump(draft.goals[side], playerId, delta) } };
}

export function changeOwnGoals(draft: Draft, side: Side, delta: 1 | -1): Draft {
  if (delta > 0 && goalsLogged(draft, side) >= draft.score[side]) return draft;
  return { ...draft, ownGoals: { ...draft.ownGoals, [side]: Math.max(0, draft.ownGoals[side] + delta) } };
}

export function changeAssists(draft: Draft, side: Side, playerId: string, delta: 1 | -1): Draft {
  if (delta > 0 && (isOut(draft, playerId) || assistsLogged(draft, side) >= draft.score[side])) return draft;
  return { ...draft, assists: { ...draft.assists, [side]: bump(draft.assists[side], playerId, delta) } };
}

/**
 * Whether the caller must log his sides' goals and assists in this pass.
 * Always the first time, and in a correction. After a mismatch, only when
 * his own side's score changed: changing only the other side's keeps them.
 */
export function needsStats(log: MatchLog, draft: Draft): boolean {
  if (log.canCorrect || singleCaptain(log) || !log.myEntry) return true;
  const own = log.writableSides[0];
  return own !== undefined && draft.score[own] !== log.myEntry[own];
}

/** The steps of this pass, in order. `knockout` (S10A): a tournament
 *  knockout game, where a level score adds the shootout after Score. */
export function stepsFor(log: MatchLog, draft: Draft, knockout = false): LogStep[] {
  // A correction: a lone captain can fix the score too (decided 25 November);
  // two captains' agreed score is final.
  const steps: LogStep[] = log.canCorrect
    ? singleCaptain(log)
      ? ['score', 'goals', 'assists', 'review']
      : ['goals', 'assists', 'review']
    : needsStats(log, draft)
      ? ['score', 'goals', 'assists', 'review']
      : ['score', 'review'];
  if (knockout && draft.score.a === draft.score.b && steps[0] === 'score') steps.splice(1, 0, 'shootout');
  return steps;
}

/** A shootout always has a winner (decision 1o); the server checks the rest. */
export function shootoutValid(pens: Score): boolean {
  return pens.a >= 0 && pens.b >= 0 && pens.a !== pens.b;
}

/**
 * What log_match_result and set_match_stats take for the caller's sides:
 * every player of the side with their goals, assists and whether they
 * played (decision 1l), and the own goals.
 */
export function toStatsPayload(
  log: Pick<MatchLog, 'players'>,
  draft: Draft,
  sides: readonly Side[]
): Partial<Record<Side, SideStats>> {
  const payload: Partial<Record<Side, SideStats>> = {};
  for (const side of sides) {
    const ids = log.players.filter((p) => p.side === side).map((p) => p.playerId);
    payload[side] = {
      players: [...ids].sort().map((playerId) => ({
        playerId,
        goals: draft.goals[side][playerId] ?? 0,
        assists: draft.assists[side][playerId] ?? 0,
        played: !isOut(draft, playerId),
      })),
      ownGoals: draft.ownGoals[side],
    };
  }
  return payload;
}

export type ReviewLine = { name: string; count: number };

export type ReviewSide = {
  side: Side;
  label: string;
  /** False for a side the caller doesn't log: its score only. */
  logged: boolean;
  goals: ReviewLine[];
  goalsTotal: number;
  assists: ReviewLine[];
  assistsTotal: number;
};

function lines(log: MatchLog, tally: Tally): ReviewLine[] {
  return log.players
    .filter((p) => (tally[p.playerId] ?? 0) > 0)
    .map((p) => ({ name: playerName(p), count: tally[p.playerId] }))
    .sort((x, y) => y.count - x.count || x.name.localeCompare(y.name));
}

/** The review: each scorer with their goals, each assister with their assists. Text only. */
export function reviewSides(log: MatchLog, draft: Draft): ReviewSide[] {
  return SIDES.map((side) => {
    const logged = log.writableSides.includes(side);
    const goals = logged ? lines(log, draft.goals[side]) : [];
    if (logged && draft.ownGoals[side] > 0) goals.push({ name: t('match.ownGoal'), count: draft.ownGoals[side] });
    return {
      side,
      label: sideLabel(log, side),
      logged,
      goals,
      goalsTotal: logged ? goalsLogged(draft, side) : 0,
      assists: logged ? lines(log, draft.assists[side]) : [],
      assistsTotal: logged ? assistsLogged(draft, side) : 0,
    };
  });
}

/** Which side won the draft's score, or null for a draw. */
export function winner(score: Score): Side | null {
  if (score.a === score.b) return null;
  return score.a > score.b ? 'a' : 'b';
}

export const sameScore = (x: Score | null, y: Score | null) => x !== null && y !== null && x.a === y.a && x.b === y.b;

/** Two captains logged different scores: the caller can change his (decided 22 November). */
export const scoresDiffer = (log: Pick<MatchLog, 'myEntry' | 'theirEntry'>) =>
  log.myEntry !== null && log.theirEntry !== null && !sameScore(log.myEntry, log.theirEntry);

/** He logged; the other captain hasn't yet. */
export const waitingForOther = (log: MatchLog) =>
  log.canLog && !singleCaptain(log) && log.myEntry !== null && log.theirEntry === null;

/** Tries left before the match is disputed. */
export const triesLeft = (log: Pick<MatchLog, 'tries' | 'maxTries'>) => Math.max(0, log.maxTries - log.tries);

/**
 * Where a side's players stand on the pitch, by row: one in front of the
 * goal, the rest two by two. Only a picture: no positions are logged.
 */
export function pitchRows<T>(players: T[]): T[][] {
  if (players.length === 0) return [];
  const [first, ...rest] = players;
  const rows: T[][] = [];
  for (let i = 0; i < rest.length; i += 2) rows.push(rest.slice(i, i + 2));
  return [[first], ...rows];
}

/** "3 of 4": the side's goals logged out of its score. */
export const goalsCounter = (draft: Draft, side: Side) =>
  t('match.log.goalsCounter', { logged: goalsLogged(draft, side), score: draft.score[side] });

/** "2 of up to 3 · optional". */
export const assistsCounter = (draft: Draft, side: Side) =>
  t('match.log.assistsCounter', { logged: assistsLogged(draft, side), score: draft.score[side] });
