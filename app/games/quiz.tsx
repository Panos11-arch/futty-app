// G3: Quiz (decided by Dimitris, 29 November 2026). Ten questions made only
// from the footballers data, four options each, no timer. A tap answers the
// current question; the server checks it and shows the right answer. A wrong
// answer costs a life; the score is the right answers. The frame is
// GameFrame's, shared with the other daily games. Futty Games v2 (decided by
// Panos, 30 November 2026): once answered, the question stays with your
// option green (right) or red (wrong) and the right one green, until Next.
import { useState } from 'react';
import { View } from 'react-native';

import { GameFrame } from '@/components/games/game-frame';
import { LivesDots } from '@/components/games/lives-dots';
import { QuizOptions, QuizReview } from '@/components/games/quiz-review';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { QUIZ, quizCountText, quizOptionText, quizQuestionText, quizScoreText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';
import { useGamePlay } from '@/lib/use-games';

export default function QuizScreen() {
  const styles = useStyles();
  const game = useGamePlay(QUIZ);
  // The question just answered (its index), shown until Next.
  const [revealAt, setRevealAt] = useState<number | null>(null);

  return (
    <GameFrame
      title="Quiz"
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
    >
      {(current) => {
        const quiz = current.quiz;
        if (!quiz) return <Banner tone="danger" message="Something went wrong. Try again." action={{ label: 'Try again', onPress: game.reload }} />;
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
            {playing ? (
              <View style={styles.livesRow}>
                <LivesDots livesLeft={current.livesLeft} livesPerDay={current.livesPerDay} testID="quiz-lives" />
                <Text variant="callout" tone="inkMuted" tabular testID="quiz-count">
                  {quizCountText(quiz.answered, quiz.total)}
                </Text>
              </View>
            ) : (
              <Card tone="night" testID="quiz-result">
                <View style={styles.result}>
                  <Text variant="callout" tone="onNightMuted">
                    {current.status === 'won' ? 'Quiz done' : 'Out of lives'}
                  </Text>
                  <Text variant="title" tone="onNight" tabular testID="quiz-score">
                    {quizScoreText(quiz.score, quiz.total)}
                  </Text>
                </View>
              </Card>
            )}

            {game.actionError ? <Banner tone="danger" message={game.actionError} /> : null}

            {revealed ? (
              <Card>
                <View style={styles.question} testID="quiz-revealed">
                  <Text variant="title" accessibilityRole="header">
                    {quizQuestionText(revealed)}
                  </Text>
                  <QuizOptions question={revealed} />
                  <Button label="Continue" fullWidth onPress={() => setRevealAt(null)} testID="quiz-next" />
                </View>
              </Card>
            ) : question ? (
              <Card>
                <View style={styles.question}>
                  <Text variant="title" accessibilityRole="header" testID="quiz-question">
                    {quizQuestionText(question)}
                  </Text>
                  {question.options.map((_, i) => (
                    <Button
                      key={i}
                      label={quizOptionText(question, i)}
                      variant="secondary"
                      fullWidth
                      disabled={game.busy}
                      onPress={() => {
                        setRevealAt(quiz.answered);
                        game.answer(quiz.answered, i);
                      }}
                      testID={`quiz-option-${i}`}
                    />
                  ))}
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
  livesRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  result: { gap: space.xs },
  question: { gap: space.md },
}));
