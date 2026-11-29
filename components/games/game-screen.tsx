// G1/G2: one daily game's screen (Guess the player, Career path). The same
// footballer for everyone today. It starts on open; Next shows one more
// clue; Guess picks a footballer, checked on the server. A wrong guess costs
// a life and shows the next clue; with none left the game is over (Premium
// Plus has unlimited lives). The answer arrives only once it's finished.
// The frame (header, start on open, loading, errors, Go to games) is
// GameFrame's, shared with G3's Grid and Quiz. Each game passes its clue
// list, its words and its testIDs in full (guess-*, career-*), so .maestro's
// check finds each one in the source.
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import { FootballerSearchSheet } from '@/components/dream-team/footballer-search-sheet';
import { GameFrame } from '@/components/games/game-frame';
import { LivesDots } from '@/components/games/lives-dots';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { footballerLine } from '@/lib/dream-teams';
import { type Clue, clueCountText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';
import { useGamePlay } from '@/lib/use-games';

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
  // G4b: out of lives, answer held.
  watchCardTestID: string;
  watchTestID: string;
  showAnswerTestID: string;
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
  const game = useGamePlay(gameId);
  const [picking, setPicking] = useState(false);
  const { busy, actionError } = game;
  const play = game.status === 'ready' ? game.play : null;

  return (
    <GameFrame
      title={title}
      game={game}
      ids={ids}
      playingAction={
        <StickyActionBar actionLabel="Guess" onPress={() => setPicking(true)} loading={busy} actionTestID={ids.searchTestID} />
      }
      overlay={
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
      }
    >
      {(current) => {
        const playing = current.status === 'playing';
        const lastClue = current.cluesShown >= current.cluesTotal;
        const wrong = current.guesses.filter((g) => g.id !== current.answer?.id);
        return (
          <>
            {current.status !== 'playing' && current.answer ? (
              <Card tone="night" testID={ids.resultTestID}>
                <View style={styles.result}>
                  <Text variant="callout" tone="onNightMuted">
                    {current.status === 'won' ? 'Got it' : 'Out of lives'}
                  </Text>
                  <Text variant="title" tone="onNight" testID={ids.answerTestID}>
                    {current.answer.name}
                  </Text>
                  <Text variant="callout" tone="onNightMuted">
                    {footballerLine(current.answer)}
                  </Text>
                </View>
              </Card>
            ) : (
              <View style={styles.livesRow}>
                <LivesDots livesLeft={current.livesLeft} livesPerDay={current.livesPerDay} testID={ids.livesTestID} />
                <Text variant="callout" tone="inkMuted" tabular testID={ids.countTestID}>
                  {clueCountText(gameId, current.cluesShown, current.cluesTotal)}
                </Text>
              </View>
            )}

            {actionError ? <Banner tone="danger" message={actionError} /> : null}

            {renderClues(current.clues)}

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
        );
      }}
    </GameFrame>
  );
}

const useStyles = makeStyles(() => ({
  livesRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  result: { gap: space.xs },
  guesses: { gap: space.sm },
}));
