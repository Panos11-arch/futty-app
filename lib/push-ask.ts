// The push ask (decided by Panos, 16 December; spec 05 section 19). Push was
// only registered from Settings → Notifications, so almost no phone had a
// token. When an in-app notification arrives and push is off for this phone,
// Futty asks: Turn on, Ask me later (not for 3 days), Don't ask again (never
// on this phone). The answer is kept on the phone, as push is per phone.
// A phone that already allows push registers this player's token quietly.
// components/notifications/push-ask.tsx decides when the pop-up shows.
// expo-notifications per https://docs.expo.dev/versions/v55.0.0/sdk/notifications/
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';

import { preferences } from '@/lib/preferences';
import { registerForPushNotifications } from '@/lib/push-notifications';
import { supabase } from '@/lib/supabase';

/** "Don't ask again": 'true' once chosen on this phone. */
export const ASK_NEVER_KEY = 'futty.push_ask_never';
/** "Ask me later": the moment (ms since 1970) the ask may come back. */
export const ASK_LATER_UNTIL_KEY = 'futty.push_ask_later_until';
/** "Ask me later" waits 3 days; the next notification after that asks. */
export const ASK_LATER_MS = 3 * 24 * 60 * 60 * 1000;

// This app session (the process): the pop-up shows at most once, and each
// player's token is registered quietly at most once.
const session = { asked: false, registered: new Set<string>() };

/** For tests: a fresh app session. */
export function resetPushAskSession() {
  session.asked = false;
  session.registered.clear();
}

/** The pop-up has shown this session. */
export function markAsked() {
  session.asked = true;
}

type Permission = { status: string; canAskAgain: boolean };

/** The phone's push permission; null where push can't work (web, a simulator). */
async function permission(): Promise<Permission | null> {
  if (Platform.OS === 'web' || !Device.isDevice) return null;
  try {
    // `status` comes from expo-modules-core's PermissionResponse, which
    // TypeScript can't see from here (lib/push-notifications.ts).
    const p = (await Notifications.getPermissionsAsync()) as unknown as Partial<Permission>;
    return { status: p.status ?? 'undetermined', canAskAgain: p.canAskAgain !== false };
  } catch {
    return null;
  }
}

/** Push is on for this phone: the phone allows it and the player didn't turn
 *  it off in Settings (the token is then registered by syncPushQuietly). */
function pushOn(p: Permission): boolean {
  return p.status === 'granted' && !preferences.isPushTurnedOff();
}

/** Whether the player's answer lets Futty ask now. Unreadable: no, so a
 *  broken store never asks at every notification. */
async function answerAllows(now: Date): Promise<boolean> {
  try {
    const [never, until] = await Promise.all([
      AsyncStorage.getItem(ASK_NEVER_KEY),
      AsyncStorage.getItem(ASK_LATER_UNTIL_KEY),
    ]);
    if (never === 'true') return false;
    return until === null || now.getTime() >= Number(until);
  } catch {
    return false;
  }
}

/** Whether a new notification should bring up the pop-up now. */
export async function shouldAsk(now: Date = new Date()): Promise<boolean> {
  if (session.asked) return false;
  const p = await permission();
  if (!p || pushOn(p)) return false;
  return answerAllows(now);
}

/** True when this player has an unread notification (opening the app with one asks). */
export async function hasUnreadNotifications(): Promise<boolean> {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .is('read_at', null);
  return !error && (count ?? 0) > 0;
}

/** "Ask me later": not again for 3 days. */
export async function answerLater(now: Date = new Date()) {
  try {
    await AsyncStorage.setItem(ASK_LATER_UNTIL_KEY, String(now.getTime() + ASK_LATER_MS));
  } catch {
    // Lost: the next session may ask again.
  }
}

/** "Don't ask again": never on this phone. Settings → Notifications still works. */
export async function answerNever() {
  try {
    await AsyncStorage.setItem(ASK_NEVER_KEY, 'true');
  } catch {
    // Lost: the next session may ask again.
  }
}

export type TurnOnResult = 'registered' | 'opened_settings' | 'failed';

/** "Turn on": the phone's own prompt and the token, or, when the phone has
 *  refused and can't ask again, Futty's page in the phone's settings. */
export async function turnOnPush(profileId: string): Promise<TurnOnResult> {
  // The player asked for push: a Settings "off" no longer holds.
  preferences.forgetPushTurnedOff();
  const p = await permission();
  if (p && p.status !== 'granted' && !p.canAskAgain) {
    try {
      await Linking.openSettings();
      return 'opened_settings';
    } catch {
      return 'failed';
    }
  }
  const result = await registerForPushNotifications(profileId);
  if (!result.ok) return 'failed';
  preferences.setPushNotificationsEnabled(true);
  session.registered.add(profileId);
  return 'registered';
}

/** The phone already allows push but this player's token may not be saved
 *  (a fresh sign-in, or allowed in the phone's settings): register it with
 *  no pop-up, once a session. Never for a player who turned push off in
 *  Settings. True when the token is saved. */
export async function syncPushQuietly(profileId: string): Promise<boolean> {
  if (session.registered.has(profileId)) return true;
  const p = await permission();
  if (!p || !pushOn(p)) return false;
  const result = await registerForPushNotifications(profileId);
  if (!result.ok) return false;
  preferences.setPushNotificationsEnabled(true);
  session.registered.add(profileId);
  return true;
}
