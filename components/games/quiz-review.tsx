// G3: the Quiz questions already answered (all of them once it's over).
// Right: a tick and your answer. Wrong, or not reached: the right answer.
import { View } from 'react-native';

import { ListRow } from '@/components/ui/list-row';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { quizOptionText, quizQuestionText, type QuizQuestion } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

export function quizReviewLine(question: QuizQuestion): string {
  const right = question.answer === null ? '' : quizOptionText(question, question.answer);
  return question.chosen !== null && question.chosen === question.answer ? right : `Right answer: ${right}`;
}

export function QuizReview({ questions }: { questions: QuizQuestion[] }) {
  const styles = useStyles();
  if (questions.length === 0) return null;
  return (
    <View style={styles.list} testID="quiz-review">
      <Text variant="headline" accessibilityRole="header">
        Answers
      </Text>
      {questions.map((question, i) => {
        const right = question.chosen !== null && question.chosen === question.answer;
        const title = quizQuestionText(question);
        const line = quizReviewLine(question);
        return (
          <ListRow
            key={`${i}-${title}`}
            testID="quiz-review-row"
            leading={question.chosen === null ? undefined : { icon: right ? 'checkmark' : 'xmark' }}
            title={title}
            subtitle={line}
            accessibilityLabel={`${title} ${right ? 'Right' : 'Wrong'}, ${line}`}
          />
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  list: { gap: space.sm },
}));
