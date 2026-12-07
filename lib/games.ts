// G1: Futty Games (decided 22 November 2026). Daily football mini games,
// points only. G1 Guess the player; G2 Career path (a footballer's clubs in
// order, one at a time; decided by Dimitris, 28 November 2026); G3 Grid (3
// clubs × 3 nations, one footballer a square) and Quiz (10 questions, 4
// options; decided by Dimitris, 29 November 2026). The server (supabase/migrations/20261128205607_match_g1_games.sql)
// picks one puzzle per game per Cyprus day for everyone, checks every guess
// and keeps the answer until the play is finished; the app only shows what
// it returns and never sends a time, a result or a life count.
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { type Footballer, type Position, yearsActive } from '@/lib/dream-teams';
import { supabase } from '@/lib/supabase';
import { dateFormat } from '@/lib/i18n/format';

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
  /** G5: lost, the answer held while a reward video could bring it back (G4b). */
  held?: boolean;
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
  /** Career path: one club of the career, in order, with its years (and,
   *  Futty Games v2, its badge: id, short name, colours). */
  | {
      kind: 'club';
      value: { name: string; from: number | null; to: number | null; clubId?: string; shortName?: string; colours?: string[] };
    };

/** G3 Grid: a row (always a club) or a column (a nation, or a position).
 *  Futty Games v2: a club's short name and colours, a nation's flag code. */
export type GridCategory = {
  kind: 'club' | 'nation' | 'position';
  id: string;
  name: string;
  shortName?: string;
  colours?: string[];
  code?: string | null;
};

export type GridState = {
  rows: GridCategory[];
  cols: GridCategory[];
  /** Squares 0..8, left to right, top to bottom. */
  cells: (Footballer | null)[];
  filled: number;
  /** Once finished: an answer for each empty square (null for a filled one). */
  solutions: (Footballer | null)[] | null;
};

export type QuizKind = 'nationality' | 'position' | 'born' | 'club' | 'first_club' | 'nation_player' | 'club_player';

export type QuizQuestion = {
  kind: QuizKind;
  /** A footballer, a nation or a club, by name. */
  subject: { name: string };
  options: string[];
  /** Your option, once answered. */
  chosen: number | null;
  /** The right option, once answered (all of them once finished). */
  answer: number | null;
};

export type QuizState = {
  total: number;
  answered: number;
  score: number;
  /** Answered ones, then the current one; all of them once finished. */
  questions: QuizQuestion[];
};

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
  /** Only once the play is finished (held while a video could still bring it back, G4b). */
  answer: Footballer | null;
  /** G4b: the player tapped Show answer. */
  answerShown?: boolean;
  /** G4b: reward videos; null with unlimited lives (Premium Plus). */
  reward?: RewardState | null;
  /** G3: Grid only. */
  grid?: GridState | null;
  /** G3: Quiz only. */
  quiz?: QuizState | null;
};

/** G4b: canWatch only while the play is lost and a video could bring it back. */
export type RewardState = { canWatch: boolean; usedToday: number; perDay: number };

export type YesterdayAnswer = {
  gameId: string;
  title: string;
  day: string;
  answer: Footballer;
  yourStatus: Exclude<GameStatus, 'play'> | null;
};

export const GUESS_PLAYER = 'guess_player';
export const CAREER_PATH = 'career_path';
export const GRID = 'grid';
export const QUIZ = 'quiz';
/** Futty Games v2: the Grid for two (not a daily game; never on the leaderboard). */
export const GRID_DUO_ROUTE = '/games/grid-duo';

export type GameRoute = '/games/guess-the-player' | '/games/career-path' | '/games/grid' | '/games/quiz';

/** The route of each game the app can play; others stay off the hub. */
export const GAME_ROUTES: Record<string, GameRoute> = {
  [GUESS_PLAYER]: '/games/guess-the-player',
  [CAREER_PATH]: '/games/career-path',
  [GRID]: '/games/grid',
  [QUIZ]: '/games/quiz',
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
      return { label: clue.value.shortName ?? clue.value.name, value: yearsActive(clue.value.from, clue.value.to) ?? '' };
  }
}

/** "Clue 2 of 6" (Guess the player), "Club 3 of 9" (Career path). */
export function clueCountText(gameId: string, shown: number, total: number): string {
  return `${gameId === CAREER_PATH ? 'Club' : 'Clue'} ${shown} of ${total}`;
}

/** A Grid row or column in words: a club by its short name ("Real Madrid",
 *  never "Real Madrid Club de Fútbol"), a nation by name, a position in full. */
export function categoryText(category: GridCategory): string {
  if (category.kind === 'position') return POSITION_NAMES[category.id as Position] ?? category.name;
  if (category.kind === 'club') return category.shortName ?? category.name;
  return category.name;
}

/** A Grid header's label (SofaScore-style): a position short (GK, DEF, MID,
 *  FWD), anything else as categoryText. */
export function categoryShortText(category: GridCategory): string {
  return category.kind === 'position' && category.id in POSITION_NAMES ? category.id : categoryText(category);
}

/** The name the games show: "Ronaldo (Brazil)" when two share a name. */
export function footballerName(footballer: Pick<Footballer, 'name' | 'displayName'>): string {
  return footballer.displayName ?? footballer.name;
}

/** A club badge's two colours from the server's (one: twice; none: null,
 *  and ClubBadge picks its own). */
export function badgeColours(colours: string[] | undefined): readonly [string, string] | null {
  if (!colours || colours.length === 0) return null;
  return [colours[0], colours[1] ?? colours[0]];
}

export function gridFilledText(filled: number): string {
  return `${filled} of 9`;
}

/** VoiceOver: row, column, then who is in the square. */
export function gridSquareLabel(row: GridCategory, col: GridCategory, name: string | null): string {
  return `${categoryText(row)}, ${categoryText(col)}, ${name ?? 'empty'}`;
}

export function quizQuestionText(question: QuizQuestion): string {
  const name = question.subject.name;
  switch (question.kind) {
    case 'nationality':
      return `${name}’s nationality?`;
    case 'position':
      return `${name}’s position?`;
    case 'born':
      return `${name} was born in?`;
    case 'club':
      return `${name} played for?`;
    case 'first_club':
      return `${name}’s first club?`;
    case 'nation_player':
      return `Who is from ${name}?`;
    case 'club_player':
      return `Who played for ${name}?`;
  }
}

/** An option's words: positions in full, the rest as the server sends them. */
export function quizOptionText(question: QuizQuestion, option: number): string {
  const value = question.options[option] ?? '';
  return question.kind === 'position' ? (POSITION_NAMES[value as Position] ?? value) : value;
}

/** "Question 3 of 10": question is the 0-based index of the current one. */
export function quizCountText(question: number, total: number): string {
  return `Question ${question + 1} of ${total}`;
}

export function quizScoreText(score: number, total: number): string {
  return `${score} of ${total} right`;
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
  const time = dateFormat({
    timeZone: CYPRUS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
  return `Resets ${time}`;
}

/** G4b: out of lives, the answer held, a video possible: Watch or Show answer. */
export function isHeld(play: GamePlay | null): boolean {
  return play?.status === 'lost' && play.reward?.canWatch === true;
}

/** "1 of 3 used today" (image 21). */
export function rewardUsedText(used: number, perDay: number): string {
  return `${used} of ${perDay} used today`;
}

/** G4b errors from the app itself (one line: what happened, what to do). */
export const VIDEO_FAILED = 'No video right now. Try again later.';
export const LIFE_PENDING = 'Your life is on its way. Try again.';

/** G5: a held game (lost, a video still possible) shows Watch, not Done.
 *  With ads switched off (app_rules.ads_live) there is no video: the held
 *  game opens with Continue, where Show answer is. */
export function gameButton(status: GameStatus, held = false, adsLive = true): { label: string; done: boolean } {
  if (held && status === 'lost') return { label: adsLive ? 'Watch' : 'Continue', done: false };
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
  if (message.includes('square_filled') || message.includes('invalid_square')) return 'That square is filled. Pick another.';
  if (message.includes('already_answered')) return 'Already answered. Carry on.';
  if (message.includes('daily_limit')) return 'No more videos today. Tap Show answer.';
  if (message.includes('answer_shown') || message.includes('game_over')) return 'This game is over. Come back tomorrow.';
  if (message.includes('not_out_of_lives')) return 'You still have lives. Carry on.';
  if (message.includes('no_ads')) return 'Premium Plus has unlimited lives. Carry on.';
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

/** G3: a footballer for a Grid square (0..8). */
export function guessGrid(square: number, footballerId: string) {
  return call<GamePlay>('game_grid_guess', { p_square: square, p_footballer_id: footballerId });
}

/** G3: your option (0..3) for the current Quiz question (0-based). */
export function answerQuiz(question: number, option: number) {
  return call<GamePlay>('game_quiz_answer', { p_question: question, p_option: option });
}

/** G4b: a grant for one reward video in today's held play. */
export function startReward(gameId: string) {
  return call<{ grantId: string }>('game_reward_start', { p_game_id: gameId });
}

/** G4b: Show answer instead of a video; the play is over. */
export function showGameAnswer(gameId: string) {
  return call<GamePlay>('game_show_answer', { p_game_id: gameId });
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * G4b: after a video, reads the play until the server has credited the life
 * (AdMob's callback reaches the server on its own, usually within seconds).
 * credited false: not yet, with the play as it stands.
 */
export async function waitForLife(
  gameId: string,
  { tries = 8, everyMs = 1500, wait = sleep }: { tries?: number; everyMs?: number; wait?: (ms: number) => Promise<void> } = {},
): Promise<Result<{ play: GamePlay | null; credited: boolean }>> {
  let last: GamePlay | null = null;
  for (let i = 0; i < tries; i++) {
    await wait(everyMs);
    const result = await fetchGameState(gameId);
    if (result.error !== null) return result;
    last = result.data;
    if (last?.status === 'playing') return { data: { play: last, credited: true }, error: null };
  }
  return { data: { play: last, credited: false }, error: null };
}

/** G4b: the hub's last line (image 21), for players not on Premium Plus. */
export const PREMIUM_PLUS_LINE = 'Premium Plus: unlimited lives, no ads';
