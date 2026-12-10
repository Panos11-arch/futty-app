// S20B: keeps the lock screen's next game in step whenever the app runs
// (decided by Panos, 22 and 29 November). Mounted once, signed in, by
// PushTapHandler (lib/push-tap.tsx).
//
// iPhone: sends the push-to-start token (so the server can start the Live
// Activity with the app closed). For the game in its window: starts the
// activity if none is running (the player opened the app or the booking),
// keeps only one, and sends its update token so the server can update and
// end it. A push-started activity's token only reaches the server this way:
// expo-widgets 55 doesn't report it in the background (accepted by Panos).
// No game in its window, or switched off: ends it.
//
// Android: no Live Activities and no push (decided by Panos). One ongoing
// notification for the same window, shown now or scheduled for when the
// window opens, with the paid count as of the last time the app ran;
// cleared when there's no game or it's switched off. It can't be cleared at
// the end of the game while the app is closed: Android has no expiry here,
// so it goes the next time Futty runs.
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import {
  addPushToStartTokenListener as addStartListener,
  nextGameActivity,
  type NextGameInstance,
  type Subscription,
} from '@/lib/next-game-activity';
import { t } from '@/lib/i18n';
import {
  androidNextGameContent,
  fetchMyNextGames,
  fetchNextGameProps,
  gameInWindow,
  NEXT_GAME_URL,
  nextGameWanted,
  registerActivityToken,
  registerStartToken,
  windowStart,
  type NextGameBooking,
  type NextGameProps,
} from '@/lib/next-game';

/** Android's notification and channel. */
export const NEXT_GAME_NOTIFICATION = 'next-game';

type Content = { title: string; body: string; data: Record<string, unknown> };

export type SyncDeps = {
  platform: string;
  now: () => Date;
  fetchGames: (profileId: string, now: Date) => Promise<NextGameBooking[]>;
  /** null: the setting couldn't be read; nothing is changed. */
  wanted: (profileId: string) => Promise<boolean | null>;
  fetchProps: (bookingId: string, now: Date) => Promise<NextGameProps | null>;
  registerActivityToken: (bookingId: string, token: string) => Promise<string | null>;
  activity: () => {
    start: (props: NextGameProps, url?: string) => NextGameInstance;
    getInstances: () => NextGameInstance[];
  } | null;
  notifications: {
    setChannel: () => Promise<unknown>;
    /** at: when the window opens; null: now. */
    schedule: (content: Content, at: Date | null) => Promise<string>;
    cancelScheduled: () => Promise<void>;
    dismiss: () => Promise<void>;
  };
};

export type SyncResult = 'started' | 'running' | 'none' | 'off' | 'unavailable';

const androidNotifications: SyncDeps['notifications'] = {
  setChannel: () =>
    Notifications.setNotificationChannelAsync(NEXT_GAME_NOTIFICATION, {
      name: t('booking.nextGame.next'),
      importance: Notifications.AndroidImportance.LOW,
    }),
  schedule: (content, at) =>
    Notifications.scheduleNotificationAsync({
      identifier: NEXT_GAME_NOTIFICATION,
      content: { ...content, sticky: true, autoDismiss: false },
      trigger: at
        ? { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: NEXT_GAME_NOTIFICATION }
        : { channelId: NEXT_GAME_NOTIFICATION },
    }),
  cancelScheduled: () => Notifications.cancelScheduledNotificationAsync(NEXT_GAME_NOTIFICATION),
  dismiss: () => Notifications.dismissNotificationAsync(NEXT_GAME_NOTIFICATION),
};

export const defaultSyncDeps: SyncDeps = {
  platform: Platform.OS,
  now: () => new Date(),
  fetchGames: fetchMyNextGames,
  wanted: nextGameWanted,
  fetchProps: fetchNextGameProps,
  registerActivityToken,
  activity: nextGameActivity,
  notifications: androidNotifications,
};

// The running activity's token listener (one at a time).
let tokenSubscription: Subscription | null = null;

async function endAll(instances: NextGameInstance[]) {
  await Promise.all(instances.map((i) => i.end('immediate').catch(() => undefined)));
}

async function syncIos(profileId: string, deps: SyncDeps): Promise<SyncResult> {
  const factory = deps.activity();
  if (!factory) return 'unavailable';
  const now = deps.now();
  const instances = factory.getInstances();
  const wanted = await deps.wanted(profileId);
  if (wanted === null) return 'unavailable';
  if (!wanted) {
    await endAll(instances);
    return 'off';
  }
  const game = gameInWindow(await deps.fetchGames(profileId, now), now);
  if (!game) {
    await endAll(instances);
    return 'none';
  }

  let current = instances[0];
  let result: SyncResult = 'running';
  if (!current) {
    const props = await deps.fetchProps(game.bookingId, now);
    if (!props) return 'unavailable';
    try {
      current = factory.start(props, NEXT_GAME_URL);
    } catch {
      // Live Activities switched off for Futty in iOS Settings, or iOS too old.
      return 'unavailable';
    }
    result = 'started';
  }
  await endAll(instances.slice(1));

  tokenSubscription?.remove();
  tokenSubscription = current.addPushTokenListener((event) => {
    void deps.registerActivityToken(game.bookingId, event.pushToken);
  });
  const token = await current.getPushToken().catch(() => null);
  if (token) await deps.registerActivityToken(game.bookingId, token);
  return result;
}

async function syncAndroid(profileId: string, deps: SyncDeps): Promise<SyncResult> {
  const n = deps.notifications;
  const now = deps.now();
  const clear = async () => {
    await n.cancelScheduled().catch(() => undefined);
    await n.dismiss().catch(() => undefined);
  };
  const wanted = await deps.wanted(profileId);
  if (wanted === null) return 'unavailable';
  if (!wanted) {
    await clear();
    return 'off';
  }
  const games = await deps.fetchGames(profileId, now);
  const game = gameInWindow(games, now) ?? games.find((g) => Date.parse(g.endsAt) > now.getTime()) ?? null;
  if (!game) {
    await clear();
    return 'none';
  }
  const props = await deps.fetchProps(game.bookingId, now);
  if (!props) return 'unavailable';
  // Shown now, or scheduled for when the window opens, with its words as of
  // then: the evening before, "Today 20:00", not "Tomorrow 20:00".
  const opens = windowStart(game);
  const at = opens.getTime() > now.getTime() ? opens : null;
  await n.setChannel();
  await n.cancelScheduled().catch(() => undefined);
  await n.schedule(
    { ...androidNextGameContent(props, at ?? now), data: { type: 'next_game', bookingId: game.bookingId } },
    at,
  );
  return 'started';
}

/** Takes the lock screen's next game off this phone: every NextGame
 *  activity ends at once and its token listener goes (iPhone); the
 *  notification is cancelled and dismissed (Android). For a player signing
 *  out or another signing in, so nobody sees the last player's game. Never
 *  throws. */
export async function clearNextGame(deps: SyncDeps = defaultSyncDeps): Promise<void> {
  tokenSubscription?.remove();
  tokenSubscription = null;
  try {
    if (deps.platform === 'ios') {
      const factory = deps.activity();
      if (factory) await endAll(factory.getInstances());
    } else if (deps.platform === 'android') {
      await deps.notifications.cancelScheduled().catch(() => undefined);
      await deps.notifications.dismiss().catch(() => undefined);
    }
  } catch {
    // An old build without the module: nothing to clear.
  }
}

/** Brings the lock screen's next game up to date; what it did. Never throws. */
export async function syncNextGame(profileId: string, deps: SyncDeps = defaultSyncDeps): Promise<SyncResult> {
  try {
    if (deps.platform === 'ios') return await syncIos(profileId, deps);
    if (deps.platform === 'android') return await syncAndroid(profileId, deps);
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/** Renders nothing: syncs on mount and whenever the app comes back to the
 *  front, and sends the iPhone's push-to-start token. When the player signs
 *  out or another signs in, it clears the last player's game first; the
 *  first player it sees keeps what's there (a push-started activity). */
export function NextGameSync({
  profileId,
  sync = syncNextGame,
  clear = clearNextGame,
  registerStartToken: register = registerStartToken,
  addPushToStartTokenListener = addStartListener,
}: {
  profileId: string | null;
  sync?: (profileId: string) => Promise<SyncResult>;
  clear?: () => Promise<void>;
  registerStartToken?: (token: string) => Promise<string | null>;
  addPushToStartTokenListener?: (listener: (token: string) => void) => Subscription | null;
}) {
  // The player last synced on this phone (undefined: none yet).
  const lastProfileId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const previous = lastProfileId.current;
    lastProfileId.current = profileId;
    const changed = previous !== undefined && previous !== null && previous !== profileId;
    // The clear always finishes before the new player's first sync.
    const ready = changed ? clear().catch(() => undefined) : Promise.resolve();
    if (!profileId) return;
    void ready.then(() => sync(profileId));
    const startTokens = addPushToStartTokenListener((token) => void register(token));
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync(profileId);
    });
    return () => {
      startTokens?.remove();
      appState.remove();
    };
  }, [profileId, sync, clear, register, addPushToStartTokenListener]);

  return null;
}
