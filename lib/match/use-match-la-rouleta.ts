// P4b: the ways to a La Rouleta page. The match page: which La Rouleta a
// match is a game of (getMatchLaRouleta). The booking page: whether the
// booking is a confirmed La Rouleta. Both read through RLS; null or false
// while loading, for anything else, and on an error (the row just doesn't
// show).
import { useEffect, useState } from 'react';

import { fetchBookingLaRouletaConfirmed } from '@/lib/match/la-rouleta-games';
import { getMatchLaRouleta, type MatchLaRouleta } from '@/lib/match/match-stage';

export function useMatchLaRouleta(matchId: string | null | undefined): MatchLaRouleta | null {
  const [rouleta, setRouleta] = useState<MatchLaRouleta | null>(null);
  useEffect(() => {
    let live = true;
    setRouleta(null);
    if (matchId) {
      getMatchLaRouleta(matchId)
        .then((r) => {
          if (live) setRouleta(r.rouleta);
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [matchId]);
  return rouleta;
}

export function useBookingLaRouletaConfirmed(bookingId: string | null | undefined): boolean {
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    let live = true;
    setConfirmed(false);
    if (bookingId) {
      fetchBookingLaRouletaConfirmed(bookingId)
        .then((r) => {
          if (live) setConfirmed(r.confirmed);
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [bookingId]);
  return confirmed;
}
