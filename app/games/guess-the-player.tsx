// G1: Guess the player. Six clues, one footballer, the same for everyone
// today (components/games/game-screen.tsx plays it).
import { ClueList } from '@/components/games/clue-list';
import { GameScreen, type GameTestIDs } from '@/components/games/game-screen';
import { GUESS_PLAYER } from '@/lib/games';

// .maestro/flows/futty-games.yaml uses these: never rename them.
const IDS: GameTestIDs = {
  screenTestID: 'guess-screen',
  skeletonTestID: 'guess-skeleton',
  resultTestID: 'guess-result',
  answerTestID: 'guess-answer',
  livesTestID: 'guess-lives',
  countTestID: 'guess-clue-count',
  nextTestID: 'guess-next-clue',
  wrongTestID: 'guess-wrong',
  wrongRowTestID: 'guess-wrong-row',
  searchTestID: 'guess-open-search',
  doneTestID: 'guess-done',
  watchCardTestID: 'guess-watch-card',
  watchTestID: 'guess-watch',
  showAnswerTestID: 'guess-show-answer',
};

export default function GuessThePlayerScreen() {
  return (
    <GameScreen
      gameId={GUESS_PLAYER}
      title="Guess the player"
      nextLabel="Next clue"
      ids={IDS}
      renderClues={(clues, total) => <ClueList clues={clues} total={total} />}
    />
  );
}
