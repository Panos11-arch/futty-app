// G2: Career path. A footballer's clubs in order, shown one at a time from
// the first; guess who it is. Next club shows one more; a wrong guess costs
// a life and shows the next club (components/games/game-screen.tsx plays it).
import { CareerList } from '@/components/games/career-list';
import { GameScreen, type GameTestIDs } from '@/components/games/game-screen';
import { CAREER_PATH } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';

// .maestro/flows/career-path.yaml uses these: never rename them.
const IDS: GameTestIDs = {
  screenTestID: 'career-screen',
  skeletonTestID: 'career-skeleton',
  resultTestID: 'career-result',
  answerTestID: 'career-answer',
  livesTestID: 'career-lives',
  countTestID: 'career-clue-count',
  nextTestID: 'career-next-club',
  wrongTestID: 'career-wrong',
  wrongRowTestID: 'career-wrong-row',
  searchTestID: 'career-open-search',
  doneTestID: 'career-done',
  watchCardTestID: 'career-watch-card',
  watchTestID: 'career-watch',
  showAnswerTestID: 'career-show-answer',
};

export default function CareerPathScreen() {
  const { t } = useTranslation();
  return (
    <GameScreen
      gameId={CAREER_PATH}
      title={t('games.career.title')}
      nextLabel={t('games.career.nextClub')}
      ids={IDS}
      renderClues={(clues) => <CareerList clues={clues} />}
    />
  );
}
