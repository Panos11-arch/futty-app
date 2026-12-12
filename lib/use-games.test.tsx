import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as games from '@/lib/games';
import { haptic } from '@/lib/haptics';
import { showRewardedVideo } from '@/lib/rewarded-ad';
import { useGamePlay, useGamesHub } from '@/lib/use-games';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/rewarded-ad', () => ({ showRewardedVideo: jest.fn() }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/games', () => ({
  ...jest.requireActual('@/lib/games'),
  fetchGamesToday: jest.fn(),
  fetchGamesYesterday: jest.fn(),
  fetchGameState: jest.fn(),
  startGame: jest.fn(),
  nextClue: jest.fn(),
  guessGame: jest.fn(),
  guessGrid: jest.fn(),
  answerQuiz: jest.fn(),
  startReward: jest.fn(),
  showGameAnswer: jest.fn(),
  waitForLife: jest.fn(),
}));

const m = games as jest.Mocked<typeof games>;

const today: games.GamesToday = {
  day: '2026-12-10',
  resetsAt: '2026-12-10T22:00:00+00:00',
  livesPerDay: 3,
  unlimitedLives: false,
  streak: 2,
  playedToday: false,
  games: [],
};

const play = (over: Partial<games.GamePlay> = {}): games.GamePlay => ({
  gameId: 'guess_player',
  day: '2026-12-10',
  status: 'playing',
  clues: [{ kind: 'position', value: 'FWD' }],
  cluesShown: 1,
  cluesTotal: 6,
  guesses: [],
  unlimitedLives: false,
  livesPerDay: 3,
  livesLeft: 3,
  answer: null,
  ...over,
});

beforeEach(() => jest.clearAllMocks());

describe('useGamesHub', () => {
  it('is loading until the server answers', async () => {
    m.fetchGamesToday.mockReturnValue(new Promise(() => {}));
    m.fetchGamesYesterday.mockReturnValue(new Promise(() => {}));
    const { result } = await renderHook(() => useGamesHub());
    expect(result.current.status).toBe('loading');
  });

  it('loads today and yesterday', async () => {
    m.fetchGamesToday.mockResolvedValue({ data: today, error: null });
    m.fetchGamesYesterday.mockResolvedValue({ data: [], error: null });
    const { result } = await renderHook(() => useGamesHub());

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ today, yesterday: [] });
  });

  it('shows the error when today fails', async () => {
    m.fetchGamesToday.mockResolvedValue({ data: null, error: 'Something went wrong. Try again.' });
    m.fetchGamesYesterday.mockResolvedValue({ data: [], error: null });
    const { result } = await renderHook(() => useGamesHub());
    await waitFor(() => expect(result.current.status).toBe('error'));
  });

  it('still works when only yesterday fails', async () => {
    m.fetchGamesToday.mockResolvedValue({ data: today, error: null });
    m.fetchGamesYesterday.mockResolvedValue({ data: null, error: 'x' });
    const { result } = await renderHook(() => useGamesHub());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ yesterday: [] });
  });
});

describe('useGamePlay', () => {
  it('loads the play (null before start) and starts', async () => {
    m.fetchGameState.mockResolvedValue({ data: null, error: null });
    m.startGame.mockResolvedValue({ data: play(), error: null });
    const { result } = await renderHook(() => useGamePlay('guess_player'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ play: null });
    await act(async () => {
      await result.current.start();
    });
    expect(m.startGame).toHaveBeenCalledWith('guess_player');
    expect(result.current).toMatchObject({ play: play() });
  });

  it('next clue', async () => {
    m.fetchGameState.mockResolvedValue({ data: play(), error: null });
    m.nextClue.mockResolvedValue({ data: play({ cluesShown: 2 }), error: null });
    const { result } = await renderHook(() => useGamePlay('guess_player'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.showNextClue();
    });
    expect(result.current).toMatchObject({ play: { cluesShown: 2 } });
  });

  it('a wrong guess buzzes; a right one celebrates', async () => {
    m.fetchGameState.mockResolvedValue({ data: play(), error: null });
    m.guessGame.mockResolvedValueOnce({ data: play({ livesLeft: 2 }), error: null });
    m.guessGame.mockResolvedValueOnce({ data: play({ status: 'won' }), error: null });
    const { result } = await renderHook(() => useGamePlay('guess_player'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.guess('Q1');
    });
    expect(haptic.error).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.guess('Q2');
    });
    expect(haptic.success).toHaveBeenCalledTimes(1);
    expect(m.guessGame).toHaveBeenLastCalledWith('guess_player', 'Q2');
  });

  it('keeps the play and shows the error when an action fails', async () => {
    m.fetchGameState.mockResolvedValue({ data: play(), error: null });
    m.guessGame.mockResolvedValue({ data: null, error: 'You guessed that player. Pick another.' });
    const { result } = await renderHook(() => useGamePlay('guess_player'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.guess('Q1');
    });
    expect(result.current.actionError).toBe('You guessed that player. Pick another.');
    expect(result.current).toMatchObject({ play: play() });
    expect(haptic.error).not.toHaveBeenCalled();
  });

  it('shows a load error', async () => {
    m.fetchGameState.mockResolvedValue({ data: null, error: 'Something went wrong. Try again.' });
    const { result } = await renderHook(() => useGamePlay('guess_player'));
    await waitFor(() => expect(result.current.status).toBe('error'));
  });
});

// G3: Grid squares and Quiz answers. The server decides; the phone buzzes on
// a miss and celebrates a placed footballer or a right answer.
describe('useGamePlay: Grid and Quiz', () => {
  const grid = (filled: number): games.GridState => ({
    rows: [],
    cols: [],
    cells: Array.from({ length: 9 }, () => null),
    filled,
    solutions: null,
  });
  const quiz = (score: number, answered: number): games.QuizState => ({ total: 10, answered, score, questions: [] });

  it('a placed footballer celebrates; a miss buzzes', async () => {
    m.fetchGameState.mockResolvedValue({ data: play({ gameId: 'grid', grid: grid(0) }), error: null });
    m.guessGrid.mockResolvedValueOnce({ data: play({ gameId: 'grid', grid: grid(1) }), error: null });
    m.guessGrid.mockResolvedValueOnce({ data: play({ gameId: 'grid', grid: grid(1), livesLeft: 2 }), error: null });
    const { result } = await renderHook(() => useGamePlay('grid'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.guessSquare(4, 'Q1');
    });
    expect(m.guessGrid).toHaveBeenLastCalledWith(4, 'Q1');
    expect(haptic.success).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ play: { grid: { filled: 1 } } });
    await act(async () => {
      await result.current.guessSquare(5, 'Q2');
    });
    expect(haptic.error).toHaveBeenCalledTimes(1);
  });

  // Android re-check (Panos, 12 December): a name already on the board is
  // refused by the server; its line shows and the lives stay as they were.
  it('a name on the board: its line, and the play (lives) unchanged', async () => {
    const before = play({ gameId: 'grid', grid: grid(1), livesLeft: 3 });
    m.fetchGameState.mockResolvedValue({ data: before, error: null });
    m.guessGrid.mockResolvedValueOnce({ data: null, error: 'That name is already on the board' });
    const { result } = await renderHook(() => useGamePlay('grid'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.guessSquare(2, 'Q1');
    });
    expect(result.current.actionError).toBe('That name is already on the board');
    expect(result.current).toMatchObject({ play: { livesLeft: 3, grid: { filled: 1 } } });
    expect(haptic.success).not.toHaveBeenCalled();
  });

  it('a right answer celebrates; a wrong one buzzes', async () => {
    m.fetchGameState.mockResolvedValue({ data: play({ gameId: 'quiz', quiz: quiz(0, 0) }), error: null });
    m.answerQuiz.mockResolvedValueOnce({ data: play({ gameId: 'quiz', quiz: quiz(1, 1) }), error: null });
    m.answerQuiz.mockResolvedValueOnce({ data: play({ gameId: 'quiz', quiz: quiz(1, 2), livesLeft: 2 }), error: null });
    const { result } = await renderHook(() => useGamePlay('quiz'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.answer(0, 2);
    });
    expect(m.answerQuiz).toHaveBeenLastCalledWith(0, 2);
    expect(haptic.success).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.answer(1, 0);
    });
    expect(haptic.error).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ play: { quiz: { answered: 2, score: 1 } } });
  });

  it('a refused answer keeps the play and shows the line', async () => {
    m.fetchGameState.mockResolvedValue({ data: play({ gameId: 'quiz', quiz: quiz(0, 0) }), error: null });
    m.answerQuiz.mockResolvedValue({ data: null, error: 'Already answered. Carry on.' });
    const { result } = await renderHook(() => useGamePlay('quiz'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.answer(0, 1);
    });
    expect(result.current.actionError).toBe('Already answered. Carry on.');
    expect(result.current).toMatchObject({ play: { quiz: { answered: 0 } } });
    expect(haptic.error).not.toHaveBeenCalled();
    expect(haptic.success).not.toHaveBeenCalled();
  });
});

describe('useGamePlay: the reward video (G4b)', () => {
  const video = showRewardedVideo as jest.Mock;
  const held = play({
    status: 'lost',
    livesLeft: 0,
    reward: { canWatch: true, usedToday: 0, perDay: 3 },
  });

  async function ready() {
    m.fetchGameState.mockResolvedValue({ data: held, error: null });
    const hook = await renderHook(() => useGamePlay('guess_player'));
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    return hook;
  }

  it('grant, video, then the life from the server: back to playing, with a celebration', async () => {
    m.startReward.mockResolvedValue({ data: { grantId: 'g1' }, error: null });
    video.mockResolvedValue('earned');
    const back = play({ livesLeft: 1, reward: { canWatch: false, usedToday: 1, perDay: 3 } });
    m.waitForLife.mockResolvedValue({ data: { play: back, credited: true }, error: null });
    const { result } = await ready();

    await act(async () => {
      await expect(result.current.watchVideo()).resolves.toBe('earned');
    });
    expect(m.startReward).toHaveBeenCalledWith('guess_player');
    expect(video).toHaveBeenCalledWith('g1');
    expect(m.waitForLife).toHaveBeenCalledWith('guess_player');
    expect(result.current).toMatchObject({ status: 'ready', play: back, busy: false, actionError: null });
    expect(haptic.success).toHaveBeenCalled();
  });

  it('the server refusing a grant (daily limit): its line, no video', async () => {
    m.startReward.mockResolvedValue({ data: null, error: 'No more videos today. Tap Show answer.' });
    const { result } = await ready();
    await act(async () => {
      await expect(result.current.watchVideo()).resolves.toBeNull();
    });
    expect(video).not.toHaveBeenCalled();
    expect(result.current.actionError).toBe('No more videos today. Tap Show answer.');
    expect(result.current.busy).toBe(false);
  });

  it('left the video early: no life, no error, nothing asked of the server', async () => {
    m.startReward.mockResolvedValue({ data: { grantId: 'g1' }, error: null });
    video.mockResolvedValue('closed');
    const { result } = await ready();
    await act(async () => {
      await result.current.watchVideo();
    });
    expect(m.waitForLife).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ play: held, actionError: null, busy: false });
  });

  it('no video to show: one line', async () => {
    m.startReward.mockResolvedValue({ data: { grantId: 'g1' }, error: null });
    video.mockResolvedValue('failed');
    const { result } = await ready();
    await act(async () => {
      await result.current.watchVideo();
    });
    expect(result.current.actionError).toBe(games.videoFailed());
    expect(m.waitForLife).not.toHaveBeenCalled();
  });

  it('watched, but the life not there yet: says so, keeps the play', async () => {
    m.startReward.mockResolvedValue({ data: { grantId: 'g1' }, error: null });
    video.mockResolvedValue('earned');
    m.waitForLife.mockResolvedValue({ data: { play: held, credited: false }, error: null });
    const { result } = await ready();
    await act(async () => {
      await result.current.watchVideo();
    });
    expect(result.current.actionError).toBe(games.lifePending());
    expect(result.current).toMatchObject({ play: held });
    expect(haptic.success).not.toHaveBeenCalled();
  });

  it('watched, then reading the play failing: its line', async () => {
    m.startReward.mockResolvedValue({ data: { grantId: 'g1' }, error: null });
    video.mockResolvedValue('earned');
    m.waitForLife.mockResolvedValue({ data: null, error: 'Something went wrong. Try again.' });
    const { result } = await ready();
    await act(async () => {
      await result.current.watchVideo();
    });
    expect(result.current.actionError).toBe('Something went wrong. Try again.');
    expect(result.current).toMatchObject({ play: held });
  });

  it('Show answer: the play with its answer', async () => {
    const over = { ...held, answerShown: true, reward: { canWatch: false, usedToday: 0, perDay: 3 } };
    m.showGameAnswer.mockResolvedValue({ data: over, error: null });
    const { result } = await ready();
    await act(async () => {
      await result.current.showAnswer();
    });
    expect(m.showGameAnswer).toHaveBeenCalledWith('guess_player');
    expect(result.current).toMatchObject({ play: over });
  });
});
