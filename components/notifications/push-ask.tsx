// The push ask (decided by Panos, 16 December; spec 05 section 19). Mounted
// once, with the push tap handler (lib/push-tap.tsx), so only in the app:
// never while signing up. When a new in-app notification arrives, or the app
// opens with an unread one, and push is off for this phone (lib/push-ask.ts),
// it asks once: Turn on, Ask me later, Don't ask again. It waits until no
// sheet, modal or Kick-off animation covers the screen (lib/screen-covers),
// and never shows on a modal screen.
import { useSegments } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import {
  answerLater,
  answerNever,
  hasUnreadNotifications,
  markAsked,
  shouldAsk,
  syncPushQuietly,
  turnOnPush,
} from '@/lib/push-ask';
import { useRealtimeChannelName } from '@/lib/realtime';
import { openCovers, subscribeCovers } from '@/lib/screen-covers';
import { supabase } from '@/lib/supabase';

/** After the last cover has gone, wait this long: a React Native Modal is
 *  still sliding or fading away on iOS for a moment after it is closed. */
export const COVER_SETTLE_MS = 600;

/** The screens app/_layout.tsx presents as modals. Keep in step with it. */
const MODAL_SCREENS = new Set(['modal', 'premium-plan', 'fixture-confirmed', 'account/phone']);

export function PushAsk() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const segments = useSegments() as string[];
  const onModalScreen = MODAL_SCREENS.has(segments.join('/'));
  const channelName = useRealtimeChannelName('push-ask');

  // A notification asked for the pop-up; it shows once nothing covers the screen.
  const [wanted, setWanted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [covers, setCovers] = useState(openCovers);
  // "Turn on" waits for the pop-up's Modal to go (components/ui/sheet.tsx onDismissed).
  const turnOn = useRef(false);

  useEffect(() => subscribeCovers(() => setCovers(openCovers())), []);

  const notified = useCallback(async () => {
    if (await shouldAsk()) setWanted(true);
  }, []);

  // On open and on each return to the app: register quietly where the phone
  // allows push, and ask if an unread notification is waiting.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const check = async () => {
      await syncPushQuietly(userId);
      if ((await hasUnreadNotifications()) && active) await notified();
    };
    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [userId, notified]);

  // A new notification while the app is open.
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `profile_id=eq.${userId}` },
        () => void notified(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [channelName, userId, notified]);

  // Shows once the screen has been clear for COVER_SETTLE_MS.
  useEffect(() => {
    if (!wanted || visible || covers > 0 || onModalScreen) return;
    const timer = setTimeout(() => {
      if (openCovers() > 0 || AppState.currentState === 'background') return;
      markAsked();
      setWanted(false);
      setVisible(true);
    }, COVER_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [wanted, visible, covers, onModalScreen]);

  const close = () => setVisible(false);

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={t('pushAsk.title')}
      onDismissed={() => {
        if (turnOn.current && userId) void turnOnPush(userId);
        turnOn.current = false;
      }}>
      <Text variant="body" tone="inkMuted">
        {t('pushAsk.line')}
      </Text>
      <Button
        testID="push-ask-turn-on"
        label={t('pushAsk.turnOn')}
        size="lg"
        fullWidth
        onPress={() => {
          turnOn.current = true;
          close();
        }}
      />
      <Button
        testID="push-ask-later"
        label={t('pushAsk.later')}
        variant="secondary"
        fullWidth
        onPress={() => {
          void answerLater();
          close();
        }}
      />
      <Button
        testID="push-ask-never"
        label={t('pushAsk.never')}
        variant="plain"
        fullWidth
        onPress={() => {
          void answerNever();
          close();
        }}
      />
    </Sheet>
  );
}
