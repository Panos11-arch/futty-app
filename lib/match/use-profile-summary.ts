// S8 Profile tab hooks: each loads one read from profile-summary-api and
// gives loading, error (with reload) or ready. Signed out, nothing loads.
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  getMyProfileHistory,
  getMyProfileRecent,
  PROFILE_HISTORY_PAGE,
  getMyProfileSeason,
  getMyProfileSummary,
  getMyVenues,
  type MyVenue,
  type ProfileRecentGame,
  type ProfileSeason,
  type ProfileSummary,
} from '@/lib/match/profile-summary-api';
import { useLoad } from '@/lib/match/use-match-result';

export function useMyProfileSummary(userId: string | null | undefined) {
  const { state, reload } = useLoad<{ summary: ProfileSummary }>(
    userId
      ? async () => {
          const r = await getMyProfileSummary();
          return 'error' in r ? r : { value: { summary: r.value } };
        }
      : null,
    `summary|${userId}`,
  );
  return { ...state, reload };
}

export function useMyProfileSeason(userId: string | null | undefined, format: string | null) {
  const { state, reload } = useLoad<{ season: ProfileSeason }>(
    userId
      ? async () => {
          const r = await getMyProfileSeason(format);
          return 'error' in r ? r : { value: { season: r.value } };
        }
      : null,
    `season|${userId}|${format ?? 'all'}`,
  );
  return { ...state, reload };
}

export function useMyProfileRecent(userId: string | null | undefined, limit = 3) {
  const { state, reload } = useLoad<{ games: ProfileRecentGame[] }>(
    userId
      ? async () => {
          const r = await getMyProfileRecent(limit);
          return 'error' in r ? r : { value: { games: r.value } };
        }
      : null,
    `recent|${userId}|${limit}`,
  );
  return { ...state, reload };
}

export type ProfileHistoryState = {
  status: 'loading' | 'error' | 'ready';
  games: ProfileRecentGame[];
  loadingMore: boolean;
  /** False once a page came back short. */
  hasMore: boolean;
};

const HISTORY_START: ProfileHistoryState = { status: 'loading', games: [], loadingMore: false, hasMore: true };

/** Bug hunt 15 Dec, bug 10: Profile "All games", every past game newest
 *  first, one page at a time (as useCommunityFeed). A failed next page keeps
 *  what's shown; reaching the end again tries it again. */
export function useMyProfileHistory(userId: string | null | undefined) {
  const [state, setState] = useState<ProfileHistoryState>(HISTORY_START);
  const requestIdRef = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  const reload = useCallback(async () => {
    if (!userId) return;
    const requestId = ++requestIdRef.current;
    setState(HISTORY_START);
    const r = await getMyProfileHistory(null);
    if (requestIdRef.current !== requestId) return;
    if ('error' in r) setState({ ...HISTORY_START, status: 'error' });
    else setState({ status: 'ready', games: r.value, loadingMore: false, hasMore: r.value.length >= PROFILE_HISTORY_PAGE });
  }, [userId]);

  useEffect(() => {
    reload();
    return () => {
      requestIdRef.current += 1;
    };
  }, [reload]);

  const loadMore = useCallback(async () => {
    const current = stateRef.current;
    if (current.status !== 'ready' || current.loadingMore || !current.hasMore) return;
    const last = current.games[current.games.length - 1];
    if (!last) return;
    const requestId = requestIdRef.current;
    setState((s) => ({ ...s, loadingMore: true }));
    const r = await getMyProfileHistory({ kickoff_at: last.kickoff_at, match_id: last.match_id });
    if (requestIdRef.current !== requestId) return;
    if ('error' in r) {
      setState((s) => ({ ...s, loadingMore: false }));
      return;
    }
    setState((s) => ({
      ...s,
      games: [...s.games, ...r.value.filter((g) => !s.games.some((x) => x.match_id === g.match_id))],
      loadingMore: false,
      hasMore: r.value.length >= PROFILE_HISTORY_PAGE,
    }));
  }, []);

  return { ...state, reload, loadMore };
}

/** Your venues (S8 follow-up): the caller's own, most games first. */
export function useMyVenues(userId: string | null | undefined, limit = 20) {
  const { state, reload } = useLoad<{ venues: MyVenue[] }>(
    userId
      ? async () => {
          const r = await getMyVenues(limit);
          return 'error' in r ? r : { value: { venues: r.value } };
        }
      : null,
    `venues|${userId}|${limit}`,
  );
  return { ...state, reload };
}
