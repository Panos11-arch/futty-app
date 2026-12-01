import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { useAuth } from '@/lib/auth';
import {
  premiumPlayerFor,
  premiumPlayerKnown,
  refreshPremiumPlayer,
  subscribePremiumPlayer,
} from '@/lib/premium-player-store';

/**
 * Whether the signed-in player is on Premium, for things that change look
 * with it (the Card button, the Futty logo). The server decides; the answer is
 * shared by the whole app (lib/premium-player-store.ts), so many logos on one
 * screen make one read. Basic until the first answer; after that it keeps the
 * last answer while a refetch loads, so nothing flickers. It refetches when
 * its screen comes back into focus (one read for the screen, however many
 * logos), and changes at once whenever any read of the player's profile
 * brings a new answer, such as the reload after a Premium purchase.
 */
export function usePremiumPlayer(): boolean {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const premium = useSyncExternalStore(subscribePremiumPlayer, () => premiumPlayerFor(userId));

  // The first logo for this player reads; the rest share its answer.
  useEffect(() => {
    if (userId && !premiumPlayerKnown(userId)) void refreshPremiumPlayer(userId);
  }, [userId]);

  // Back into focus (not the first mount): read again, once for all logos.
  const mounted = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (mounted.current && userId) void refreshPremiumPlayer(userId);
      mounted.current = true;
    }, [userId]),
  );

  return premium ?? false;
}
