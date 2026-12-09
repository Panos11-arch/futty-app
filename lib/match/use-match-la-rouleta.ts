// P4b: the match page's way to a La Rouleta page: which La Rouleta a match
// is a game of (getMatchLaRouleta, read through RLS). Null while loading, for
// any other match, and on an error (the row just doesn't show).
import { useEffect, useState } from 'react';

import { getMatchLaRouleta, type MatchLaRouleta } from '@/lib/match/match-stage';

export function useMatchLaRouleta(matchId: string | null | undefined): MatchLaRouleta | null {
  const [rouleta, setRouleta] = useState<MatchLaRouleta | null>(null);
  useEffect(() => {
    let live = true;
    setRouleta(null);
    if (matchId) {
      getMatchLaRouleta(matchId).then((r) => {
        if (live) setRouleta(r.rouleta);
      });
    }
    return () => {
      live = false;
    };
  }, [matchId]);
  return rouleta;
}
