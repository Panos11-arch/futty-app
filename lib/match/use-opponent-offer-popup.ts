// S20C: Home's opponent pop-up. Each time Home is focused it asks the server
// for the offers I should answer or pay for (my_open_opponent_offers) and
// shows the first one not yet shown on this device, once per offer. The
// stored flag isn't trusted for anything: it only stops a repeat.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { fetchMyOpenOpponentOffers, type OpenOpponentOffer } from '@/lib/match/opponent';

export const shownKey = (userId: string, offerId: string) => `futty.opponent_offer_shown.${userId}.${offerId}`;

async function wasShown(userId: string, offerId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(shownKey(userId, offerId))) === 'true';
  } catch {
    // Unreadable: treat as shown, so a broken store never pops up on every focus.
    return true;
  }
}

async function markShown(userId: string, offerId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(shownKey(userId, offerId), 'true');
  } catch {
    // Losing it only means the card shows once more.
  }
}

/** An offer still waiting on me: open and unanswered, or agreed and unpaid. */
export function needsMe(o: OpenOpponentOffer): boolean {
  return o.status === 'agreed' || !o.answered;
}

export function useOpponentOfferPopup() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [offerId, setOfferId] = useState<string | null>(null);
  const showing = useRef(false);
  showing.current = offerId !== null;

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let active = true;
      (async () => {
        let offers: OpenOpponentOffer[];
        try {
          offers = await fetchMyOpenOpponentOffers();
        } catch {
          return; // Nothing to show; the push and the bell still have it.
        }
        for (const o of offers.filter(needsMe)) {
          if (!active || showing.current) return;
          if (await wasShown(userId, o.offer_id)) continue;
          if (!active) return;
          await markShown(userId, o.offer_id);
          setOfferId(o.offer_id);
          return;
        }
      })();
      return () => {
        active = false;
      };
    }, [userId]),
  );

  return { offerId, dismiss: useCallback(() => setOfferId(null), []) };
}
