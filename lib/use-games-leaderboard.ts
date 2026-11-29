// G5: loading a Futty Games leaderboard and the scopes you can pick.
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  fetchLeaderboard,
  fetchLeaderboardScopes,
  type Leaderboard,
  type LeaderboardPeriod,
  type LeaderboardScope,
  scopeKey,
  scopeOptions,
} from '@/lib/games-leaderboard';

export type LeaderboardState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; board: Leaderboard };

/** One leaderboard; loads again whenever the game, period or scope changes. */
export function useGamesLeaderboard(gameId: string | null, period: LeaderboardPeriod, scope: LeaderboardScope) {
  const [state, setState] = useState<LeaderboardState>({ status: 'loading' });
  const request = useRef(0);
  const key = scopeKey(scope);
  // The scope object may be new on every render; key it.
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  const load = useCallback(
    async (showSkeleton: boolean) => {
      const id = ++request.current;
      if (showSkeleton) setState({ status: 'loading' });
      const result = await fetchLeaderboard({ gameId, period, scope: scopeRef.current });
      if (id !== request.current) return;
      setState(result.error !== null ? { status: 'error', message: result.error } : { status: 'ready', board: result.data });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the scope is keyed
    [gameId, period, key],
  );

  useEffect(() => {
    load(true);
    return () => {
      request.current += 1;
    };
  }, [load]);

  /** Pull to refresh and Try again: keeps the rows on screen while it loads. */
  const reload = useCallback(() => load(false), [load]);
  const retry = useCallback(() => load(true), [load]);

  return { ...state, reload, retry };
}

/** Friends, your teams, your city, Futty. Without an answer: Friends and Futty. */
export function useLeaderboardScopes() {
  const [options, setOptions] = useState<LeaderboardScope[] | null>(null);

  useEffect(() => {
    let live = true;
    fetchLeaderboardScopes().then((result) => {
      if (live) setOptions(scopeOptions(result.error !== null ? null : result.data));
    });
    return () => {
      live = false;
    };
  }, []);

  return options;
}
