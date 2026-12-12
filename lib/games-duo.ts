// The Grid for two (Futty Games v2, decided by Panos, 30 November 2026):
// "Play a friend" (one phone, passed) and "Play the bot" (Beginner, Medium,
// Advanced) on a 3×3 Grid board.
//
// Rules:
//   - a new random board each game, every square with at least 3 right
//     answers (the server makes it: grid_duo_start);
//   - on your turn, pick a square and name a footballer who fits it. Right:
//     the square gets your mark (X or O, chosen at the start; X starts).
//     Wrong, or TURN_SECONDS without answering: your turn passes. Each
//     footballer once a game. The server checks every answer
//     (grid_duo_answer);
//   - first to three in a row wins. A full board, or 3 misses in a row by
//     both players (each player's last 3 turns missed), is a draw;
//   - the bot: Beginner is right 40% of the time and picks a random square;
//     Medium is right 65% of the time and blocks your lines; Advanced is
//     right 90% of the time and plays best noughts and crosses. Its answers
//     are the server's right answers (grid_duo_bot_answer);
//   - these games never count for the daily leaderboard, streaks or lives.
//
// Everything here but the server calls is pure, with the randomness passed
// in, so every rule is tested.
import { type Footballer } from '@/lib/dream-teams';
import type { GridCategory } from '@/lib/games';
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

export type Mark = 'x' | 'o';
export type DuoMode = 'friend' | 'bot';
export type BotLevel = 'beginner' | 'medium' | 'advanced';
export type DuoBoard = (Mark | null)[];
export type Random = () => number;

export const TURN_SECONDS = 20;
/** Each player's misses in a row that, for both, make a draw. */
export const MISSES_FOR_DRAW = 3;
export const BOT_ACCURACY: Record<BotLevel, number> = { beginner: 0.4, medium: 0.65, advanced: 0.9 };
/** N4b-5d: each label is read when shown (a getter), so it follows a language change. */
export const BOT_LEVELS: { readonly level: BotLevel; readonly label: string }[] = [
  {
    level: 'beginner',
    get label() {
      return t('games.duo.levels.beginner');
    },
  },
  {
    level: 'medium',
    get label() {
      return t('games.duo.levels.medium');
    },
  },
  {
    level: 'advanced',
    get label() {
      return t('games.duo.levels.advanced');
    },
  },
];

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;

export type MoveResult = 'right' | 'wrong' | 'timeout' | 'bot_miss';
export type DuoMove = { mark: Mark; square: number | null; result: MoveResult; name?: string };
export type Outcome = { kind: 'win'; mark: Mark; line: number[] } | { kind: 'draw'; reason: 'full' | 'misses' } | null;

export type DuoState = {
  board: DuoBoard;
  turn: Mark;
  /** Each player's misses in a row. */
  misses: Record<Mark, number>;
  outcome: Outcome;
  last: DuoMove | null;
};

export const otherMark = (mark: Mark): Mark => (mark === 'x' ? 'o' : 'x');

export function initialDuoState(): DuoState {
  return { board: Array<Mark | null>(9).fill(null), turn: 'x', misses: { x: 0, o: 0 }, outcome: null, last: null };
}

/** Three in a row, if there is one. */
export function lineOf(board: DuoBoard): { mark: Mark; line: number[] } | null {
  for (const line of LINES) {
    const mark = board[line[0]];
    if (mark && board[line[1]] === mark && board[line[2]] === mark) return { mark, line: [...line] };
  }
  return null;
}

export function outcome(board: DuoBoard, misses: Record<Mark, number>): Outcome {
  const won = lineOf(board);
  if (won) return { kind: 'win', ...won };
  if (board.every((m) => m !== null)) return { kind: 'draw', reason: 'full' };
  if (misses.x >= MISSES_FOR_DRAW && misses.o >= MISSES_FOR_DRAW) return { kind: 'draw', reason: 'misses' };
  return null;
}

/** The player whose turn it is moves: right takes the square; anything else
 *  is a miss. Then the game ends or the turn passes. Over: unchanged. */
export function applyMove(state: DuoState, move: { square: number | null; result: MoveResult; name?: string }): DuoState {
  if (state.outcome) return state;
  const mark = state.turn;
  const right = move.result === 'right' && move.square !== null;
  const board = right ? state.board.map((m, i) => (i === move.square ? mark : m)) : state.board;
  const misses = { ...state.misses, [mark]: right ? 0 : state.misses[mark] + 1 };
  const last: DuoMove = { mark, square: move.square, result: move.result, ...(move.name ? { name: move.name } : {}) };
  const ended = outcome(board, misses);
  return { board, turn: ended ? mark : otherMark(mark), misses, outcome: ended, last };
}

// ---- The bot -------------------------------------------------------------------

export function botAnswersRight(level: BotLevel, random: Random): boolean {
  return random() < BOT_ACCURACY[level];
}

const empties = (board: DuoBoard) => board.flatMap((m, i) => (m === null ? [i] : []));
const pick = <T,>(items: T[], random: Random): T => items[Math.min(items.length - 1, Math.floor(random() * items.length))];

/** A square that would complete a line of `mark`'s. */
function completing(board: DuoBoard, mark: Mark): number[] {
  return empties(board).filter((sq) => lineOf(board.map((m, i) => (i === sq ? mark : m)))?.mark === mark);
}

/** Best noughts and crosses: +10 a win (sooner is better), -10 a loss, 0 a draw. */
function minimax(board: DuoBoard, toMove: Mark, me: Mark, depth: number): number {
  const won = lineOf(board);
  if (won) return won.mark === me ? 10 - depth : depth - 10;
  const open = empties(board);
  if (open.length === 0) return 0;
  const scores = open.map((sq) => minimax(board.map((m, i) => (i === sq ? toMove : m)), otherMark(toMove), me, depth + 1));
  return toMove === me ? Math.max(...scores) : Math.min(...scores);
}

/** The square the bot plays (null when the board is full). */
export function botCell(board: DuoBoard, bot: Mark, level: BotLevel, random: Random): number | null {
  const open = empties(board);
  if (open.length === 0) return null;
  if (level === 'medium') {
    const blocks = completing(board, otherMark(bot));
    return pick(blocks.length > 0 ? blocks : open, random);
  }
  if (level === 'advanced') {
    const scored = open.map((sq) => ({ sq, score: minimax(board.map((m, i) => (i === sq ? bot : m)), otherMark(bot), bot, 1) }));
    const best = Math.max(...scored.map((option) => option.score));
    return pick(
      scored.filter((option) => option.score === best).map((option) => option.sq),
      random,
    );
  }
  return pick(open, random);
}

// ---- Words -----------------------------------------------------------------------

const MARK_TEXT: Record<Mark, string> = { x: 'X', o: 'O' };
export const markText = (mark: Mark) => MARK_TEXT[mark];

/** A side's name. Player 1 is the one who chose a mark at the start (you, against the bot). */
export function duoSideName(mode: DuoMode, mark: Mark, firstMark: Mark): string {
  if (mode === 'bot') return mark === firstMark ? t('games.duo.you') : t('games.duo.bot');
  return mark === firstMark ? t('games.duo.player1') : t('games.duo.player2');
}

/** A side's name as read aloud: in Greek the bot shows «Η/Υ», but VoiceOver
 *  and TalkBack read the whole word («Υπολογιστής»), not "Η slash Υ". */
export function duoSideSpoken(mode: DuoMode, mark: Mark, firstMark: Mark): string {
  if (mode === 'bot' && mark !== firstMark) return t('games.duo.botSpoken');
  return duoSideName(mode, mark, firstMark);
}

/** Whose turn it is, without the mark: "Your turn", "Player 2". */
export function duoTurnWho(mode: DuoMode, turn: Mark, firstMark: Mark): string {
  return mode === 'bot' && turn === firstMark ? t('games.duo.yourTurn') : duoSideName(mode, turn, firstMark);
}

/** The turn with its mark, as read aloud (the bar's label). */
export function duoTurnText(mode: DuoMode, turn: Mark, firstMark: Mark): string {
  const who = mode === 'bot' && turn === firstMark ? t('games.duo.yourTurn') : duoSideSpoken(mode, turn, firstMark);
  return `${who} · ${markText(turn)}`;
}

export function duoMoveText(move: DuoMove): string {
  switch (move.result) {
    case 'right':
      return `${markText(move.mark)}: ${move.name ?? ''}`;
    case 'wrong':
      return t('games.duo.wrong', { name: move.name ?? '' });
    case 'timeout':
      return t('games.duo.timeout');
    case 'bot_miss':
      return t('games.duo.botMissed');
  }
}

function outcomeWords(result: Exclude<Outcome, null>, mode: DuoMode, firstMark: Mark, name: typeof duoSideName): string {
  if (result.kind === 'draw') return t('games.duo.draw');
  // You, against the bot: decided by the side, never by comparing words.
  if (mode === 'bot' && result.mark === firstMark) return t('games.duo.youWin');
  return t('games.duo.wins', { name: name(mode, result.mark, firstMark) });
}

export function duoOutcomeText(result: Exclude<Outcome, null>, mode: DuoMode, firstMark: Mark): string {
  return outcomeWords(result, mode, firstMark, duoSideName);
}

/** The outcome as read aloud: the bot by its spoken name. */
export function duoOutcomeSpoken(result: Exclude<Outcome, null>, mode: DuoMode, firstMark: Mark): string {
  return outcomeWords(result, mode, firstMark, duoSideSpoken);
}

/** One line: what happened and what to do (spec 15, errors). */
export function duoErrorMessage(message: string): string {
  if (message.includes('no_puzzle')) return t('games.duo.errors.noBoard');
  if (message.includes('square_filled') || message.includes('invalid_square')) return t('games.duo.errors.squareTaken');
  // Android re-check (12 December): refused, not a miss; the turn stays.
  if (message.includes('name_on_board')) return t('games.errors.nameOnBoard');
  if (message.includes('game_not_found')) return t('games.duo.errors.gameNotFound');
  if (message.includes('unknown_footballer')) return t('games.errors.unknownFootballer');
  if (message.includes('no_answer')) return t('games.duo.errors.noAnswer');
  if (message.includes('too_young')) return t('games.errors.tooYoung');
  return t('ui.errors.tryAgain');
}

// ---- Server ------------------------------------------------------------------------

export type DuoGame = {
  gameId: string;
  mode: DuoMode;
  level: BotLevel | null;
  rows: GridCategory[];
  cols: GridCategory[];
  /** Squares 0..8: the footballer and the mark in each. */
  cells: (Footballer | null)[];
  marks: DuoBoard;
};

export type DuoAnswer = { right: boolean; reason: 'wrong' | null; footballer: Footballer; game: DuoGame };
export type DuoBotAnswer = { footballer: Footballer; game: DuoGame };

export type DuoResult<T> = { data: T; error: null } | { data: null; error: string; code: string };

const CODES = ['no_puzzle', 'square_filled', 'name_on_board', 'invalid_square', 'game_not_found', 'unknown_footballer', 'no_answer', 'too_young', 'invalid_mode', 'invalid_mark', 'not_bot_game'];

async function call<T>(fn: string, args: Record<string, unknown>): Promise<DuoResult<T>> {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      const message = error.message ?? '';
      return { data: null, error: duoErrorMessage(message), code: CODES.find((c) => message.includes(c)) ?? 'unknown' };
    }
    return { data: data as T, error: null };
  } catch {
    return { data: null, error: duoErrorMessage(''), code: 'unknown' };
  }
}

export function startDuo(mode: DuoMode, level: BotLevel | null = null) {
  return call<DuoGame>('grid_duo_start', { p_mode: mode, p_level: mode === 'bot' ? level : null });
}

export function answerDuo(gameId: string, square: number, footballerId: string, mark: Mark) {
  return call<DuoAnswer>('grid_duo_answer', { p_game_id: gameId, p_square: square, p_footballer_id: footballerId, p_mark: mark });
}

export function botAnswerDuo(gameId: string, square: number, mark: Mark) {
  return call<DuoBotAnswer>('grid_duo_bot_answer', { p_game_id: gameId, p_square: square, p_mark: mark });
}
