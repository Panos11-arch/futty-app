// R1: suggestions while typing, for players (search_players) and teams
// (search_teams). Starts at one character, waits 150ms after the last key,
// only ever shows the latest query's answer (an older reply never replaces a
// newer one) and remembers answers by query for the session.
import { useCallback, useEffect, useRef, useState } from 'react';

import { searchTeams, type TeamResult } from '@/lib/booking-opposition';
import { searchPlayers, type CommunityPlayer } from '@/lib/community';

export const SUGGESTION_DEBOUNCE_MS = 150;

export type SuggestionKinds = {
  players?: boolean;
  teams?: boolean;
  /** A screen's own team search (the after-pay screen's); its answers aren't remembered. */
  searchTeams?: (query: string) => Promise<TeamResult[]>;
};

type Answer = { players: CommunityPlayer[]; teams: TeamResult[] };

export type SearchSuggestions = Answer & {
  /** The trimmed query these results answer ('' when idle). */
  query: string;
  /** A query is typed: the list should be open. */
  active: boolean;
  /** Waiting for the server for the typed query. */
  loading: boolean;
  error: string | null;
  retry: () => void;
};

const EMPTY: Answer = { players: [], teams: [] };

// Answers for the session, by kinds and query.
const cache = new Map<string, Answer>();

/** For tests. */
export function clearSearchSuggestionsCache() {
  cache.clear();
}

const keyOf = (q: string, players: boolean, teams: boolean) =>
  `${players ? 'p' : ''}${teams ? 't' : ''}|${q.toLowerCase()}`;

async function ask(
  q: string,
  players: boolean,
  teams: boolean,
  findTeams: (query: string) => Promise<TeamResult[]> = searchTeams,
): Promise<Answer> {
  const [p, t] = await Promise.all([
    players
      ? searchPlayers(q).then((r) => {
          if (r.error) throw new Error(r.error.message);
          return r.data ?? [];
        })
      : Promise.resolve([] as CommunityPlayer[]),
    teams ? findTeams(q) : Promise.resolve([] as TeamResult[]),
  ]);
  return { players: p, teams: t };
}

type State = Answer & { query: string; error: string | null };

export function useSearchSuggestions(query: string, kinds: SuggestionKinds): SearchSuggestions {
  const players = kinds.players ?? false;
  const teams = kinds.teams ?? false;
  const own = kinds.searchTeams;
  const ownRef = useRef(own);
  ownRef.current = own;
  const remember = !own;
  const q = query.trim();
  const key = keyOf(q, players, teams);
  const hit = q && remember ? cache.get(key) : undefined;

  const [state, setState] = useState<State>({ ...EMPTY, query: '', error: null });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    const id = ++latest.current;
    if (!q || (!players && !teams)) return;
    const cached = remember ? cache.get(key) : undefined;
    if (cached) {
      setState({ ...cached, query: q, error: null });
      return;
    }
    const timer = setTimeout(() => {
      ask(q, players, teams, ownRef.current).then(
        (answer) => {
          if (remember) cache.set(key, answer);
          if (id === latest.current) setState({ ...answer, query: q, error: null });
        },
        (e: unknown) => {
          if (id === latest.current) {
            setState({ ...EMPTY, query: q, error: e instanceof Error ? e.message : String(e) });
          }
        },
      );
    }, SUGGESTION_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q, key, players, teams, remember, attempt]);

  const retry = useCallback(() => {
    setState((s) => ({ ...s, error: null, query: '' }));
    setAttempt((a) => a + 1);
  }, []);

  if (!q) return { ...EMPTY, query: '', active: false, loading: false, error: null, retry };
  // A cached answer shows at once, before the effect runs.
  if (hit) return { ...hit, query: q, active: true, loading: false, error: null, retry };
  const answered = state.query === q;
  return {
    players: answered ? state.players : [],
    teams: answered ? state.teams : [],
    query: answered ? q : state.query,
    active: true,
    loading: !answered,
    error: answered ? state.error : null,
    retry,
  };
}
