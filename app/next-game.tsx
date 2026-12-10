// S20B: futtyapp://next-game, what tapping the lock screen's next game (the
// iPhone Live Activity) opens: the player's next booking, the one in its
// window, else the next one; else My Bookings. expo-widgets keeps one link
// per activity name, not per booking, so the link names no booking.
//
// Not listed in app/_layout.tsx: like i/[code].tsx, the route works on its
// own. Signed out, it goes Home, which asks him to sign in.
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, SkeletonText, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { t } from '@/lib/i18n';
import { fetchMyNextGames, nextGameRoute } from '@/lib/next-game';
import { makeStyles } from '@/lib/theme';

export default function NextGameScreen() {
  const styles = useStyles();
  const { user } = useAuth();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!user) {
      router.replace('/');
      return;
    }
    let live = true;
    fetchMyNextGames(user.id, new Date()).then(
      (games) => {
        if (live) router.replace(nextGameRoute(games, new Date()));
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [user, attempt]);

  return (
    <View style={styles.screen} testID="next-game-screen">
      <Stack.Screen options={{ headerShown: false }} />
      <Card style={styles.card}>
        {failed ? (
          <>
            <Text accessibilityLiveRegion="polite">{t('booking.screens.nextGameFailed')}</Text>
            <Button testID="next-game-retry" label={t('bookSearch.tryAgain')} onPress={retry} />
          </>
        ) : (
          <View testID="next-game-loading">
            <SkeletonText lines={2} />
          </View>
        )}
      </Card>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas, justifyContent: 'center', padding: space.lg },
  card: { gap: space.md, alignItems: 'stretch' },
}));
