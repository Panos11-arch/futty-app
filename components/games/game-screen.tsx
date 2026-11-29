// G1/G2: one daily game's screen (Guess the player, Career path). The same
// footballer for everyone today. It starts on open; Next shows one more
// clue; Guess picks a footballer, checked on the server. A wrong guess costs
// a life and shows the next clue; with none left the game is over (Premium
// Plus has unlimited lives). The answer arrives only once it's finished.
// Each game passes its clue list, its words and its testIDs in full
// (guess-*, career-*), so .maestro's check finds each one in the source.
import { router, Stack } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { FootballerSearchSheet } from '@/components/dream-team/footballer-search-sheet';
import { LivesDots } from '@/components/games/lives-dots';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { footballerLine } from '@/lib/dream-teams';
import { type Clue, clueCountText } from '@/lib/games';
import { makeStyles, useTheme } from '@/lib/theme';
import { useGamePlay } from '@/lib/use-games';

function toGames() {
  if (router.canGoBack()) router.back();
  else router.replace('/games');
}

export type GameTestIDs = {
  screenTestID: string;
  skeletonTestID: string;
  resultTestID: string;
  answerTestID: string;
  livesTestID: string;
  countTestID: string;
  nextTestID: string;
  wrongTestID: string;
  wrongRowTestID: string;
  searchTestID: string;
  doneTestID: string;
};

export function GameScreen({
  gameId,
  title,
  nextLabel,
  ids,
  renderClues,
}: {
  gameId: string;
  title: string;
  /** "Next clue", "Next club". */
  nextLabel: string;
  ids: GameTestIDs;
  renderClues: (clues: Clue[]) => ReactNode;
}) {
  const styles = useStyles();
  const { colors, type } = useTheme();
  const game = useGamePlay(gameId);
  const [picking, setPicking] = useState(false);
  const { start, status, busy, actionError } = game;
  const play = game.status === 'ready' ? game.play : null;

  // Play from the hub: start on open (a finished game just shows its result).
  const notStarted = status === 'ready' && play === null;
  useEffect(() => {
    if (notStarted && !busy && !actionError) start();
  }, [notStarted, busy, actionError, start]);

  const playing = play?.status === 'playing';
  const lastClue = play ? play.cluesShown >= play.cluesTotal : true;
  const wrong = play ? play.guesses.filter((g) => g.id !== play.answer?.id) : [];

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
          <Banner tone="danger" message={game.message} action={{ label: 'Try again', onPress: game.reload }} />
        ) : play === null ? (
          <Banner tone="danger" message={actionError ?? ''} action={{ label: 'Try again', onPress: start }} />
        ) : (
          <>
            {play.status !== 'playing' && play.answer ? (
              <Card tone="night" testID={ids.resultTestID}>
                <View style={styles.result}>
                  <Text variant="callout" tone="onNightMuted">
                    {play.status === 'won' ? 'Got it' : 'Out of lives'}
                  </Text>
                  <Text variant="title" tone="onNight" testID={ids.answerTestID}>
                    {play.answer.name}
                  </Text>
                  <Text variant="callout" tone="onNightMuted">
                    {footballerLine(play.answer)}
                  </Text>
                </View>
              </Card>
            ) : (
              <View style={styles.livesRow}>
                <LivesDots livesLeft={play.livesLeft} livesPerDay={play.livesPerDay} testID={ids.livesTestID} />
                <Text variant="callout" tone="inkMuted" tabular testID={ids.countTestID}>
                  {clueCountText(gameId, play.cluesShown, play.cluesTotal)}
                </Text>
              </View>
            )}

            {actionError ? <Banner tone="danger" message={actionError} /> : null}

            {renderClues(play.clues)}

            {playing ? (
              <Button
                label={nextLabel}
                variant="secondary"
                fullWidth
                disabled={lastClue || busy}
                onPress={game.showNextClue}
                testID={ids.nextTestID}
              />
            ) : null}

            {wrong.length > 0 ? (
              <View style={styles.guesses} testID={ids.wrongTestID}>
                <Text variant="headline" accessibilityRole="header">
                  Wrong guesses
                </Text>
                {wrong.map((g) => (
                  <ListRow key={g.id} testID={ids.wrongRowTestID} leading={{ icon: 'xmark' }} title={g.name} subtitle={footballerLine(g)} />
                ))}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {playing ? (
        <StickyActionBar actionLabel="Guess" onPress={() => setPicking(true)} loading={busy} actionTestID={ids.searchTestID} />
      ) : play ? (
        <StickyActionBar actionLabel="Go to games" onPress={toGames} actionTestID={ids.doneTestID} />
      ) : null}

      <FootballerSearchSheet
        variant="guess"
        visible={picking}
        position={null}
        inTeam={play?.guesses.map((g) => g.id) ?? []}
        onClose={() => setPicking(false)}
        onPick={(f) => {
          setPicking(false);
          game.guess(f.id);
        }}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.lg },
  livesRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  result: { gap: space.xs },
  guesses: { gap: space.sm },
}));
