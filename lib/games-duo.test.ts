import {
  applyMove,
  BOT_ACCURACY,
  botAnswersRight,
  botCell,
  duoErrorMessage,
  duoMoveText,
  duoOutcomeSpoken,
  duoOutcomeText,
  duoSideName,
  duoSideSpoken,
  duoTurnText,
  initialDuoState,
  lineOf,
  outcome,
  startDuo,
  answerDuo,
  botAnswerDuo,
  TURN_SECONDS,
  type DuoBoard,
  type DuoState,
} from '@/lib/games-duo';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));

const rpc = supabase.rpc as jest.Mock;

/** "x.o......" → a board. */
const board = (text: string): DuoBoard => text.split('').map((c) => (c === '.' ? null : (c as 'x' | 'o')));
/** A fixed sequence of random numbers, then 0. */
const sequence = (...values: number[]) => {
  let i = 0;
  return () => values[i++] ?? 0;
};

describe('the rules (decided by Panos, 30 November)', () => {
  it('20 seconds a turn; the bot is right 40%, 65% and 90% of the time', () => {
    expect(TURN_SECONDS).toBe(20);
    expect(BOT_ACCURACY).toEqual({ beginner: 0.4, medium: 0.65, advanced: 0.9 });
  });

  it('X starts; a right answer takes the square and passes the turn', () => {
    const start = initialDuoState();
    expect(start).toMatchObject({ turn: 'x', board: board('.........'), misses: { x: 0, o: 0 }, outcome: null });
    const next = applyMove(start, { square: 4, result: 'right', name: 'Zidane' });
    expect(next.board).toEqual(board('....x....'));
    expect(next.turn).toBe('o');
    expect(next.last).toEqual({ mark: 'x', square: 4, result: 'right', name: 'Zidane' });
  });

  it('a wrong answer or the timer: the square stays empty and the turn passes', () => {
    for (const result of ['wrong', 'timeout', 'bot_miss'] as const) {
      const next = applyMove(initialDuoState(), { square: result === 'timeout' ? null : 0, result });
      expect(next.board).toEqual(board('.........'));
      expect(next.turn).toBe('o');
      expect(next.misses).toEqual({ x: 1, o: 0 });
    }
  });

  it('first to three in a row wins', () => {
    let s: DuoState = { ...initialDuoState(), board: board('xx.oo....') };
    s = applyMove(s, { square: 2, result: 'right' });
    expect(s.outcome).toEqual({ kind: 'win', mark: 'x', line: [0, 1, 2] });
    // The game is over: nothing more happens.
    expect(applyMove(s, { square: 5, result: 'right' })).toBe(s);
  });

  it('every line counts: rows, columns, diagonals', () => {
    expect(lineOf(board('o..o..o..'))).toEqual({ mark: 'o', line: [0, 3, 6] });
    expect(lineOf(board('..x.x.x..'))).toEqual({ mark: 'x', line: [2, 4, 6] });
    expect(lineOf(board('xoxoxoox.'))).toBeNull();
  });

  it('a full board with no line is a draw', () => {
    let s: DuoState = { ...initialDuoState(), board: board('xoxxoo.xx'), turn: 'o' };
    s = applyMove(s, { square: 6, result: 'right' });
    expect(s.board).toEqual(board('xoxxoooxx'));
    expect(s.outcome).toEqual({ kind: 'draw', reason: 'full' });
  });

  it('3 misses in a row by both players is a draw; a right answer starts a player again', () => {
    let s = initialDuoState();
    for (let i = 0; i < 5; i++) s = applyMove(s, { square: null, result: 'timeout' });
    expect(s.misses).toEqual({ x: 3, o: 2 });
    expect(s.outcome).toBeNull();
    // X right in between: X's run starts again.
    let t = applyMove(s, { square: 0, result: 'wrong' });
    expect(t.outcome).toEqual({ kind: 'draw', reason: 'misses' });
    t = applyMove(s, { square: 0, result: 'right' });
    expect(t.misses).toEqual({ x: 3, o: 0 });
    expect(t.outcome).toBeNull();
    expect(outcome(board('.........'), { x: 3, o: 3 })).toEqual({ kind: 'draw', reason: 'misses' });
    expect(outcome(board('.........'), { x: 5, o: 2 })).toBeNull();
  });
});

describe('the bot', () => {
  it('is right as often as its level says (fixed randomness)', () => {
    expect(botAnswersRight('beginner', () => 0.39)).toBe(true);
    expect(botAnswersRight('beginner', () => 0.4)).toBe(false);
    expect(botAnswersRight('medium', () => 0.64)).toBe(true);
    expect(botAnswersRight('medium', () => 0.65)).toBe(false);
    expect(botAnswersRight('advanced', () => 0.89)).toBe(true);
    expect(botAnswersRight('advanced', () => 0.9)).toBe(false);
  });

  it('Beginner picks a random empty square, even when it could block or win', () => {
    const b = board('xx.oo....');
    // Empty squares: 2, 5, 6, 7, 8. 0.99 → the last of them.
    expect(botCell(b, 'o', 'beginner', () => 0.99)).toBe(8);
    expect(botCell(b, 'o', 'beginner', () => 0)).toBe(2);
    expect(botCell(b, 'o', 'beginner', () => 0.5)).toBe(6);
  });

  it('Medium blocks your lines; otherwise a random square', () => {
    expect(botCell(board('xx..o....'), 'o', 'medium', () => 0.99)).toBe(2);
    expect(botCell(board('x...x....'), 'o', 'medium', () => 0.99)).toBe(8);
    // Nothing to block: random (0 → the first empty square).
    expect(botCell(board('x........'), 'o', 'medium', () => 0)).toBe(1);
  });

  it('Advanced plays best noughts and crosses: wins first, then blocks, then the best square', () => {
    // It can win at 5 (o at 3, 4) and must otherwise block at 2.
    expect(botCell(board('xx.oo....'), 'o', 'advanced', () => 0)).toBe(5);
    expect(botCell(board('xx..o....'), 'o', 'advanced', () => 0)).toBe(2);
    // After a corner opening the only move that doesn't lose is the centre.
    expect(botCell(board('x........'), 'o', 'advanced', () => 0.99)).toBe(4);
    // Facing a fork threat (x in opposite corners), an edge, never a corner.
    expect([1, 3, 5, 7]).toContain(botCell(board('x...o...x'), 'o', 'advanced', sequence(0.2, 0.7)));
  });

  it('no empty square: none', () => {
    expect(botCell(board('xoxxooxxo'), 'o', 'advanced', () => 0)).toBeNull();
  });
});

describe('the words', () => {
  it('whose turn: players by name, or you and the bot', () => {
    expect(duoTurnText('friend', 'x', 'x')).toBe('Player 1 · X');
    expect(duoTurnText('friend', 'o', 'x')).toBe('Player 2 · O');
    expect(duoTurnText('friend', 'x', 'o')).toBe('Player 2 · X');
    expect(duoTurnText('bot', 'x', 'x')).toBe('Your turn · X');
    expect(duoTurnText('bot', 'o', 'x')).toBe('Bot · O');
  });

  it('what just happened', () => {
    expect(duoMoveText({ mark: 'x', square: 0, result: 'right', name: 'Zidane' })).toBe('X: Zidane');
    expect(duoMoveText({ mark: 'o', square: 0, result: 'wrong', name: 'Pelé' })).toBe('Wrong: Pelé');
    expect(duoMoveText({ mark: 'x', square: null, result: 'timeout' })).toBe("Time's up");
    expect(duoMoveText({ mark: 'o', square: 3, result: 'bot_miss' })).toBe('Bot missed');
  });

  it('who won', () => {
    expect(duoOutcomeText({ kind: 'win', mark: 'x', line: [0, 1, 2] }, 'friend', 'x')).toBe('Player 1 wins');
    expect(duoOutcomeText({ kind: 'win', mark: 'o', line: [0, 1, 2] }, 'friend', 'x')).toBe('Player 2 wins');
    expect(duoOutcomeText({ kind: 'win', mark: 'x', line: [0, 1, 2] }, 'bot', 'x')).toBe('You win');
    expect(duoOutcomeText({ kind: 'win', mark: 'o', line: [0, 1, 2] }, 'bot', 'x')).toBe('Bot wins');
    expect(duoOutcomeText({ kind: 'draw', reason: 'full' }, 'bot', 'x')).toBe('Draw');
    expect(duoOutcomeText({ kind: 'draw', reason: 'misses' }, 'friend', 'o')).toBe('Draw');
  });

  it('read aloud: in English the same words (the bot is Bot either way)', () => {
    expect(duoSideSpoken('bot', 'o', 'x')).toBe('Bot');
    expect(duoSideSpoken('bot', 'x', 'x')).toBe(duoSideName('bot', 'x', 'x'));
    expect(duoSideSpoken('friend', 'o', 'x')).toBe('Player 2');
    expect(duoOutcomeSpoken({ kind: 'win', mark: 'o', line: [0, 1, 2] }, 'bot', 'x')).toBe('Bot wins');
    expect(duoOutcomeSpoken({ kind: 'win', mark: 'x', line: [0, 1, 2] }, 'bot', 'x')).toBe('You win');
    expect(duoOutcomeSpoken({ kind: 'draw', reason: 'full' }, 'friend', 'x')).toBe('Draw');
  });

  it('errors: one line, what happened and what to do', () => {
    expect(duoErrorMessage('no_puzzle')).toBe('No board right now. Try again later.');
    expect(duoErrorMessage('square_filled')).toBe('That square is taken. Pick another.');
    expect(duoErrorMessage('game_not_found')).toBe('Game not found. Start a new one.');
    expect(duoErrorMessage('too_young')).toBe('Your account is locked. Contact support.');
    expect(duoErrorMessage('no_answer')).toBe('No answer left. Pick another square.');
    // Android re-check (12 December): a name on the board is refused, not a miss.
    expect(duoErrorMessage('name_on_board')).toBe('That name is already on the board');
    expect(duoErrorMessage('boom')).toBe('Something went wrong. Try again.');
  });
});

describe('the server (it makes the board and checks every answer)', () => {
  beforeEach(() => rpc.mockReset());

  it('starts a friend game or a bot game at a level', async () => {
    rpc.mockResolvedValue({ data: { gameId: 'g1' }, error: null });
    await expect(startDuo('friend')).resolves.toEqual({ data: { gameId: 'g1' }, error: null });
    expect(rpc).toHaveBeenLastCalledWith('grid_duo_start', { p_mode: 'friend', p_level: null });
    await startDuo('bot', 'advanced');
    expect(rpc).toHaveBeenLastCalledWith('grid_duo_start', { p_mode: 'bot', p_level: 'advanced' });
  });

  it('sends an answer: the game, the square, the footballer and the mark, never a result', async () => {
    rpc.mockResolvedValue({ data: { right: false, reason: 'wrong' }, error: null });
    await expect(answerDuo('g1', 3, 'Q1', 'o')).resolves.toEqual({ data: { right: false, reason: 'wrong' }, error: null });
    expect(rpc).toHaveBeenLastCalledWith('grid_duo_answer', { p_game_id: 'g1', p_square: 3, p_footballer_id: 'Q1', p_mark: 'o' });
  });

  it('a name on the board: one line and its code (Android re-check, 12 December)', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'name_on_board' } });
    await expect(answerDuo('g1', 3, 'Q1', 'o')).resolves.toEqual({
      data: null,
      error: 'That name is already on the board',
      code: 'name_on_board',
    });
  });

  it("asks for the bot's right answer", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'no_answer' } });
    await expect(botAnswerDuo('g1', 8, 'o')).resolves.toEqual({
      data: null,
      error: 'No answer left. Pick another square.',
      code: 'no_answer',
    });
    expect(rpc).toHaveBeenLastCalledWith('grid_duo_bot_answer', { p_game_id: 'g1', p_square: 8, p_mark: 'o' });
  });

  it('a network failure is one line', async () => {
    rpc.mockRejectedValue(new Error('offline'));
    await expect(startDuo('friend')).resolves.toEqual({ data: null, error: 'Something went wrong. Try again.', code: 'unknown' });
  });
});
