// S20B: Live Activities are iPhone only (lib/next-game-activity.ios.tsx).
// Android and web get these stand-ins; Android shows an ongoing
// notification instead (lib/next-game-sync.ts).
import type { LiveActivity, LiveActivityFactory } from 'expo-widgets';

import type { NextGameProps } from '@/lib/next-game';

/** What a listener returns: remove() stops it. */
export type Subscription = { remove: () => void };

export function nextGameActivity(): LiveActivityFactory<NextGameProps> | null {
  return null;
}

export function addPushToStartTokenListener(_listener: (token: string) => void): Subscription | null {
  return null;
}

export type NextGameInstance = LiveActivity<NextGameProps>;

export function resetNextGameActivity() {}
