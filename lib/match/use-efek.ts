// E1: the screens' loads of the EFEK reads, reloaded when a screen comes
// back to the front (an accept, a leave or a sign-up the server confirmed
// meanwhile: common rules 9).
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  loadEfekFriends,
  loadEfekTeam,
  loadEfekTournament,
  type EfekFriend,
  type EfekTeamPage,
  type EfekTournament,
} from '@/lib/match/efek-api';

export type Loaded<T> =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; data: T };

function useLoad<T>(load: () => Promise<T | { error: string }>, key: string, reloadOn?: unknown) {
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' });
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const loadRef = useRef(load);
  loadRef.current = load;

  const reload = useCallback(() => {
    void loadRef.current().then((r) => {
      if (!live.current) return;
      if (r && typeof r === 'object' && 'error' in (r as object)) {
        setState({ status: 'error', error: (r as { error: string }).error });
      } else {
        setState({ status: 'ready', data: r as T });
      }
    });
  }, []);

  // Each time the screen is in front, and when the key changes.
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload, key]),
  );
  // A pull to refresh on the screen that shows it.
  useEffect(() => {
    if (reloadOn) reload();
  }, [reloadOn, reload]);

  return { state, reload };
}

/** Leagues › Tournaments: the card and Teams signed up (null data: no EFEK running). */
export function useEfekTournament(refreshing?: boolean) {
  return useLoad<EfekTournament | null>(loadEfekTournament, 'efek', refreshing);
}

export function useEfekTeam(teamId: string) {
  return useLoad<EfekTeamPage>(() => loadEfekTeam(teamId), teamId);
}

export function useEfekFriends(teamId: string) {
  return useLoad<EfekFriend[]>(() => loadEfekFriends(teamId), teamId);
}
