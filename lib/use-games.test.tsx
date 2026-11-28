import { act, renderHook, waitFor } from '@testing-library/react-native';

import * as games from '@/lib/games';
import { haptic } from '@/lib/haptics';
import { useGamePlay, useGamesHub } from '@/lib/use-games';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/games', () => ({
  ...jest.requireActual('@/lib/games'),
  fetchGamesToday: jest.fn(),
  fetchGamesYesterday: jest.fn(),
  fetchGameState: jest.fn(),
  startGame: jest.fn(),
  nextClue: jest.fn(),
  guessGame: jest.fn(),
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
