// G1: Futty Games (decided 22 November 2026). Daily football mini games,
// points only. G1 Guess the player; G2 Career path (a footballer's clubs in
// order, one at a time; decided by Dimitris, 28 November 2026); G3 Grid (3
// clubs × 3 nations, one footballer a square) and Quiz (10 questions, 4
// options; decided by Dimitris, 29 November 2026). The server (supabase/migrations/20261128205607_match_g1_games.sql)
// picks one puzzle per game per Cyprus day for everyone, checks every guess
// and keeps the answer until the play is finished; the app only shows what
// it returns and never sends a time, a result or a life count.
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { type Footballer, type Position, positionCode, positionName, yearsActive } from '@/lib/dream-teams';
import { countryText } from '@/lib/flags';
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { dateFormat, tCount } from '@/lib/i18n/format';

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
  /** Flag colours: gone from new puzzles since 11 December (five clues); a
   *  puzzle already played then keeps it, shown as its label alone. */
  | { kind: 'shirt'; value: string[] }
  /** The server's name, and (11 December) its flag code when it has one. */
  | { kind: 'nationality'; value: string; code?: string | null }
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
  /** A footballer, a nation or a club, by name; a nation (nation_player)
   *  with its flag code when the server knows it (bug hunt 15 Dec, bug 12). */
  subject: { name: string; code?: string | null };
  options: string[];
  /** A nationality question's codes, one per option (null where none is
   *  known); absent on quizzes stored before 15 December. */
  optionCodes?: (string | null)[] | null;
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
/** Each game's name and line in the words files: the server's games table
 *  holds English only (WORDS-GREEK-GAMES). */
const GAME_WORDS: Record<string, { title: string; subtitle: string }> = {
  [GUESS_PLAYER]: { title: 'games.guessPlayer.title', subtitle: 'games.guessPlayer.subtitle' },
  [CAREER_PATH]: { title: 'games.career.title', subtitle: 'games.career.subtitle' },
  [GRID]: { title: 'games.grid.title', subtitle: 'games.grid.subtitle' },
  [QUIZ]: { title: 'games.quiz.title', subtitle: 'games.quiz.subtitle' },
};

/** The game's name in the language shown; the server's for a game the app doesn't know yet. */
export function gameTitle(game: { id: string; title: string }): string {
  const words = GAME_WORDS[game.id];
  return words ? t(words.title) : game.title;
}

/** The game's one line ("Five clues, one footballer"), as gameTitle. */
export function gameSubtitle(game: { id: string; subtitle: string }): string {
  const words = GAME_WORDS[game.id];
  return words ? t(words.subtitle) : game.subtitle;
}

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

const POSITION_IDS = new Set<string>(['GK', 'DEF', 'MID', 'FWD']);

/** The nationality in the language shown now (lib/flags countryText). */
function nationalityText(name: string, code: string | null | undefined): string {
  return countryText(name, code) ?? name;
}

/** A clue's label and value. Flag colours (old puzzles only) have no value. */
export function clueText(clue: Clue): { label: string; value: string } {
  switch (clue.kind) {
    case 'position':
      return { label: t('games.clues.position'), value: positionName(clue.value) };
    case 'active':
      return { label: t('games.clues.active'), value: yearsActive(clue.value.from, clue.value.to) ?? '' };
    case 'born':
      return { label: t('games.clues.born'), value: String(clue.value) };
    case 'shirt':
      return { label: t('games.clues.shirt'), value: '' };
    case 'nationality':
      return { label: t('games.clues.nationality'), value: nationalityText(clue.value, clue.code) };
    case 'initial':
      return { label: t('games.clues.initial'), value: clue.value };
    case 'club':
      return { label: clue.value.shortName ?? clue.value.name, value: yearsActive(clue.value.from, clue.value.to) ?? '' };
  }
}

/** "Clue 2 of 5" (Guess the player), "Club 3 of 9" (Career path). */
export function clueCountText(gameId: string, shown: number, total: number): string {
  return gameId === CAREER_PATH ? t('games.career.count', { shown, total }) : t('games.clues.count', { shown, total });
}

/** A Grid row or column in words: a club by its short name ("Real Madrid",
 *  never "Real Madrid Club de Fútbol"), a nation by name, a position in full. */
export function categoryText(category: GridCategory): string {
  if (category.kind === 'position') return POSITION_IDS.has(category.id) ? positionName(category.id as Position) : category.name;
  if (category.kind === 'club') return category.shortName ?? category.name;
  return countryText(category.name, category.code) ?? category.name;
}

/** A Grid header's label (SofaScore-style): a position short (GK, DEF, MID,
 *  FWD), anything else as categoryText. */
export function categoryShortText(category: GridCategory): string {
  return category.kind === 'position' && POSITION_IDS.has(category.id) ? positionCode(category.id as Position) : categoryText(category);
}

/** The name the games show: "Ronaldo (Brazil)" when two share a name. */
export function footballerName(footballer: Pick<Footballer, 'name' | 'displayName'>): string {
  return footballer.displayName ?? footballer.name;
}

/** Same-name footballers (12 December): a name as the server's
 *  footballer_search_key compares it, accents, case and punctuation ignored. */
export function footballerNameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Another footballer has this name: the server shows it with a country ("Pepe (Brazil)"). */
export function hasSharedName(footballer: Pick<Footballer, 'name' | 'displayName'>): boolean {
  return footballer.displayName != null && footballer.displayName !== footballer.name;
}

/** A guess as the guess lists show it: the plain name when it is shared, so
 *  it never claims which footballer of that name was meant (Anghelo, 12
 *  December); else the name the games show. */
export function guessName(footballer: Pick<Footballer, 'name' | 'displayName'>): string {
  return hasSharedName(footballer) ? footballer.name : footballerName(footballer);
}

/** A club badge's two colours from the server's (one: twice; none: null,
 *  and ClubBadge picks its own). */
export function badgeColours(colours: string[] | undefined): readonly [string, string] | null {
  if (!colours || colours.length === 0) return null;
  return [colours[0], colours[1] ?? colours[0]];
}

export function gridFilledText(filled: number): string {
  return t('games.grid.filled', { filled });
}

/** VoiceOver: row, column, then who is in the square. */
export function gridSquareLabel(row: GridCategory, col: GridCategory, name: string | null): string {
  return `${categoryText(row)}, ${categoryText(col)}, ${name ?? t('games.grid.empty')}`;
}

const QUIZ_QUESTION_KEYS: Record<QuizKind, string> = {
  nationality: 'games.quiz.questions.nationality',
  position: 'games.quiz.questions.position',
  born: 'games.quiz.questions.born',
  club: 'games.quiz.questions.club',
  first_club: 'games.quiz.questions.first_club',
  nation_player: 'games.quiz.questions.nation_player',
  club_player: 'games.quiz.questions.club_player',
};

/** The question, whole, with the footballer or club's name as sent and a
 *  country in the app's language (bug hunt 15 Dec, bug 12). */
export function quizQuestionText(question: QuizQuestion): string {
  const { name, code } = question.subject;
  const shown = question.kind === 'nation_player' ? (countryText(name, code) ?? name) : name;
  return t(QUIZ_QUESTION_KEYS[question.kind], { name: shown });
}

/** An option's words: positions in full, countries in the app's language
 *  (from the server's codes, bug hunt 15 Dec, bug 12), the rest as sent. */
export function quizOptionText(question: QuizQuestion, option: number): string {
  const value = question.options[option] ?? '';
  if (question.kind === 'position' && POSITION_IDS.has(value)) return positionName(value as Position);
  if (question.kind === 'nationality') return countryText(value, question.optionCodes?.[option]) ?? value;
  return value;
}

/** "Question 3 of 10": question is the 0-based index of the current one. */
export function quizCountText(question: number, total: number): string {
  return t('games.quiz.count', { n: question + 1, total });
}

export function quizScoreText(score: number, total: number): string {
  return t('games.quiz.score', { score, total });
}

export function streakText(days: number): string {
  return tCount('games.hub.streak', days);
}

export function livesText(livesLeft: number | null, livesPerDay: number): string {
  return livesLeft === null ? t('games.hub.unlimitedLives') : t('games.hub.lives', { left: livesLeft, total: livesPerDay });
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
  return t('games.hub.resets', { time });
}

/** G4b: out of lives, the answer held, a video possible: Watch or Show answer. */
export function isHeld(play: GamePlay | null): boolean {
  return play?.status === 'lost' && play.reward?.canWatch === true;
}

/** "1 of 3 used today" (image 21). */
export function rewardUsedText(used: number, perDay: number): string {
  return t('games.hub.rewardUsed', { used, perDay });
}

/** G4b errors from the app itself (one line: what happened, what to do).
 *  N4b-5d: read when shown, so they follow a language change. */
export function videoFailed(): string {
  return t('games.hub.videoFailed');
}

export function lifePending(): string {
  return t('games.hub.lifePending');
}

/** G5: a held game (lost, a video still possible) shows Watch, not Done.
 *  With ads switched off (app_rules.ads_live) there is no video: the held
 *  game opens with Continue, where Show answer is. */
export function gameButton(status: GameStatus, held = false, adsLive = true): { label: string; done: boolean } {
  if (held && status === 'lost') return { label: adsLive ? t('games.buttons.watch') : t('games.buttons.continue'), done: false };
  if (status === 'play') return { label: t('games.buttons.play'), done: false };
  if (status === 'playing') return { label: t('games.buttons.continue'), done: false };
  return { label: t('games.buttons.done'), done: true };
}

/** One line: what happened and what to do (spec 15, errors). */
export function gamesErrorMessage(message: string): string {
  if (message.includes('already_played')) return t('games.errors.alreadyPlayed');
  if (message.includes('already_guessed')) return t('games.errors.alreadyGuessed');
  if (message.includes('unknown_footballer')) return t('games.errors.unknownFootballer');
  if (message.includes('no_puzzle')) return t('games.errors.noPuzzle');
  if (message.includes('not_started')) return t('games.errors.notStarted');
  if (message.includes('square_filled') || message.includes('invalid_square')) return t('games.errors.squareFilled');
  // Android re-check (12 December): a name on the board is refused, no life lost.
  if (message.includes('name_on_board')) return t('games.errors.nameOnBoard');
  if (message.includes('already_answered')) return t('games.errors.alreadyAnswered');
  if (message.includes('daily_limit')) return t('games.errors.dailyLimit');
  if (message.includes('answer_shown') || message.includes('game_over')) return t('games.errors.gameOver');
  if (message.includes('not_out_of_lives')) return t('games.errors.notOutOfLives');
  if (message.includes('no_ads')) return t('games.errors.noAds');
  if (message.includes('too_young')) return t('games.errors.tooYoung');
  return t('ui.errors.tryAgain');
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
export function premiumPlusLine(): string {
  return t('games.hub.premiumPlus');
}
