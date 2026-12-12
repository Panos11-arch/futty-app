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
import { FootballerFacts } from '@/components/games/footballer-facts';
import { FootballerFlag } from '@/components/games/footballer-flag';
import { GameActionBar } from '@/components/games/game-action-bar';
import { GameFrame } from '@/components/games/game-frame';
import { GameHero, HeroTitle, LivesPill, StreakPill } from '@/components/games/game-hero';
import { WrongGuesses } from '@/components/games/wrong-guesses';
import { Banner } from '@/components/ui/banner';
import { StatusPill } from '@/components/ui/status-pill';
import { controlSize, space } from '@/constants/futty-theme';
import { type Clue, clueCountText, footballerName } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';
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
  /** total: while playing, how many there are. */
  renderClues: (clues: Clue[], total: number) => ReactNode;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const game = useGamePlay(gameId);
  const [picking, setPicking] = useState(false);
  const { busy, actionError } = game;
  const play = game.status === 'ready' ? game.play : null;

  const lastClue = play !== null && play.cluesShown >= play.cluesTotal;

  return (
    <GameFrame
      title={title}
      game={game}
      ids={ids}
      hero={(current, streak) => {
        const finished = current.status !== 'playing' && current.answer !== null;
        const answer = current.answer;
        return (
          <GameHero
            testID={finished ? ids.resultTestID : undefined}
            segments={finished ? undefined : { done: current.cluesShown, total: current.cluesTotal }}
            pills={
              <>
                {finished ? (
                  <StatusPill tone="onNight" label={current.status === 'won' ? t('games.gotIt') : t('games.outOfLives')} testID="game-outcome" />
                ) : (
                  <>
                    <LivesPill livesLeft={current.livesLeft} livesPerDay={current.livesPerDay} testID={ids.livesTestID} />
                    <StatusPill
                      tone="onNight"
                      label={clueCountText(gameId, current.cluesShown, current.cluesTotal)}
                      testID={ids.countTestID}
                    />
                  </>
                )}
                <StreakPill streak={streak} />
              </>
            }
          >
            {finished && answer ? (
              <>
                <View style={styles.answer}>
                  {/* The facts say the country. */}
                  <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <FootballerFlag footballer={answer} size={controlSize.circle.md} testID="game-answer-flag" />
                  </View>
                  <HeroTitle style={styles.answerName} testID={ids.answerTestID}>
                    {footballerName(answer)}
                  </HeroTitle>
                </View>
                <FootballerFacts footballer={answer} tone="onNight" />
              </>
            ) : null}
          </GameHero>
        );
      }}
      playingAction={
        <GameActionBar
          secondary={{
            label: nextLabel,
            shortLabel: t('games.next'),
            icon: 'plus',
            disabled: lastClue || busy,
            onPress: game.showNextClue,
            testID: ids.nextTestID,
          }}
          primary={{ label: t('games.guess'), onPress: () => setPicking(true), loading: busy, testID: ids.searchTestID }}
        />
      }
      overlay={
        <FootballerSearchSheet
          variant="guess"
          visible={picking}
          position={null}
          inTeam={play?.guesses.map((g) => g.id) ?? []}
          takenNames={play?.guesses.map((g) => g.name) ?? []}
          onClose={() => setPicking(false)}
          onPick={(f) => {
            setPicking(false);
            game.guess(f.id);
          }}
        />
      }
    >
      {(current) => {
        const wrong = current.guesses.filter((g) => g.id !== current.answer?.id);
        return (
          <>
            {actionError ? <Banner tone="danger" message={actionError} /> : null}

            {renderClues(current.clues, current.status === 'playing' ? current.cluesTotal : 0)}

            <WrongGuesses guesses={wrong} testID={ids.wrongTestID} rowTestID={ids.wrongRowTestID} />
          </>
        );
      }}
    </GameFrame>
  );
}

const useStyles = makeStyles(() => ({
  answer: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  answerName: { flexShrink: 1 },
}));
