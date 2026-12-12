// The Grid for two's game on one phone (Futty Games v2, decided by Panos, 30
// November 2026). The rules are lib/games-duo.ts's; this runs them: starts
// a game on the server, sends each answer for the server to check, counts
// down TURN_SECONDS on a person's turn (at none, the turn passes) and plays
// the bot's turns. Randomness is Math.random, so a test can fix it.
import { useCallback, useEffect, useRef, useState } from 'react';

import { footballerName, guessName } from '@/lib/games';
import {
  answerDuo,
  applyMove,
  botAnswerDuo,
  botAnswersRight,
  botCell,
  type BotLevel,
  type DuoGame,
  type DuoMode,
  type DuoState,
  initialDuoState,
  type Mark,
  otherMark,
  startDuo,
  TURN_SECONDS,
} from '@/lib/games-duo';
import { haptic } from '@/lib/haptics';

/** How long the bot "thinks" before it plays. */
export const BOT_DELAY_MS = 900;

type Phase = { status: 'setup' } | { status: 'starting' } | { status: 'error'; message: string } | { status: 'playing'; game: DuoGame };

export function useGridDuo(mode: DuoMode) {
  const [phase, setPhase] = useState<Phase>({ status: 'setup' });
  const [state, setState] = useState<DuoState>(initialDuoState);
  const [firstMark, setFirstMark] = useState<Mark>('x');
  const [level, setLevel] = useState<BotLevel>('beginner');
  const [secondsLeft, setSecondsLeft] = useState(TURN_SECONDS);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // The last start's choices, for Try again.
  const choices = useRef<{ level: BotLevel; firstMark: Mark }>({ level: 'beginner', firstMark: 'x' });

  const game = phase.status === 'playing' ? phase.game : null;
  const botMark = otherMark(firstMark);
  const botsTurn = mode === 'bot' && state.turn === botMark;
  const over = state.outcome !== null;
  const moves = useRef(0);

  const start = useCallback(
    async (next: { level: BotLevel; firstMark: Mark }) => {
      choices.current = next;
      setLevel(next.level);
      setFirstMark(next.firstMark);
      setPhase({ status: 'starting' });
      setActionError(null);
      const result = await startDuo(mode, mode === 'bot' ? next.level : null);
      // Android re-check (12 December; my call: as the daily Grid): a name on
      // the board comes back as an error (name_on_board): its line shows, it
      // isn't a miss, the turn stays and the clock keeps running.
      if (result.error !== null) {
        setPhase({ status: 'error', message: result.error });
        return;
      }
      setState(initialDuoState());
      setSecondsLeft(TURN_SECONDS);
      setPhase({ status: 'playing', game: result.data });
    },
    [mode],
  );

  const retry = useCallback(() => start(choices.current), [start]);
  const newGame = useCallback(() => {
    setPhase({ status: 'setup' });
    setState(initialDuoState());
    setActionError(null);
  }, []);

  const move = useCallback((next: Parameters<typeof applyMove>[1]) => {
    moves.current += 1;
    setSecondsLeft(TURN_SECONDS);
    setState((current) => {
      const after = applyMove(current, next);
      if (after.outcome && !current.outcome) haptic.success();
      return after;
    });
  }, []);

  /** A person's answer for a square, checked on the server. */
  const answer = useCallback(
    async (square: number, footballerId: string) => {
      if (!game || over || botsTurn || busy) return;
      setBusy(true);
      setActionError(null);
      const turn = moves.current;
      const result = await answerDuo(game.gameId, square, footballerId, state.turn);
      setBusy(false);
      // The timer ran out while the server was checking: that turn is gone.
      if (turn !== moves.current) return;
      // Android re-check (12 December; my call: as the daily Grid): a name on
      // the board comes back as an error (name_on_board): its line shows, it
      // isn't a miss, the turn stays and the clock keeps running.
      if (result.error !== null) {
        setActionError(result.error);
        return;
      }
      const { right, footballer } = result.data;
      setPhase({ status: 'playing', game: result.data.game });
      // Same names (12 December): right names the footballer placed; a wrong
      // shared name shows plain (the server sent its most famous one).
      move({
        square,
        result: right ? 'right' : 'wrong',
        name: right ? footballerName(footballer) : guessName(footballer),
      });
    },
    [game, over, botsTurn, busy, state.turn, move],
  );

  // A person's turn: the clock. At none left, the turn passes.
  useEffect(() => {
    if (!game || over || botsTurn || busy) return undefined;
    if (secondsLeft <= 0) {
      move({ square: null, result: 'timeout' });
      return undefined;
    }
    const tick = setTimeout(() => setSecondsLeft((left) => left - 1), 1000);
    return () => clearTimeout(tick);
  }, [game, over, botsTurn, busy, secondsLeft, move]);

  // The bot's turn: a square by its level, right as often as its level says;
  // a right answer is one of the server's.
  useEffect(() => {
    if (!game || over || !botsTurn) return undefined;
    let live = true;
    const think = setTimeout(async () => {
      const square = botCell(state.board, botMark, level, Math.random);
      if (square === null) return;
      if (!botAnswersRight(level, Math.random)) {
        if (live) move({ square, result: 'bot_miss' });
        return;
      }
      const result = await botAnswerDuo(game.gameId, square, botMark);
      if (!live) return;
      // Android re-check (12 December; my call: as the daily Grid): a name on
      // the board comes back as an error (name_on_board): its line shows, it
      // isn't a miss, the turn stays and the clock keeps running.
      if (result.error !== null) {
        // No right answer left for that square (or the server failed): a miss.
        move({ square, result: 'bot_miss' });
        return;
      }
      setPhase({ status: 'playing', game: result.data.game });
      move({ square, result: 'right', name: footballerName(result.data.footballer) });
    }, BOT_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(think);
    };
    // One run per bot turn: the board and the turn say when that is.
  }, [game?.gameId, over, botsTurn, state.board, botMark, level, move]); // eslint-disable-line react-hooks/exhaustive-deps

  return { phase, state, firstMark, botMark, level, secondsLeft, busy, actionError, botsTurn, start, retry, newGame, answer };
}
