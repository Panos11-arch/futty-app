// G3: Grid and Quiz in lib/games.ts — routes, words and server calls. The
// server checks every guess and answer; the app only shows what it returns.
import {
  answerQuiz,
  badgeColours,
  categoryShortText,
  clueText,
  footballerName,
  categoryText,
  GAME_ROUTES,
  gamesErrorMessage,
  GRID,
  gridFilledText,
  gridSquareLabel,
  guessGrid,
  QUIZ,
  quizCountText,
  quizOptionText,
  quizQuestionText,
  quizScoreText,
  type GridCategory,
  type QuizQuestion,
} from '@/lib/games';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
const rpc = supabase.rpc as jest.Mock;

beforeEach(() => rpc.mockReset());

const club = (name: string): GridCategory => ({ kind: 'club', id: 'Q1', name });
const nation = (name: string): GridCategory => ({ kind: 'nation', id: 'Q2', name });
const question = (over: Partial<QuizQuestion>): QuizQuestion => ({
  kind: 'nationality',
  subject: { name: 'Sample Player' },
  options: ['Spain', 'France', 'Brazil', 'Italy'],
  chosen: null,
  answer: null,
  ...over,
});

describe('routes', () => {
  it('plays Grid and Quiz on their own screens, keeping the others', () => {
    expect(GRID).toBe('grid');
    expect(QUIZ).toBe('quiz');
    expect(GAME_ROUTES[GRID]).toBe('/games/grid');
    expect(GAME_ROUTES[QUIZ]).toBe('/games/quiz');
    expect(GAME_ROUTES.guess_player).toBe('/games/guess-the-player');
    expect(GAME_ROUTES.career_path).toBe('/games/career-path');
  });
});

describe('Grid words', () => {
  it('names a row or column: club and nation as they are, a position in full', () => {
    expect(categoryText(club('Sample FC'))).toBe('Sample FC');
    expect(categoryText(nation('Spain'))).toBe('Spain');
    expect(categoryText({ kind: 'position', id: 'GK', name: 'Goalkeeper' })).toBe('Goalkeeper');
    expect(categoryText({ kind: 'position', id: 'FWD', name: '' })).toBe('Forward');
  });

  it('counts filled squares', () => {
    expect(gridFilledText(0)).toBe('0 of 9');
    expect(gridFilledText(9)).toBe('9 of 9');
  });

  it('labels a square for VoiceOver: row, column, then who is in it', () => {
    expect(gridSquareLabel(club('Sample FC'), nation('Spain'), null)).toBe('Sample FC, Spain, empty');
    expect(gridSquareLabel(club('Sample FC'), nation('Spain'), 'Sample Player')).toBe('Sample FC, Spain, Sample Player');
  });
});

describe('Quiz words', () => {
  const cases: [Partial<QuizQuestion>, string][] = [
    [{ kind: 'nationality' }, 'Sample Player’s nationality?'],
    [{ kind: 'position' }, 'Sample Player’s position?'],
    [{ kind: 'born' }, 'Sample Player was born in?'],
    [{ kind: 'club' }, 'Sample Player played for?'],
    [{ kind: 'first_club' }, 'Sample Player’s first club?'],
    [{ kind: 'nation_player', subject: { name: 'Spain' } }, 'Spain: which of these players is from there?'],
    [{ kind: 'club_player', subject: { name: 'Sample FC' } }, 'Who played for Sample FC?'],
  ];
  it.each(cases)('%j', (over, text) => {
    expect(quizQuestionText(question(over))).toBe(text);
  });

  it('shows positions in full and other options as they are', () => {
    const positions = question({ kind: 'position', options: ['GK', 'DEF', 'MID', 'FWD'] });
    expect(positions.options.map((_, i) => quizOptionText(positions, i))).toEqual(['Goalkeeper', 'Defender', 'Midfielder', 'Forward']);
    expect(quizOptionText(question({}), 1)).toBe('France');
    expect(quizOptionText(question({ kind: 'born', options: ['1984', '1985', '1986', '1987'] }), 2)).toBe('1986');
  });

  // Bug hunt 15 Dec, bug 12: with the server's codes a country is named in
  // the app's language («Kingdom of the Netherlands» is "Netherlands").
  it('names countries from their codes; without a code, as the server sends them', () => {
    const q = question({ options: ['Spain', 'Kingdom of the Netherlands', 'Portugal', 'Atlantis'], optionCodes: ['ES', 'NL', 'PT', null] });
    expect(q.options.map((_, i) => quizOptionText(q, i))).toEqual(['Spain', 'Netherlands', 'Portugal', 'Atlantis']);
    expect(quizOptionText(question({ options: ['Kingdom of the Netherlands'] }), 0)).toBe('Kingdom of the Netherlands');
    expect(quizQuestionText(question({ kind: 'nation_player', subject: { name: 'Kingdom of the Netherlands', code: 'NL' } }))).toBe(
      'Netherlands: which of these players is from there?',
    );
    // A code on another kind of question names nothing.
    expect(quizOptionText(question({ kind: 'club', options: ['Spain FC'], optionCodes: ['ES'] }), 0)).toBe('Spain FC');
  });

  it('counts questions and the score', () => {
    expect(quizCountText(0, 10)).toBe('Question 1 of 10');
    expect(quizCountText(9, 10)).toBe('Question 10 of 10');
    expect(quizScoreText(8, 10)).toBe('8 of 10 right');
    expect(quizScoreText(1, 10)).toBe('1 of 10 right');
  });
});

describe('errors: what happened and what to do', () => {
  it.each([
    ['square_filled', 'That square is filled. Pick another.'],
    // Android re-check (12 December): refused, no life lost.
    ['name_on_board', 'That name is already on the board'],
    ['invalid_square', 'That square is filled. Pick another.'],
    ['already_answered', 'Already answered. Carry on.'],
    ['invalid_option', 'Something went wrong. Try again.'],
    ['wrong_game', 'Something went wrong. Try again.'],
  ])('%s', (code, line) => {
    expect(gamesErrorMessage(code)).toBe(line);
  });
});

describe('server calls', () => {
  it('guessGrid sends the square and the footballer only', async () => {
    rpc.mockResolvedValue({ data: { status: 'playing' }, error: null });
    await expect(guessGrid(4, 'Q11')).resolves.toEqual({ data: { status: 'playing' }, error: null });
    expect(rpc).toHaveBeenCalledWith('game_grid_guess', { p_square: 4, p_footballer_id: 'Q11' });
  });

  it('answerQuiz sends the question and the option only', async () => {
    rpc.mockResolvedValue({ data: { status: 'won' }, error: null });
    await expect(answerQuiz(9, 2)).resolves.toEqual({ data: { status: 'won' }, error: null });
    expect(rpc).toHaveBeenCalledWith('game_quiz_answer', { p_question: 9, p_option: 2 });
  });

  it('turns a server error into one line', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'square_filled' } });
    await expect(guessGrid(0, 'Q11')).resolves.toEqual({ data: null, error: 'That square is filled. Pick another.' });
    rpc.mockRejectedValue(new Error('offline'));
    await expect(answerQuiz(0, 0)).resolves.toEqual({ data: null, error: 'Something went wrong. Try again.' });
  });
});

// Futty Games v2 (decided by Panos, 30 November 2026): badges, flags, names.
describe('badges, flags and names', () => {
  it('a club by its short name; a position short on the header (SofaScore)', () => {
    const real = { kind: 'club' as const, id: 'Q8682', name: 'Real Madrid Club de Fútbol', shortName: 'Real Madrid' };
    expect(categoryText(real)).toBe('Real Madrid');
    expect(categoryShortText(real)).toBe('Real Madrid');
    expect(categoryShortText({ kind: 'position', id: 'GK', name: 'Goalkeeper' })).toBe('GK');
    expect(categoryShortText({ kind: 'position', id: 'DEF', name: 'Defender' })).toBe('DEF');
    expect(categoryShortText({ kind: 'nation', id: 'Q29', name: 'Spain', code: 'ES' })).toBe('Spain');
    // Before the import has short names: the name.
    expect(categoryText({ kind: 'club', id: 'Q1', name: 'Sample FC' })).toBe('Sample FC');
  });

  it('a footballer by display name ("Ronaldo (Brazil)"), else the name', () => {
    expect(footballerName({ name: 'Ronaldo', displayName: 'Ronaldo (Brazil)' })).toBe('Ronaldo (Brazil)');
    expect(footballerName({ name: 'Zidane' })).toBe('Zidane');
  });

  it("a badge's two colours from the server's", () => {
    expect(badgeColours(['#FFFFFF', '#00529F'])).toEqual(['#FFFFFF', '#00529F']);
    expect(badgeColours(['#A50044'])).toEqual(['#A50044', '#A50044']);
    expect(badgeColours([])).toBeNull();
    expect(badgeColours(undefined)).toBeNull();
  });

  it("Career path: a club's short name, with its years", () => {
    expect(
      clueText({ kind: 'club', value: { name: 'Juventus FC', shortName: 'Juventus', from: 1996, to: 2001 } }),
    ).toEqual({ label: 'Juventus', value: '1996–2001' });
  });
});
