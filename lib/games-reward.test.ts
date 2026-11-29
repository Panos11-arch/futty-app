// G4b: the reward video in lib/games.ts. The server holds the answer while a
// video could bring a lost game back, gives the life only after AdMob's
// verified callback, and counts the daily limit; the app shows what it says.
import {
  gamesErrorMessage,
  type GamePlay,
  isHeld,
  LIFE_PENDING,
  PREMIUM_PLUS_LINE,
  rewardUsedText,
  showGameAnswer,
  startReward,
  VIDEO_FAILED,
  waitForLife,
} from '@/lib/games';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
const rpc = supabase.rpc as jest.Mock;

beforeEach(() => rpc.mockReset());

const words = (line: string) => line.split(/\s+/).length;

function play(over: Partial<GamePlay> = {}): GamePlay {
  return {
    gameId: 'guess_player',
    day: '2026-12-10',
    status: 'lost',
    clues: [],
    cluesShown: 4,
    cluesTotal: 6,
    guesses: [],
    unlimitedLives: false,
    livesPerDay: 3,
    livesLeft: 0,
    answer: null,
    answerShown: false,
    reward: { canWatch: true, usedToday: 1, perDay: 3 },
    ...over,
  };
}

describe('isHeld', () => {
  it('lost with a video possible: held', () => {
    expect(isHeld(play())).toBe(true);
  });

  it('not held: playing, won, no video left, Premium Plus (no reward), an older server, no play', () => {
    expect(isHeld(play({ status: 'playing', reward: { canWatch: false, usedToday: 0, perDay: 3 } }))).toBe(false);
    expect(isHeld(play({ status: 'won', reward: { canWatch: false, usedToday: 0, perDay: 3 } }))).toBe(false);
    expect(isHeld(play({ reward: { canWatch: false, usedToday: 3, perDay: 3 } }))).toBe(false);
    expect(isHeld(play({ reward: null }))).toBe(false);
    expect(isHeld(play({ reward: undefined }))).toBe(false);
    expect(isHeld(null)).toBe(false);
  });
});

describe('words', () => {
  it('the count under Watch (image 21)', () => {
    expect(rewardUsedText(1, 3)).toBe('1 of 3 used today');
    expect(rewardUsedText(0, 3)).toBe('0 of 3 used today');
  });

  it('the hub line (image 21)', () => {
    expect(PREMIUM_PLUS_LINE).toBe('Premium Plus: unlimited lives, no ads');
  });

  it.each([
    ['daily_limit', 'No more videos today. Tap Show answer.'],
    ['answer_shown', 'This game is over. Come back tomorrow.'],
    ['game_over', 'This game is over. Come back tomorrow.'],
    ['not_out_of_lives', 'You still have lives. Carry on.'],
    ['no_ads', 'Premium Plus has unlimited lives. Carry on.'],
  ])('gamesErrorMessage(%s): one line, at most 10 words', (code, line) => {
    expect(gamesErrorMessage(code)).toBe(line);
    expect(words(line)).toBeLessThanOrEqual(10);
  });

  it('the app’s own lines: what happened, what to do', () => {
    expect(words(VIDEO_FAILED)).toBeLessThanOrEqual(10);
    expect(words(LIFE_PENDING)).toBeLessThanOrEqual(10);
  });
});

describe('server calls', () => {
  it('sends only the game: never a life, a count, a tier or an age', async () => {
    rpc.mockResolvedValue({ data: { grantId: 'g1' }, error: null });
    await expect(startReward('quiz')).resolves.toEqual({ data: { grantId: 'g1' }, error: null });
    await showGameAnswer('quiz');
    expect(rpc.mock.calls).toEqual([
      ['game_reward_start', { p_game_id: 'quiz' }],
      ['game_show_answer', { p_game_id: 'quiz' }],
    ]);
  });

  it('a refusal is one line', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'daily_limit' } });
    await expect(startReward('quiz')).resolves.toEqual({ data: null, error: 'No more videos today. Tap Show answer.' });
  });
});

describe('waitForLife', () => {
  const wait = jest.fn(() => Promise.resolve());

  it('reads the play until the server has credited the life', async () => {
    rpc
      .mockResolvedValueOnce({ data: play(), error: null })
      .mockResolvedValueOnce({ data: play({ status: 'playing', livesLeft: 1 }), error: null });
    const result = await waitForLife('guess_player', { wait, everyMs: 10 });
    expect(result).toEqual({ data: { play: play({ status: 'playing', livesLeft: 1 }), credited: true }, error: null });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith('game_state', { p_game_id: 'guess_player' });
    expect(wait).toHaveBeenCalledWith(10);
  });

  it('not yet after every try: not credited, with the play as it stands', async () => {
    rpc.mockResolvedValue({ data: play(), error: null });
    const result = await waitForLife('guess_player', { wait, tries: 3 });
    expect(result).toEqual({ data: { play: play(), credited: false }, error: null });
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it('an error stops it', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(waitForLife('guess_player', { wait })).resolves.toEqual({ data: null, error: 'Something went wrong. Try again.' });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('waits between reads by default', async () => {
    jest.useFakeTimers();
    rpc.mockResolvedValue({ data: play({ status: 'playing' }), error: null });
    const pending = waitForLife('guess_player', { tries: 1, everyMs: 1500 });
    await jest.advanceTimersByTimeAsync(1500);
    await expect(pending).resolves.toMatchObject({ data: { credited: true } });
    jest.useRealTimers();
  });
});
