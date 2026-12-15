// G3: Quiz (decided by Dimitris, 29 November 2026). Ten questions made only
// from the footballers data, four options each, no timer. A tap answers the
// current question; the server checks it and shows the right answer. A wrong
// answer costs a life; the score is the right answers. The frame is
// GameFrame's, shared with the other daily games. Futty Games v2 (decided by
// Panos, 30 November 2026): once answered, the question stays with your
// option and the right one marked, until Next.
import { useState } from 'react';
import { View } from 'react-native';

import { GameFrame } from '@/components/games/game-frame';
import { GameHero, HeroTitle, LivesPill, StreakPill } from '@/components/games/game-hero';
import { QuizChoices, QuizOptions, QuizReview } from '@/components/games/quiz-review';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { QUIZ, quizCountText, quizQuestionText, quizScoreText } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { useGamePlay } from '@/lib/use-games';

export default function QuizScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const game = useGamePlay(QUIZ);
  // The question just answered (its index), shown until Next.
  const [revealAt, setRevealAt] = useState<number | null>(null);
  // The option just tapped, filled while the server checks it.
  const [picked, setPicked] = useState<number | null>(null);

  return (
    <GameFrame
      title={t('games.quiz.title')}
      game={game}
      // .maestro/flows/quiz.yaml uses these: never rename them.
      ids={{
        screenTestID: 'quiz-screen',
        skeletonTestID: 'quiz-skeleton',
        doneTestID: 'quiz-done',
        watchCardTestID: 'quiz-watch-card',
        watchTestID: 'quiz-watch',
        showAnswerTestID: 'quiz-show-answer',
      }}
      hero={(current, streak) => {
        const quiz = current.quiz;
        if (!quiz) return null;
        const playing = current.status === 'playing';
        // Bug hunt 15 Dec, bug 12: the count stays on the question just
        // answered while it is on screen, and moves when Next shows the next.
        const shown = revealAt !== null && quiz.answered > revealAt ? revealAt : quiz.answered;
        return (
          <GameHero
            testID={playing ? 'game-hero' : 'quiz-result'}
            segments={playing ? { done: quiz.answered, total: quiz.total } : undefined}
            pills={
              <>
                {playing ? (
                  <>
                    <LivesPill livesLeft={current.livesLeft} livesPerDay={current.livesPerDay} testID="quiz-lives" />
                    <StatusPill tone="onNight" label={quizCountText(shown, quiz.total)} testID="quiz-count" />
                  </>
                ) : (
                  <StatusPill tone="onNight" label={current.status === 'won' ? t('games.quiz.done') : t('games.outOfLives')} testID="game-outcome" />
                )}
                <StreakPill streak={streak} />
              </>
            }
          >
            {playing ? null : (
              <HeroTitle testID="quiz-score">{quizScoreText(quiz.score, quiz.total)}</HeroTitle>
            )}
          </GameHero>
        );
      }}
    >
      {(current) => {
        const quiz = current.quiz;
        if (!quiz) return <Banner tone="danger" message={t('ui.errors.tryAgain')} action={{ label: t('ui.tryAgain'), onPress: game.reload }} />;
        const playing = current.status === 'playing';
        const question = playing ? quiz.questions[quiz.answered] : undefined;
        const revealed = playing && revealAt !== null && quiz.answered > revealAt ? quiz.questions[revealAt] : undefined;
        // Newest first while playing; in order once it's over. Held for a
        // video (G4b): only those answered (the rest come with the answer).
        const answered = playing
          ? quiz.questions.slice(0, quiz.answered).reverse()
          : quiz.questions.filter((q) => q.chosen !== null || q.answer !== null);
        return (
          <>
            {game.actionError ? <Banner tone="danger" message={game.actionError} /> : null}

            {revealed ? (
              <Card>
                <View style={styles.question} testID="quiz-revealed">
                  <Text variant="title" accessibilityRole="header">
                    {quizQuestionText(revealed)}
                  </Text>
                  <QuizOptions question={revealed} />
                  <View style={styles.next}>
                    <Button label={t('games.buttons.continue')} onPress={() => setRevealAt(null)} testID="quiz-next" />
                  </View>
                </View>
              </Card>
            ) : question ? (
              <Card>
                <View style={styles.question}>
                  <Text variant="title" accessibilityRole="header" testID="quiz-question">
                    {quizQuestionText(question)}
                  </Text>
                  <QuizChoices
                    question={question}
                    selected={game.busy && revealAt === quiz.answered ? picked : null}
                    disabled={game.busy}
                    onAnswer={(i) => {
                      setRevealAt(quiz.answered);
                      setPicked(i);
                      game.answer(quiz.answered, i);
                    }}
                  />
                </View>
              </Card>
            ) : null}

            <QuizReview questions={answered} />
          </>
        );
      }}
    </GameFrame>
  );
}

const useStyles = makeStyles(() => ({
  next: { alignItems: 'flex-end' },
  question: { gap: space.md },
}));
