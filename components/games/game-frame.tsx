// G1–G3: the frame every daily game shares (Guess the player, Career path,
// Grid, Quiz). The header with the game's name and its night hero (Futty
// Redesign 2); it starts the game on open
// (a finished one just shows its result); a skeleton while loading; one line
// and Try again on an error; then the game itself; "Go to games" once it's
// finished. Out of lives with the answer held (G4b): the Watch card and Show
// answer between the hero and the game. The game passes its own testIDs in full (guess-*, career-*,
// grid-*, quiz-*), so .maestro's check finds each one in the source.
import { router, Stack } from 'expo-router';
import { type ReactNode, useEffect } from 'react';
import { ScrollView, View } from 'react-native';

import { useStreak } from '@/components/games/use-streak';
import { WatchCard } from '@/components/games/watch-card';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { space } from '@/constants/futty-theme';
import { useAdsLive } from '@/lib/ads';
import { type GamePlay, isHeld } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';
import { rewardedVideoAvailable } from '@/lib/rewarded-ad';
import { makeStyles, useTheme } from '@/lib/theme';
import type { useGamePlay } from '@/lib/use-games';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';

// Android bug hunt 12 Dec (bug 19): from a game opened on Home, back() went
// Home. dismissTo goes back to the hub when it is in the stack, and otherwise
// puts the hub in this screen's place (expo-router, SDK 55).
export function toGames() {
  router.dismissTo('/games');
}

export type GameFrameTestIDs = {
  screenTestID: string;
  skeletonTestID: string;
  doneTestID: string;
  /** G4b: out of lives, answer held. */
  watchCardTestID: string;
  watchTestID: string;
  showAnswerTestID: string;
};

export function GameFrame({
  title,
  game,
  ids,
  hero,
  children,
  playingAction,
  overlay,
}: {
  title: string;
  game: ReturnType<typeof useGamePlay>;
  ids: GameFrameTestIDs;
  /** The night hero: the game's state. streak is null until known. */
  hero: (play: GamePlay, streak: number | null) => ReactNode;
  /** The game, once there's a play. */
  children: (play: GamePlay) => ReactNode;
  /** The sticky action while playing (Guess); none when the game is tapped in place. */
  playingAction?: ReactNode;
  /** Sheets, outside the scroll. */
  overlay?: ReactNode;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors, type } = useTheme();
  const { start, status, busy, actionError } = game;
  const play = game.status === 'ready' ? game.play : null;
  // The connection is back: a game that couldn't load loads again. A game in
  // play is left as it is (its next guess reaches the server anyway).
  useReloadOnReconnect(() => (game.status === 'error' ? game.reload() : undefined), { failed: game.status === 'error' });

  // Play from the hub: start on open (a finished game just shows its result).
  const notStarted = status === 'ready' && play === null;
  useEffect(() => {
    if (notStarted && !busy && !actionError) start();
  }, [notStarted, busy, actionError, start]);

  const streak = useStreak(play?.status ?? null);
  const playing = play?.status === 'playing';
  // G4b: out of lives with the answer held: Watch (when this build can show a
  // video and ads are live, app_rules.ads_live) or Show answer. Go to games
  // waits until it's over.
  const adsLive = useAdsLive();
  const held = isHeld(play);
  const canVideo = held && adsLive && rewardedVideoAvailable();

  return (
    <View style={styles.screen} testID={ids.screenTestID}>
      <Stack.Screen
        options={{
          title,
          headerShown: true,
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {game.status === 'loading' || (notStarted && !actionError) ? (
          <View style={styles.content} testID={ids.skeletonTestID}>
            <SkeletonBlock width="100%" height={space.xxl * 5} />
          </View>
        ) : game.status === 'error' ? (
          <Banner tone="danger" message={game.message} action={{ label: t('ui.tryAgain'), onPress: game.reload }} />
        ) : play === null ? (
          <Banner tone="danger" message={actionError ?? ''} action={{ label: t('ui.tryAgain'), onPress: start }} />
        ) : (
          <>
            {hero(play, streak)}
            {held ? (
              <View style={styles.held}>
                {canVideo && play.reward ? (
                  <WatchCard
                    reward={play.reward}
                    busy={busy}
                    onWatch={game.watchVideo}
                    testID={ids.watchCardTestID}
                    watchTestID={ids.watchTestID}
                  />
                ) : null}
                <Button
                  label={t('games.showAnswer')}
                  variant="secondary"
                  disabled={busy}
                  onPress={game.showAnswer}
                  testID={ids.showAnswerTestID}
                />
              </View>
            ) : null}
            {children(play)}
          </>
        )}
      </ScrollView>

      {playing ? (
        (playingAction ?? null)
      ) : held ? null : play ? (
        <StickyActionBar actionLabel={t('games.goToGames')} onPress={toGames} actionTestID={ids.doneTestID} />
      ) : null}

      {overlay}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.lg },
  held: { gap: space.md },
}));
