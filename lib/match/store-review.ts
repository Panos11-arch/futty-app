// Rating Futty in the App Store or Play Store (spec 05 section 17).
//
// Right after a player answers "How was the game?", whatever stars they gave,
// the app asks the phone for the store's own rating pop-up, for players with
// at least MIN_PLAYED_GAMES played games (Panos, 5 December). The phone
// decides whether it shows; Futty asks at most once a Cyprus day on this
// phone, and never shows a pop-up of its own. The played games come from the
// server: the player's all-time confirmed games (player_season_stats, the
// count the app already reads for a player's games).
//
// The menu's "Rate Futty" row opens the store's page: ios.appStoreUrl or
// android.playStoreUrl in app.json. Without one the row is hidden.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';

import { cyprusDateKey } from '@/lib/days';
import { getPlayerSeasonStats } from '@/lib/match/stats-api';
import { supabase } from '@/lib/supabase';

export const MIN_PLAYED_GAMES = 3;

/** The Cyprus day (YYYY-MM-DD) Futty last asked the phone, on this phone. */
export const ASKED_ON_KEY = 'futty.store_review_asked_on';

/** The store's rating page for the menu row; null when app.json has none yet. */
export function rateFuttyUrl(): string | null {
  try {
    const url = StoreReview.storeUrl();
    return typeof url === 'string' && url.trim() !== '' ? url : null;
  } catch {
    return null;
  }
}

async function askedToday(today: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(ASKED_ON_KEY)) === today;
  } catch {
    // Unreadable: treat as asked, so a broken store never asks every time.
    return true;
  }
}

async function playedGames(): Promise<number | null> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return null;
  const { stats, error } = await getPlayerSeasonStats(userId, { kind: 'all' });
  if (error) return null;
  return stats?.appearances ?? 0;
}

/** Call only after the player's answer is saved. Never throws. */
export async function maybeAskForStoreReview(now: Date = new Date()): Promise<void> {
  try {
    const today = cyprusDateKey(now);
    if (await askedToday(today)) return;
    if (!(await StoreReview.isAvailableAsync())) return;
    const played = await playedGames();
    if (played === null || played < MIN_PLAYED_GAMES) return;
    await AsyncStorage.setItem(ASKED_ON_KEY, today);
    await StoreReview.requestReview();
  } catch {
    // The phone said no or failed: nothing to show.
  }
}
