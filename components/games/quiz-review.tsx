// G3: the Quiz questions already answered (all of them once it's over).
// Right: a tick and your answer. Wrong, or not reached: the right answer.
// Futty Games v2 (decided by Panos, 30 November 2026): SofaScore-style
// ResultIcons, a green tick or a red cross; QuizOptions shows a question's
// options once answered, yours green (right) or red (wrong), the right one
// green.
import { View } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { ResultIcon } from '@/components/ui/result-icon';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import { quizOptionText, quizQuestionText, type QuizQuestion } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

export function quizReviewLine(question: QuizQuestion): string {
  const right = question.answer === null ? '' : quizOptionText(question, question.answer);
  return question.chosen !== null && question.chosen === question.answer ? right : `Right answer: ${right}`;
}

/** An option once the question is answered: the right one, the one you
 *  chose (wrong), or neither. */
export function optionState(question: QuizQuestion, option: number): 'right' | 'wrong' | 'none' {
  if (option === question.answer) return 'right';
  if (option === question.chosen) return 'wrong';
  return 'none';
}

export function QuizOptions({ question }: { question: QuizQuestion }) {
  const styles = useStyles();
  return (
    <View style={styles.options}>
      {question.options.map((_, i) => {
        const state = optionState(question, i);
        const text = quizOptionText(question, i);
        const label =
          state === 'right'
            ? `${text}, right answer${question.chosen === i ? ', your answer' : ''}`
            : state === 'wrong'
              ? `${text}, your answer, wrong`
              : text;
        return (
          <View
            key={i}
            style={[styles.option, state === 'right' && styles.right, state === 'wrong' && styles.wrong]}
            accessible
            accessibilityLabel={label}
            testID={`quiz-option-${i}-${state}`}
          >
            <Text variant="headline" style={state === 'right' ? styles.onRight : state === 'wrong' ? styles.onWrong : undefined}>
              {text}
            </Text>
          </View>
        );
      })}
    </View>
  );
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
          <View
            key={`${i}-${title}`}
            testID="quiz-review-row"
            style={styles.row}
            accessible
            accessibilityLabel={`${title} ${right ? 'Right' : 'Wrong'}, ${line}`}
          >
            {question.chosen === null ? <View style={styles.noIcon} /> : <ResultIcon correct={right} testID="quiz-review-icon" />}
            <View style={styles.text}>
              <Text variant="body">{title}</Text>
              <Text variant="callout" tone="inkMuted">
                {line}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.card,
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  noIcon: { width: space.xl },
  text: { flex: 1, gap: 2 },
  options: { gap: space.md },
  option: {
    minHeight: MIN_TOUCH,
    borderRadius: radius.control,
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  // Green with its words in greenInk; red with onDanger (spec 15 contrast).
  right: { backgroundColor: colors.green, borderColor: colors.green },
  onRight: { color: colors.greenInk },
  wrong: { backgroundColor: colors.danger, borderColor: colors.danger },
  onWrong: { color: colors.onDanger },
}));
