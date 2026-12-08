// G1: loading the Futty Games hub, and playing one game.
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  answerQuiz,
  fetchGamesToday,
  fetchGamesYesterday,
  fetchGameState,
  type GamePlay,
  type GamesToday,
  guessGame,
  guessGrid,
  lifePending,
  nextClue,
  showGameAnswer,
  startGame,
  startReward,
  videoFailed,
  waitForLife,
  type YesterdayAnswer,
} from '@/lib/games';
import { haptic } from '@/lib/haptics';
import { showRewardedVideo, type VideoResult } from '@/lib/rewarded-ad';

export type GamesHubState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; today: GamesToday; yesterday: YesterdayAnswer[] };

/** Today's games with your status, lives and streak, and yesterday's answers. */
export function useGamesHub() {
  const [state, setState] = useState<GamesHubState>({ status: 'loading' });
  const request = useRef(0);

  const reload = useCallback(async () => {
    const id = ++request.current;
    const [today, yesterday] = await Promise.all([fetchGamesToday(), fetchGamesYesterday()]);
    if (id !== request.current) return;
    if (today.error !== null) setState({ status: 'error', message: today.error });
    // Yesterday's answers are extra: without them the hub still works.
    else setState({ status: 'ready', today: today.data, yesterday: yesterday.data ?? [] });
  }, []);

  useEffect(() => {
    reload();
    return () => {
      request.current += 1;
    };
  }, [reload]);

  return { ...state, reload };
}

export type GamePlayState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** play is null before you start. */
  | { status: 'ready'; play: GamePlay | null };

/** One game today: start, next clue, guess. The server decides every result. */
export function useGamePlay(gameId: string) {
  const [state, setState] = useState<GamePlayState>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const request = useRef(0);

  const reload = useCallback(async () => {
    const id = ++request.current;
    setState({ status: 'loading' });
    const result = await fetchGameState(gameId);
    if (id !== request.current) return;
    if (result.error !== null) setState({ status: 'error', message: result.error });
    else setState({ status: 'ready', play: result.data });
  }, [gameId]);

  useEffect(() => {
    reload();
    return () => {
      request.current += 1;
    };
  }, [reload]);

  const act = useCallback(async (run: () => ReturnType<typeof startGame>, before: GamePlay | null) => {
    setBusy(true);
    setActionError(null);
    const result = await run();
    setBusy(false);
    if (result.error !== null) {
      setActionError(result.error);
      return null;
    }
    setState({ status: 'ready', play: result.data });
    return { before, after: result.data };
  }, []);

  const current = state.status === 'ready' ? state.play : null;

  const start = useCallback(() => act(() => startGame(gameId), current), [act, gameId, current]);
  const showNextClue = useCallback(() => act(() => nextClue(gameId), current), [act, gameId, current]);
  const guess = useCallback(
    async (footballerId: string) => {
      const outcome = await act(() => guessGame(gameId, footballerId), current);
      if (!outcome) return null;
      if (outcome.after.status === 'won') haptic.success();
      else haptic.error();
      return outcome.after;
    },
    [act, gameId, current],
  );

  // G3 Grid: placed (one more square filled) celebrates; a miss buzzes.
  const guessSquare = useCallback(
    async (square: number, footballerId: string) => {
      const outcome = await act(() => guessGrid(square, footballerId), current);
      if (!outcome) return null;
      if ((outcome.after.grid?.filled ?? 0) > (outcome.before?.grid?.filled ?? 0)) haptic.success();
      else haptic.error();
      return outcome.after;
    },
    [act, current],
  );

  // G3 Quiz: a right answer (the score went up) celebrates; a wrong one buzzes.
  const answer = useCallback(
    async (question: number, option: number) => {
      const outcome = await act(() => answerQuiz(question, option), current);
      if (!outcome) return null;
      if ((outcome.after.quiz?.score ?? 0) > (outcome.before?.quiz?.score ?? 0)) haptic.success();
      else haptic.error();
      return outcome.after;
    },
    [act, current],
  );

  // G4b: Show answer instead of a video. The play is over.
  const showAnswer = useCallback(() => act(() => showGameAnswer(gameId), current), [act, gameId, current]);

  // G4b: a grant, the video, then the server's life (only after AdMob's
  // verified callback). Leaving the video early gives nothing and says nothing.
  const watchVideo = useCallback(async (): Promise<VideoResult | null> => {
    setBusy(true);
    setActionError(null);
    const grant = await startReward(gameId);
    if (grant.error !== null) {
      setBusy(false);
      setActionError(grant.error);
      return null;
    }
    const watched = await showRewardedVideo(grant.data.grantId);
    if (watched !== 'earned') {
      setBusy(false);
      if (watched === 'failed') setActionError(videoFailed());
      return watched;
    }
    const life = await waitForLife(gameId);
    setBusy(false);
    if (life.error !== null) {
      setActionError(life.error);
      return watched;
    }
    if (life.data.play) setState({ status: 'ready', play: life.data.play });
    if (life.data.credited) haptic.success();
    else setActionError(lifePending());
    return watched;
  }, [gameId]);

  return { ...state, busy, actionError, reload, start, showNextClue, guess, guessSquare, answer, watchVideo, showAnswer };
}
