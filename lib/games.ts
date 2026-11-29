// G1: Futty Games (decided 22 November 2026). Daily football mini games,
// points only. G1 Guess the player; G2 Career path (a footballer's clubs in
// order, one at a time; decided by Dimitris, 28 November 2026). The server (supabase/migrations/20261128205607_match_g1_games.sql)
// picks one puzzle per game per Cyprus day for everyone, checks every guess
// and keeps the answer until the play is finished; the app only shows what
// it returns and never sends a time, a result or a life count.
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { type Footballer, type Position, yearsActive } from '@/lib/dream-teams';
import { supabase } from '@/lib/supabase';

export type GameStatus = 'play' | 'playing' | 'won' | 'lost';

export type GameSummary = {
  id: string;
  title: string;
  subtitle: string;
  /** False when there's no puzzle today (no footballers yet). */
  available: boolean;
  status: GameStatus;
  /** Null with unlimited lives (Premium Plus). */
  livesLeft: number | null;
};

export type GamesToday = {
  day: string;
  resetsAt: string;
  livesPerDay: number;
  unlimitedLives: boolean;
  streak: number;
  playedToday: boolean;
  games: GameSummary[];
};

export type Clue =
  | { kind: 'position'; value: Position }
  | { kind: 'active'; value: { from: number | null; to: number | null } }
  | { kind: 'born'; value: number }
  | { kind: 'shirt'; value: string[] }
  | { kind: 'nationality'; value: string }
  | { kind: 'initial'; value: string }
  /** Career path: one club of the career, in order, with its years. */
  | { kind: 'club'; value: { name: string; from: number | null; to: number | null } };

export type GamePlay = {
  gameId: string;
  day: string;
  status: Exclude<GameStatus, 'play'>;
  clues: Clue[];
  cluesShown: number;
  cluesTotal: number;
  guesses: Footballer[];
  unlimitedLives: boolean;
  livesPerDay: number;
  livesLeft: number | null;
  /** Only once the play is finished. */
  answer: Footballer | null;
};

export type YesterdayAnswer = {
  gameId: string;
  title: string;
  day: string;
  answer: Footballer;
  yourStatus: Exclude<GameStatus, 'play'> | null;
};

export const GUESS_PLAYER = 'guess_player';
export const CAREER_PATH = 'career_path';

/** The route of each game the app can play; others stay off the hub. */
export const GAME_ROUTES: Record<string, '/games/guess-the-player' | '/games/career-path'> = {
  [GUESS_PLAYER]: '/games/guess-the-player',
  [CAREER_PATH]: '/games/career-path',
};

const POSITION_NAMES: Record<Position, string> = {
  GK: 'Goalkeeper',
  DEF: 'Defender',
  MID: 'Midfielder',
  FWD: 'Forward',
};

/** A clue's label and value. Flag colours are drawn, so their value is empty. */
export function clueText(clue: Clue): { label: string; value: string } {
  switch (clue.kind) {
    case 'position':
      return { label: 'Position', value: POSITION_NAMES[clue.value] ?? clue.value };
    case 'active':
      return { label: 'Years active', value: yearsActive(clue.value.from, clue.value.to) ?? '' };
    case 'born':
      return { label: 'Born', value: String(clue.value) };
    case 'shirt':
      return { label: 'Flag colours', value: '' };
    case 'nationality':
      return { label: 'Nationality', value: clue.value };
    case 'initial':
      return { label: 'First letter', value: clue.value };
    case 'club':
      return { label: clue.value.name, value: yearsActive(clue.value.from, clue.value.to) ?? '' };
  }
}

/** "Clue 2 of 6" (Guess the player), "Club 3 of 9" (Career path). */
export function clueCountText(gameId: string, shown: number, total: number): string {
  return `${gameId === CAREER_PATH ? 'Club' : 'Clue'} ${shown} of ${total}`;
}

export function streakText(days: number): string {
  return `Streak ${days} ${days === 1 ? 'day' : 'days'}`;
}

export function livesText(livesLeft: number | null, livesPerDay: number): string {
  return livesLeft === null ? 'Unlimited lives' : `${livesLeft} of ${livesPerDay} lives`;
}

/** "Resets 00:00": when today's games end, in Cyprus time. */
export function resetsText(resetsAt: string): string | null {
  const at = new Date(resetsAt);
  if (Number.isNaN(at.getTime())) return null;
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: CYPRUS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
  return `Resets ${time}`;
}

export function gameButton(status: GameStatus): { label: string; done: boolean } {
  if (status === 'play') return { label: 'Play', done: false };
  if (status === 'playing') return { label: 'Continue', done: false };
  return { label: 'Done', done: true };
}

/** One line: what happened and what to do (spec 15, errors). */
export function gamesErrorMessage(message: string): string {
  if (message.includes('already_played')) return 'You played this today. Come back tomorrow.';
  if (message.includes('already_guessed')) return 'You guessed that player. Pick another.';
  if (message.includes('unknown_footballer')) return 'Player not found. Pick another.';
  if (message.includes('no_puzzle')) return 'No game today. Try again later.';
  if (message.includes('not_started')) return 'Game not started. Tap Play.';
  if (message.includes('too_young')) return 'Your account is locked. Contact support.';
  return 'Something went wrong. Try again.';
}

// ---- Server --------------------------------------------------------------------

export type Result<T> = { data: T; error: null } | { data: null; error: string };

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<Result<T>> {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return { data: null, error: gamesErrorMessage(error.message ?? '') };
    return { data: data as T, error: null };
  } catch {
    return { data: null, error: gamesErrorMessage('') };
  }
}

export function fetchGamesToday() {
  return call<GamesToday>('games_today');
}

export async function fetchGamesYesterday(): Promise<Result<YesterdayAnswer[]>> {
  const result = await call<YesterdayAnswer[] | null>('games_yesterday');
  return result.error !== null ? result : { data: result.data ?? [], error: null };
}

/** Your play today, or null before you start. */
export function fetchGameState(gameId: string) {
  return call<GamePlay | null>('game_state', { p_game_id: gameId });
}

export function startGame(gameId: string) {
  return call<GamePlay>('game_start', { p_game_id: gameId });
}

export function nextClue(gameId: string) {
  return call<GamePlay>('game_next_clue', { p_game_id: gameId });
}

export function guessGame(gameId: string, footballerId: string) {
  return call<GamePlay>('game_guess', { p_game_id: gameId, p_footballer_id: footballerId });
}
