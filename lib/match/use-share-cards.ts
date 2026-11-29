// A6b: the server data the share cards need beyond the match page. Read only.
// - The venue's Instagram handle ("@handle"), from venue_page's instagram
//   field as the venue entered it. None, or a failed lookup, gives null: the
//   card is shared without it.
// - The viewer's own hat-trick card, from get_match_log's goal count for him.
//   A failed load gives null: no card and no button.
import { useEffect, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { getMatchLog } from '@/lib/match/log-score-api';
import type { MatchPage } from '@/lib/match/page';
import { hatTrickCardData, instagramHandle, shareCardData, type HatTrickCardData } from '@/lib/match/share-card';
import { supabase } from '@/lib/supabase';

export async function getVenueInstagram(venueId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc('venue_page', { p_venue_id: venueId });
    if (error || !data) return null;
    return instagramHandle((data as { venue?: { instagram?: string | null } }).venue?.instagram);
  } catch {
    return null;
  }
}

/** The handle once loaded; null before, without one, or when venueId is null. */
export function useVenueInstagram(venueId: string | null | undefined, enabled = true): string | null {
  const [handle, setHandle] = useState<string | null>(null);
  useEffect(() => {
    setHandle(null);
    if (!venueId || !enabled) return;
    let live = true;
    getVenueInstagram(venueId).then((h) => {
      if (live) setHandle(h);
    });
    return () => {
      live = false;
    };
  }, [venueId, enabled]);
  return handle;
}

/** The viewer's hat-trick card for this match, once loaded (only while `enabled`); null otherwise. */
export function useHatTrickCard(page: MatchPage | null, enabled: boolean): HatTrickCardData | null {
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const [card, setCard] = useState<HatTrickCardData | null>(null);
  const matchId = page && shareCardData(page) ? page.matchId : null;
  useEffect(() => {
    if (!enabled || !viewerId || !matchId || !page) return;
    let live = true;
    getMatchLog(matchId)
      .then(({ log, error }) => {
        if (live) setCard(error ? null : hatTrickCardData(page, log, viewerId));
      })
      .catch(() => {
        if (live) setCard(null);
      });
    return () => {
      live = false;
    };
    // page is read for this match only; a new page of the same match keeps the card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, viewerId, matchId]);
  return matchId && viewerId ? card : null;
}
